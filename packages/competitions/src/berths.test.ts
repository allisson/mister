import { entityIdSchemas } from "@mister/core";
import { describe, expect, it } from "vitest";
import { resolveBerths } from "./berths";
import type { Berth } from "./regulation";
import { testClubs, testStage } from "./testing";

const clubs = testClubs(10);
const competitionId = entityIdSchemas.competition.parse("OTHER");
const list = (...numbers: number[]): Berth => ({
  from: "list",
  clubIds: numbers.map((number) => clubs[number - 1] as (typeof clubs)[number]),
});
const places = (first: number, last: number, replace = true): Berth => ({
  from: "priorStandings",
  competitionId,
  stageId: "liga",
  first,
  last,
  replace,
});

/** Resolves against standings where club 1 is first, club 2 is second and so on. */
function resolve(berths: Berth[], standings: typeof clubs | undefined = clubs) {
  const result = resolveBerths(testStage(4, { berths }), () => standings);
  return result.ok ? result.clubIds.map((id) => Number(id.slice(-2))) : result.problems;
}

describe("berths", () => {
  it("takes clubs from a list and from standings", () => {
    expect(resolve([list(9, 10), places(1, 2)])).toEqual([9, 10, 1, 2]);
  });

  it("keeps the first berth of a club and gives the other to the next placed", () => {
    expect(resolve([list(1, 3), places(1, 2)])).toEqual([1, 3, 2, 4]);
  });

  it("never gives a substitute the place of a club with its own berth", () => {
    expect(resolve([list(1), places(1, 1), places(2, 3)])).toEqual([1, 2, 3, 4]);
  });

  it("reports a berth that nobody may take", () => {
    expect(resolve([list(1, 2), places(2, 3, false)])).toEqual([
      { reason: "vacantBerth", berth: 1, place: 2, clubId: "CLUB-02" },
    ]);
    expect(resolve([list(10), places(8, 10)])).toEqual([
      { reason: "vacantBerth", berth: 1, place: 10, clubId: "CLUB-10" },
    ]);
  });

  it("reports standings that are too short or do not exist", () => {
    expect(resolve([places(1, 4)], testClubs(3))).toEqual([
      { reason: "vacantBerth", berth: 0, place: 4 },
    ]);
    const stage = testStage(4, { berths: [places(1, 4)] });
    expect(resolveBerths(stage, () => undefined)).toEqual({
      ok: false,
      problems: [{ reason: "missingStandings", berth: 0 }],
    });
  });
});
