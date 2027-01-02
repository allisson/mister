import { type Career, careerIdSchema, careerSchema, instantSchema } from "@mister/core";
import { demoDatabase, generateWorld } from "@mister/generator";
import { describe, expect, it } from "vitest";
import {
  advanceDay,
  advancedDay,
  calendarView,
  careerView,
  clubView,
  type EventDefinition,
  gameHandlers,
  messageList,
  messageView,
  processCommand,
  startCareer,
} from ".";
import { createTestCareer, testCommand } from "./scenario";

const date = (clock: number, timeZone = "America/Sao_Paulo") =>
  new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }).format(
    clock,
  );
const at = (text: string) => instantSchema.parse(Date.parse(`${text}-03:00`));

let number = 0;
function send(career: Career, type: string, payload: unknown, handlers = gameHandlers) {
  const command = testCommand(career, ++number, type, payload);
  return { command, ...processCommand(career, handlers, command) };
}

describe("AdvanceDay with synthetic events", () => {
  const log = (
    priority: number,
    stop?: EventDefinition["stop"],
    extra?: EventDefinition["run"],
  ): EventDefinition => ({
    priority,
    ...(stop && { stop }),
    run(career, event, context) {
      context.random("test");
      return extra?.(career, event, context);
    },
  });
  const events = new Map([
    ["eligibility", log(0)],
    ["match", log(5)],
    ["table", log(8)],
    ["deadline", log(5, "required")],
    ["notice", log(9, "notice")],
    [
      "chain",
      log(5, undefined, (_, { at }, context) => {
        context.queue.push({ id: context.newNumber(), at, type: "eligibility" });
        return undefined;
      }),
    ],
  ]);
  const handlers = new Map([["AdvanceDay", advanceDay(events)]]);
  const withQueue = (...queue: [string, string][]): Career => ({
    ...createTestCareer(),
    clock: at("2027-01-01T09:00"),
    nextEntityNumber: 100,
    queue: queue.map(([time, type], index) => ({ id: index + 1, at: at(time), type })),
  });
  const advance = (career: Career, holidayUntil: string | null = null) => {
    const { career: next, response } = send(career, "AdvanceDay", { holidayUntil }, handlers);
    if (response.status !== "accepted") throw new Error(JSON.stringify(response));
    const ran = response.events.flatMap(({ type, payload }) =>
      type === "DayAdvanced" ? [] : [`${type} ${(payload as { id: number }).id}`],
    );
    return { career: next, ran, clock: date(next.clock), stopped: advancedDay(response)?.stopped };
  };

  it("goes to the next morning, and leaves later events in the queue", () => {
    const career = withQueue(["2027-01-02T09:01", "match"]);
    const first = advance(career);
    expect(first).toMatchObject({ ran: [], clock: "2027-01-02 09:00", stopped: false });
    expect(advance(first.career)).toMatchObject({ ran: ["match 1"], clock: "2027-01-03 09:00" });
  });

  it("orders by time, then priority, then ID, whatever the order in the queue", () => {
    const career = withQueue(
      ["2027-01-01T16:00", "table"],
      ["2027-01-01T16:00", "match"],
      ["2027-01-01T16:00", "match"],
      ["2027-01-01T16:00", "eligibility"],
      ["2027-01-01T15:00", "table"],
    );
    const ran = ["table 5", "eligibility 4", "match 2", "match 3", "table 1"];
    expect(advance(career).ran).toEqual(ran);
    expect(advance({ ...career, queue: [...career.queue].reverse() }).ran).toEqual(ran);
  });

  it("stops at the moment of a deadline, after everything simultaneous, and resumes once", () => {
    const career = withQueue(
      ["2027-01-01T16:00", "deadline"],
      ["2027-01-01T16:00", "table"],
      ["2027-01-01T18:00", "match"],
    );
    const stop = advance(career);
    expect(stop).toMatchObject({
      ran: ["deadline 1", "table 2"],
      clock: "2027-01-01 16:00",
      stopped: true,
    });
    const saved = careerSchema.parse(JSON.parse(JSON.stringify(stop.career)));
    expect(advance(saved)).toMatchObject({
      ran: ["match 3"],
      clock: "2027-01-02 09:00",
      stopped: false,
    });
  });

  it("runs what an event schedules for the same moment", () => {
    const { ran, career } = advance(withQueue(["2027-01-01T16:00", "chain"]));
    expect(ran).toEqual(["chain 1", "eligibility 100"]);
    expect(career.queue).toEqual([]);
  });

  it("on holiday goes past notices, but not past what is required", () => {
    const career = withQueue(["2027-01-01T12:00", "notice"], ["2027-01-02T12:00", "deadline"]);
    const first = advance(career, "2027-01-05");
    expect(first).toMatchObject({ ran: ["notice 1"], stopped: false });
    expect(advance(first.career, "2027-01-05")).toMatchObject({
      clock: "2027-01-02 12:00",
      stopped: true,
    });
  });

  it("comes back from a holiday on the chosen day", () => {
    const first = advance(withQueue(), "2027-01-03");
    expect(first.stopped).toBe(false);
    expect(advance(first.career, "2027-01-03")).toMatchObject({
      clock: "2027-01-03 09:00",
      stopped: true,
    });
  });

  it.each(["2027-01-01", "2026-12-31", "2028-01-03"])("refuses a holiday until %s", (until) => {
    const career = withQueue(["2027-01-01T12:00", "match"]);
    const result = send(career, "AdvanceDay", { holidayUntil: until }, handlers);
    expect(result.response).toMatchObject({
      status: "rejected",
      error: { reason: "invalidDate", field: "payload.holidayUntil" },
    });
    expect(result.career).toBe(career);
  });
});

