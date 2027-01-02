import { describe, expect, it } from "vitest";
import {
  canPlayRole,
  conflictsOf,
  createTactic,
  formationNames,
  neutralInstructions,
  planSchema,
  positionAt,
  positionOf,
  readTactic,
  roleSchema,
  roles,
  slotsOf,
  tacticSchema,
  traitsOf,
  writeTactic,
} from ".";

const positionsOf = (name: (typeof formationNames)[number]) => slotsOf(name).map(positionOf);

describe("formations", () => {
  it.each(formationNames)("%s has as many players in each line as its name says", (name) => {
    const line = (pattern: RegExp) => positionsOf(name).filter((p) => pattern.test(p)).length;
    const numbers = name.split("-").map(Number);
    expect(line(/Back$/)).toBe(numbers[0]);
    expect(line(/goalkeeper/)).toBe(1);
    expect(positionsOf(name)).toHaveLength(11);
    expect(numbers.reduce((a, b) => a + b)).toBe(10);
  });

  it("changes the position with the place", () => {
    expect(positionAt(0.24, 0.1)).toBe("leftBack");
    expect(positionAt(0.54, 0.1)).toBe("leftMidfield");
    expect(positionAt(0.74, 0.9)).toBe("rightWing");
    expect(positionAt(0.2, 0.5)).toBe("centerBack");
    expect(positionAt(0.65, 0.5)).toBe("attackingMidfield");
  });

  it("lets every role but the standard one be played somewhere, and not everywhere", () => {
    for (const role of roleSchema.options) {
      const { positions } = roles[role];
      expect(canPlayRole(role, "goalkeeper")).toBe(!positions || role === "sweeperKeeper");
    }
  });
});

describe("instructions", () => {
  const [, back] = slotsOf("4-4-2");
  if (!back) throw new Error("No slot");

  it("takes what the manager changed over the role", () => {
    const slot = { ...back, role: "attackingFullBack" as const, traits: { cross: -1 as const } };
    expect(traitsOf(slot)).toEqual({ runs: 1, cover: -1, cross: -1 });
  });

  it("shows when a player is asked for the opposite of the team", () => {
    const slot = { ...back, role: "attackingFullBack" as const };
    expect(conflictsOf(slot, neutralInstructions)).toEqual([]);
    expect(conflictsOf(slot, { ...neutralInstructions, width: -1, mentality: -2 })).toEqual([
      { trait: "runs", instruction: "mentality" },
      { trait: "cross", instruction: "width" },
    ]);
  });
});

describe("tactic files", () => {
  const tactic = { ...createTactic("Contra-ataque", "5-3-2") };
  const file = (change: object) =>
    JSON.stringify({ ...JSON.parse(writeTactic(tactic)), ...change });

  it("reads what it writes", () => {
    expect(readTactic(writeTactic(tactic))).toEqual({ tactic });
  });

  it.each([
    ["not JSON", "{", "notATactic"],
    ["something else", "[1]", "notATactic"],
    ["another format", file({ format: "mister-career" }), "notATactic"],
    ["a later version", file({ version: 2 }), "newerVersion"],
    ["a field nobody knows", file({ script: "x" }), "invalid"],
    ["no tactic", file({ tactic: null }), "invalid"],
    ["a role of another position", file({ tactic: withRole() }), "invalid"],
    ["twelve places", file({ tactic: withSlots(12) }), "tooManyPlaces"],
    ["ten places", file({ tactic: withSlots(10) }), "invalid"],
  ])("refuses %s", (_, text, problem) => {
    expect(readTactic(text)).toEqual({ problem });
  });

  function withSlots(count: number) {
    const [first] = tactic.slots;
    return { ...tactic, slots: Array.from({ length: count }, (_, i) => tactic.slots[i] ?? first) };
  }
  function withRole() {
    return { ...tactic, slots: tactic.slots.map((slot) => ({ ...slot, role: "falseNine" })) };
  }
});

it("keeps the goalkeeper in goal and the tactic in use among the ones that exist", () => {
  const tactic = createTactic("x");
  const moved = tactic.slots.map((slot) => ({ ...slot, y: 0.4 }));
  expect(tacticSchema.safeParse({ ...tactic, slots: moved }).success).toBe(false);
  const lineup = {
    starters: Array(11).fill(null),
    bench: [],
    captainId: null,
    takers: { penalty: [], freeKick: [], leftCorner: [], rightCorner: [] },
  };
  const plan = { tactics: [tactic], current: 0, lineup, assistantSubstitutes: true };
  expect(planSchema.safeParse(plan).success).toBe(true);
  expect(planSchema.safeParse({ ...plan, current: 1 }).success).toBe(false);
  expect(planSchema.safeParse({ ...plan, tactics: Array(6).fill(tactic) }).success).toBe(false);
});
