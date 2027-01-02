import {
  calendarDateSchema,
  createRandomState,
  dateOfDay,
  dayNumber,
  type EntityId,
  entityIdSchemas,
  type Instant,
  localDay,
  localInstant,
  type RoundRobinStage,
  type StageCalendar,
} from "@mister/core";
import { describe, expect, it } from "vitest";
import {
  type Booking,
  rescheduleMatch,
  type ScheduledMatch,
  type StageSchedule,
  type StageSeason,
  scheduleStage,
} from "./calendar";
import { roundRobin } from "./round-robin";
import { testClubs, testRegulation, testStage } from "./testing";

const timeZone = "America/Sao_Paulo";
const hour = 3_600_000;
const at = (date: string, time: string) =>
  localInstant(dayNumber(calendarDateSchema.parse(date)), time, timeZone);
const dateOf = (instant: Instant) => dateOfDay(localDay(instant, timeZone));
const stadium = (name: string) => entityIdSchemas.stadium.parse(name);
const ownStadium = (clubId: EntityId<"club">) => stadium(clubId.replace("CLUB", "STADIUM"));

function stageSeason(
  count = 20,
  changes: Partial<StageCalendar> = {},
  season = 2027,
): StageSeason & { stage: RoundRobinStage } {
  const calendar = { ...testStage().calendar, ...changes };
  return { stage: testStage(count, { calendar }), regulation: testRegulation(), season };
}

function schedule(
  rules: StageSeason & { stage: RoundRobinStage },
  {
    bookings = [],
    stadiumOf = ownStadium,
    seed = "seed",
  }: {
    bookings?: Booking[];
    stadiumOf?: typeof ownStadium;
    seed?: string;
  } = {},
): StageSchedule {
  const random = createRandomState(seed, "edition");
  const { clubs, legs } = rules.stage;
  const pairings = roundRobin(random, testClubs(clubs), legs);
  return scheduleStage(random, rules, pairings, stadiumOf, bookings);
}

function matchesOf(result: StageSchedule): ScheduledMatch[] {
  if (!result.ok) throw new Error(JSON.stringify(result.problems.slice(0, 3)));
  return result.matches;
}

function expectValid(matches: readonly Booking[], minRestHours = 66) {
  const days = matches.map(
    ({ stadiumId, kickoff }) => `${stadiumId} ${localDay(kickoff, timeZone)}`,
  );
  expect(new Set(days).size).toBe(days.length);
  const clubs = new Set(matches.flatMap(({ homeId, awayId }) => [homeId, awayId]));
  for (const clubId of clubs) {
    const kickoffs = matches
      .filter(({ homeId, awayId }) => homeId === clubId || awayId === clubId)
      .map(({ kickoff }) => kickoff)
      .sort((a, b) => a - b);
    for (const [index, kickoff] of kickoffs.slice(1).entries()) {
      expect(kickoff - (kickoffs[index] ?? 0)).toBeGreaterThanOrEqual((2 + minRestHours) * hour);
    }
  }
}