describe("a year without competitions", () => {
  const world = generateWorld(demoDatabase.seed);
  const start = (clubId = "BRA-CLUB-0001") =>
    startCareer(
      { manager: "Ana", birthDate: "1985-01-01", clubId, seed: "s" },
      {
        id: careerIdSchema.parse("00000000-0000-4000-8000-000000000001"),
        database: { id: "test", version: "1.0.0" },
        packs: [],
        competitions: [],
        world,
      },
    );
  /** Presses Continue until it stops. `reload` saves and reads the career on the way. */
  function untilStop(career: Career, { reload = false, twice = false } = {}) {
    for (let days = 1; ; days++) {
      const result = send(career, "AdvanceDay", { holidayUntil: null });
      career = result.career;
      if (twice) career = processCommand(career, gameHandlers, result.command).career;
      const stopped = advancedDay(result.response)?.stopped;
      // Reading the whole world every day would take most of the time of the suite.
      if (reload && (stopped || days % 50 === 0)) {
        career = careerSchema.parse(JSON.parse(JSON.stringify(career)));
      }
      // Another club can write on any day.
      if (stopped && !career.messages.at(-1)?.deal) return { career, days };
    }
  }
  const endings = (career: Career) =>
    clubView(career, "BRA-CLUB-0001")?.squad.map(({ contract }) => contract?.end.slice(0, 4));

  it("stops on the four yearly dates, renews contracts once and goes on to the next year", () => {
    let career = send(start(), "DelegateRenewals", { on: true }).career;
    expect(date(careerView(career).nextStop ?? 0)).toBe("2027-07-01 09:00");
    const before = endings(career)?.filter((year) => year === "2027").length;
    expect(before).toBe(4);

    const stops: string[] = [];
    for (let i = 0; i < 8; i++) {
      career = untilStop(career).career;
      stops.push(`${date(career.clock)} ${messageList(career)[0]?.type}`);
    }
    expect(stops).toEqual([
      "2027-07-01 09:00 contractsEnding",
      "2027-12-01 09:00 contractsEnding",
      "2027-12-31 09:00 contractsRenewed",
      "2028-01-01 09:00 newYear",
      "2028-07-01 09:00 contractsEnding",
      "2028-12-01 09:00 contractsEnding",
      "2028-12-31 09:00 contractsRenewed",
      "2029-01-01 09:00 newYear",
    ]);
    const ends = Object.values(career.world.contracts).map(({ end }) => end);
    expect(ends.every((end) => end >= "2029-12-31")).toBe(true);
    expect(career.queue).toHaveLength(5);
  });

  it("is the same when it is saved and reloaded, with every day sent twice", () => {
    number = 0;
    const plain = untilStop(untilStop(start()).career).career;
    number = 0;
    const interrupted = { reload: true, twice: true };
    const other = untilStop(untilStop(start(), interrupted).career, interrupted).career;
    expect(other).toEqual(plain);
    expect(JSON.stringify(other)).toBe(JSON.stringify(plain));
  });

  it("follows the zone of the club", () => {
    const manaus = Object.values(world.clubs).find(
      ({ cityId }) => world.cities[cityId]?.timeZone === "America/Manaus",
    );
    if (!manaus) throw new Error("No club in Manaus");
    const first = start(manaus.id);
    expect(date(careerView(first).nextStop ?? 0, "America/Manaus")).toBe("2027-07-01 09:00");
    const { career } = send(first, "AdvanceDay", { holidayUntil: null });
    expect(date(career.clock, "America/Manaus")).toBe("2027-01-02 09:00");
  });

  it("shows the calendar in order, and messages with their players until they are read", () => {
    const career = untilStop(start()).career;
    expect(calendarView(career).map(({ at, type, count }) => [date(at), type, count])).toEqual([
      ["2027-01-01 09:00", "careerStart", 0],
      ["2027-01-04 09:00", "windowOpens", 0],
      ["2027-03-02 09:00", "windowCloses", 0],
      ["2027-07-01 09:00", "contractsEnding", 4],
      ["2027-07-19 09:00", "windowOpens", 0],
      ["2027-09-10 09:00", "windowCloses", 0],
      ["2027-12-01 09:00", "contractsEnding", 4],
      ["2027-12-31 09:00", "contractsRenewed", 0],
      ["2028-01-01 09:00", "newYear", 0],
      ["2028-01-04 09:00", "windowOpens", 0],
      ["2028-03-02 09:00", "windowCloses", 0],
      ["2028-07-01 09:00", "contractsEnding", expect.any(Number)],
      ["2028-07-19 09:00", "windowOpens", 0],
      ["2028-09-10 09:00", "windowCloses", 0],
    ]);
    const [message] = messageList(career);
    expect(message).toMatchObject({ type: "contractsEnding", count: 4, read: false });
    expect(messageView(career, message?.id ?? 0)?.players).toHaveLength(4);
    const { career: read } = send(career, "ReadMessages", { ids: [message?.id] });
    expect(messageList(read)[0]).toEqual({ ...message, read: true });
    const unknown = send(career, "ReadMessages", { ids: [message?.id, 999] });
    expect(unknown.response).toMatchObject({ error: { reason: "messageNotFound" } });
    expect(unknown.career).toBe(career);
  });
});
