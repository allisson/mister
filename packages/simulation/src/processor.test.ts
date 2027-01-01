import { type Career, type CommandResponse, careerSchema } from "@mister/core";
import { describe, expect, it } from "vitest";
import { processCommand } from ".";
import { createTestCareer, playTestSequence, testCommand, testHandlers } from "./scenario";

// Frozen, so a handler that modifies the career it receives fails the test.
function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

const run = (career: Career, message: unknown) =>
  processCommand(freeze(career), testHandlers, message);

function errorOf(response: CommandResponse) {
  return response.status === "rejected" ? response.error : undefined;
}

describe("processCommand", () => {
  it("applies a command and returns the revision, events and changes", () => {
    const before = createTestCareer();
    const { career, response } = run(before, testCommand(before, 1, "AddPerson", { name: "Ana" }));
    expect(response).toMatchObject({
      status: "accepted",
      revision: 1,
      events: [{ sequence: 1, type: "PersonAdded", payload: { id: "career:PERSON-1" } }],
      changes: [{ entity: "person", id: "career:PERSON-1" }],
    });
    expect(Object.keys(career.world.people)).toEqual(["career:PERSON-1"]);
    expect(careerSchema.parse(JSON.parse(JSON.stringify(career)))).toEqual(career);
  });

  it("continues IDs, event numbers and random streams in the next command", () => {
    const start = createTestCareer();
    const oneStep = run(start, testCommand(start, 1, "AdvanceDays", { days: 4 })).career;
    const half = run(start, testCommand(start, 1, "AdvanceDays", { days: 2 })).career;
    const twoSteps = run(half, testCommand(half, 2, "AdvanceDays", { days: 2 })).career;
    expect(twoSteps).toMatchObject({
      clock: oneStep.clock,
      random: oneStep.random,
      nextEventSequence: 5,
    });
  });

  it("keeps streams independent: weather does not change people", () => {
    const calm = createTestCareer();
    const rainy = run(calm, testCommand(calm, 1, "AdvanceDays", { days: 9 })).career;
    const add = (career: Career) =>
      run(career, testCommand(career, 2, "AddPerson", { name: "Ana" })).career.world.people;
    expect(add(rainy)).toEqual(add(calm));
  });

  it.each([
    ["a message that is not an object", () => null, "invalidCommand", undefined],
    ["a missing revision", { expectedRevision: undefined }, "invalidCommand", "expectedRevision"],
    ["an unknown property", { extra: 1 }, "invalidCommand", undefined],
    [
      "another career",
      { careerId: "00000000-0000-4000-8000-000000000002" },
      "wrongCareer",
      "careerId",
    ],
    ["an unknown command", { type: "toString" }, "unknownCommand", "type"],
    ["an invalid payload", { payload: { days: 0 } }, "invalidPayload", "payload.days"],
  ])("rejects %s", (_, change, reason, field) => {
    const career = createTestCareer();
    const valid = testCommand(career, 1, "AdvanceDays", { days: 1 });
    const message = typeof change === "function" ? change() : { ...valid, ...change };
    const result = run(career, message);
    expect(errorOf(result.response)).toEqual(field ? { reason, field } : { reason });
    expect(result.career).toBe(career);
  });

  it("changes nothing when a rule rejects the command after drawing and emitting", () => {
    const start = createTestCareer();
    const before = run(start, testCommand(start, 1, "AddPerson", { name: "Ana" })).career;
    const copy = JSON.parse(JSON.stringify(before));
    const { career, response } = run(before, testCommand(before, 2, "AddPerson", { name: "Ana" }));
    expect(errorOf(response)).toEqual({ reason: "nameTaken", field: "payload.name" });
    expect(career).toBe(before);
    expect(career).toEqual(copy);
  });
});

describe("revisions and retries", () => {
  const start = createTestCareer();
  const message = testCommand(start, 1, "AddPerson", { name: "Ana" });
  const first = run(start, message);

  it("returns the original response to a retry, even after other commands", () => {
    const retry = run(first.career, message);
    expect(retry.career).toBe(first.career);
    expect(retry.response).toEqual(first.response);

    const later = run(first.career, testCommand(first.career, 2, "AdvanceDays", { days: 1 }));
    const lateRetry = run(later.career, message);
    expect(lateRetry.career).toBe(later.career);
    expect(lateRetry.response).toEqual(first.response);
  });

  it("recognizes a retry after the career is saved and its properties change order", () => {
    const saved = careerSchema.parse(JSON.parse(JSON.stringify(first.career)));
    const reordered = Object.fromEntries(Object.entries(message).reverse());
    expect(run(saved, reordered).response).toEqual(first.response);
  });

  it("rejects a commandId reused with different content", () => {
    const result = run(first.career, { ...message, payload: { name: "Bia" } });
    expect(errorOf(result.response)).toEqual({ reason: "commandIdReused", field: "commandId" });
    expect(result.career).toBe(first.career);
  });

  it.each([0, 2])("rejects revision %d when the career is at 1", (expectedRevision) => {
    const stale = {
      ...testCommand(first.career, 2, "AdvanceDays", { days: 1 }),
      expectedRevision,
    };
    const result = run(first.career, stale);
    expect(result.response).toMatchObject({
      status: "rejected",
      revision: 1,
      error: { reason: "staleRevision", field: "expectedRevision" },
    });
    expect(result.career).toBe(first.career);
  });

  it("lets a rejected command be sent again with the same commandId", () => {
    const command = testCommand(first.career, 2, "AddPerson", { name: "Ana" });
    expect(errorOf(run(first.career, command).response)?.reason).toBe("nameTaken");
    const corrected = { ...command, payload: { name: "Bia" } };
    expect(run(first.career, corrected).response.status).toBe("accepted");
  });

  it("keeps the last 100 responses and never repeats an older command", () => {
    let career = first.career;
    for (let number = 2; number <= 101; number++) {
      career = run(career, testCommand(career, number, "AdvanceDays", { days: 1 })).career;
    }
    expect(career.receipts).toHaveLength(100);
    const result = run(career, message);
    expect(errorOf(result.response)?.reason).toBe("staleRevision");
    expect(result.career).toBe(career);
  });
});

describe("reproduction", () => {
  it("ends in the same state with the same seed, even when every command is sent twice", () => {
    const once = playTestSequence();
    expect(JSON.parse(once).career.revision).toBe(30);
    expect(playTestSequence()).toBe(once);
    expect(playTestSequence({ sendTwice: true })).toBe(once);
  });

  it("ends in another state with another seed", () => {
    const withoutSeed = (seed: string) => {
      const { career, ...rest } = JSON.parse(playTestSequence({ seed }));
      return { ...rest, career: { ...career, seed: "" } };
    };
    expect(withoutSeed("seed")).not.toEqual(withoutSeed("another"));
  });
});