describe("calendar of a stage", () => {
  it("plays the demo league on 38 weekends, from March 13 to November 28, 2027", () => {
    const matches = matchesOf(schedule(stageSeason()));
    expect(matches).toHaveLength(380);
    expect(dateOf(matches[0]?.kickoff as Instant)).toBe("2027-03-13");
    expect(dateOf(matches.at(-1)?.kickoff as Instant)).toBe("2027-11-28");
    expectValid(matches);

    for (let matchday = 1; matchday <= 38; matchday++) {
      const kickoffs = matches
        .filter((match) => match.matchday === matchday)
        .map(({ kickoff }) => kickoff);
      expect(kickoffs).toHaveLength(10);
      expect(new Set(kickoffs).size).toBe(matchday === 38 ? 1 : 5);
      const saturday = dayNumber(calendarDateSchema.parse("2027-03-13")) + (matchday - 1) * 7;
      for (const kickoff of kickoffs) {
        expect([saturday, saturday + 1]).toContain(localDay(kickoff, timeZone));
      }
    }
    expect(matches.at(-1)?.kickoff).toBe(at("2027-11-28", "16:00"));
  });

  it("finds the weekends of every year", () => {
    for (let season = 2027; season < 2057; season++) {
      const matches = matchesOf(schedule(stageSeason(20, {}, season)));
      expect(dateOf(matches[0]?.kickoff as Instant) >= `${season}-03-08`).toBe(true);
      expect(dateOf(matches.at(-1)?.kickoff as Instant) < `${season}-12-01`).toBe(true);
    }
  });

  it("crosses the year", () => {
    const rules = stageSeason(20, { from: "08-10", until: "05-25" });
    const matches = matchesOf(
      schedule({ ...rules, regulation: { seasonStart: "07-01", timeZone } }),
    );
    expect(dateOf(matches[0]?.kickoff as Instant)).toBe("2027-08-14");
    expect(dateOf(matches.at(-1)?.kickoff as Instant)).toBe("2028-04-30");
  });

  it("depends only on the seed", () => {
    expect(schedule(stageSeason())).toEqual(schedule(stageSeason()));
    expect(schedule(stageSeason())).not.toEqual(schedule(stageSeason(), { seed: "other" }));
  });

  it("gives clubs that share a stadium different days", () => {
    const shared = (clubId: EntityId<"club">) =>
      ownStadium(clubId === "CLUB-02" ? (testClubs(1)[0] as typeof clubId) : clubId);
    for (let seed = 0; seed < 20; seed++) {
      const matches = matchesOf(schedule(stageSeason(), { stadiumOf: shared, seed: `${seed}` }));
      expect(matches).toHaveLength(380);
      expectValid(matches);
    }
  });

  it("leaves the matches of other competitions alone and moves only what they block", () => {
    const free = matchesOf(schedule(stageSeason()));
    const [clubId, rival] = testClubs(2) as [EntityId<"club">, EntityId<"club">];
    const cup = {
      homeId: clubId,
      awayId: rival,
      stadiumId: stadium("CUP"),
      kickoff: at("2027-05-16", "11:00"),
    };
    const matches = matchesOf(schedule(stageSeason(), { bookings: [cup] }));
    expect(matches).toHaveLength(380);
    expectValid([...matches, cup]);
    const moved = matches.filter(
      (match) =>
        !free.some((other) => other.kickoff === match.kickoff && other.homeId === match.homeId),
    );
    expect(moved).toHaveLength(2);
    for (const { homeId, awayId, kickoff } of moved) {
      expect([homeId, awayId].some((id) => id === clubId || id === rival)).toBe(true);
      expect(dateOf(kickoff)).toBe("2027-05-19");
    }
  });
});

describe("impossible calendars", () => {
  it("says how many weeks are missing", () => {
    expect(schedule(stageSeason(20, { until: "11-27" }))).toEqual({
      ok: false,
      problems: [{ reason: "seasonTooShort", matchdays: 38, weeks: 37 }],
    });
  });

  it("names every match that fits nowhere and the rule in the way", () => {
    // One stadium for two clubs, both at home on the only day there is.
    const rules = stageSeason(4, {
      slots: [{ weekday: "sunday", time: "16:00" }],
      spareSlots: [],
      until: "04-18",
    });
    const result = schedule(rules, { stadiumOf: () => stadium("ONLY") });
    if (result.ok) throw new Error("It should not fit");
    expect(result.problems.length).toBeGreaterThan(0);
    for (const problem of result.problems) {
      expect(problem).toMatchObject({
        reason: "noFreeMoment",
        match: { homeId: expect.any(String), awayId: expect.any(String) },
      });
    }
  });

  it("reports rest when the week is too short for it", () => {
    const result = schedule(stageSeason(4, { minRestHours: 24 * 14, until: "04-19" }));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.problems[0]).toMatchObject({ reason: "noFreeMoment", stadium: 0 });
  });

  it("stops after the number of attempts", () => {
    const rules = { ...stageSeason(4, { minRestHours: 24 * 14, attempts: 3 }) };
    const result = schedule(rules);
    if (result.ok) throw new Error("It should not fit");
    for (const problem of result.problems) {
      if (problem.reason !== "noFreeMoment") throw new Error(problem.reason);
      expect(problem.rest + problem.stadium).toBe(3);
    }
  });
});

describe("rescheduling", () => {
  const rules = stageSeason();
  const matches = matchesOf(schedule(rules));
  const match = matches.find(({ matchday }) => matchday === 10) as ScheduledMatch;
  const others = matches.filter((other) => other !== match);

  it("takes the next free moment", () => {
    const sameWeekend = rescheduleMatch(rules, match, match.kickoff, others);
    expect(sameWeekend.ok && dateOf(sameWeekend.match.kickoff)).toBe("2027-05-15");

    const moved = rescheduleMatch(rules, match, at("2027-05-16", "23:00"), others);
    if (!moved.ok) throw new Error(JSON.stringify(moved.problem));
    expect(moved.match).toEqual({ ...match, kickoff: expect.any(Number) });
    expect(moved.match.kickoff).toBeGreaterThan(match.kickoff);
    expectValid([...others, moved.match]);
    expect(dateOf(moved.match.kickoff)).toBe("2027-05-19");
  });

  it("counts the rest from the planned end of the match before", () => {
    const [homeId, awayId] = testClubs(2) as [EntityId<"club">, EntityId<"club">];
    const before = (time: string) => ({
      homeId,
      awayId,
      stadiumId: stadium("CUP"),
      kickoff: at("2027-05-16", time),
    });
    const lone = { ...match, homeId, awayId };
    const kickoffAfter = (time: string) => {
      const moved = rescheduleMatch(rules, lone, before(time).kickoff, [before(time)]);
      return moved.ok && dateOf(moved.match.kickoff);
    };
    // Wednesday at 19:30 is 66 hours after one that ends on Monday at 1:30.
    expect(kickoffAfter("23:30")).toBe("2027-05-19");
    expect(kickoffAfter("23:31")).toBe("2027-05-22");
  });

  it("explains why the match cannot move", () => {
    const moved = rescheduleMatch(rules, match, at("2027-12-19", "00:00"), others);
    expect(moved).toMatchObject({ ok: true });
    const { matchday, homeId, awayId } = match;
    expect(rescheduleMatch(rules, match, at("2027-12-20", "00:00"), others)).toEqual({
      ok: false,
      problem: {
        reason: "noFreeMoment",
        match: { matchday, homeId, awayId },
        rest: 0,
        stadium: 0,
      },
    });
  });

  it("rests during a break, and uses the middle of some weeks when weekends are not enough", () => {
    const breaks = [{ from: "06-19", until: "07-10" }];
    const wednesday = { weekday: "wednesday", time: "19:30" } as const;
    const changes = { from: "03-20", until: "11-13", breaks, midweek: [wednesday] };
    const matches = matchesOf(schedule(stageSeason(20, changes)));
    expectValid(matches);
    const days = matches.map(({ kickoff }) => dateOf(kickoff));
    expect(days.filter((day) => day >= "2027-06-19" && day <= "2027-07-10")).toEqual([]);
    expect(days[0]).toBe("2027-03-20");
    expect(days.at(-1)).toBe("2027-11-07");
    const midweek = matches.filter(
      ({ kickoff }) => ((localDay(kickoff, timeZone) % 7) + 4) % 7 === 3,
    );
    // 34 weekends, less the four of the break, leave 8 matchdays for Wednesdays.
    expect(midweek).toHaveLength(80);
    const order = new Map<number, number>();
    for (const { matchday, kickoff } of matches) {
      order.set(matchday, Math.min(order.get(matchday) ?? kickoff, kickoff));
    }
    const first = [...order].sort(([a], [b]) => a - b).map(([, kickoff]) => kickoff);
    expect(first).toEqual(first.toSorted((a, b) => a - b));
  });

  it("says how many matchdays fit when not even the middle of the week is enough", () => {
    const midweek = [{ weekday: "wednesday", time: "19:30" } as const];
    const result = schedule(stageSeason(20, { from: "04-03", until: "06-06", midweek }));
    expect(result).toEqual({
      ok: false,
      problems: [{ reason: "seasonTooShort", matchdays: 38, weeks: 19 }],
    });
  });
});
