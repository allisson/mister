import {
  type Berth,
  entityIdSchemas,
  type Regulation,
  type RoundRobinStage,
  regulationSchema,
} from "@mister/core";
import { describe, expect, it } from "vitest";
import { checkRegulations, regulationFor } from "./regulation";
import { testClubs, testRegulation, testStage } from "./testing";

const competition = entityIdSchemas.competition;
const regionIds = [entityIdSchemas.region.parse("REGION-1")];
const fromStage = (stageId: string, first: number, last: number): Berth => ({
  from: "stage",
  stageId,
  first,
  last,
  replace: false,
});
const prior = (competitionId: string, first: number, last: number, stageId = "liga"): Berth => ({
  from: "priorStandings",
  competitionId: competition.parse(competitionId),
  stageId,
  first,
  last,
  replace: true,
});
const reasons = (...regulations: Regulation[]) =>
  checkRegulations(regulations).map(({ reason, value }) => `${reason} ${value}`);

/** A league whose first eight go on to a final stage. */
function twoStages(final: Partial<RoundRobinStage> = {}, league: Partial<RoundRobinStage> = {}) {
  const { calendar } = testStage();
  return testRegulation({
    stages: [
      testStage(20, { calendar: { ...calendar, until: "09-30" }, legs: 1, ...league }),
      testStage(8, {
        id: "final",
        berths: [fromStage("liga", 1, 8)],
        calendar: { ...calendar, from: "10-01" },
        ...final,
      }),
    ],
    outputs: [{ stageId: "final", first: 1, last: 1, award: "champion" }],
  });
}

describe("regulation", () => {
  it("accepts the demo league and linked stages", () => {
    expect(reasons(testRegulation())).toEqual([]);
    expect(reasons(twoStages())).toEqual([]);
  });

  it("explains that a format is not available", () => {
    const stage = { ...testStage(), type: "swiss" };
    const result = regulationSchema.safeParse({ ...testRegulation(), stages: [stage] });
    expect(result.error?.issues).toMatchObject([{ path: ["stages", 0, "type"] }]);
  });

  it.each([
    ["no draw at the end", { tieBreakers: ["wins"] }],
    ["a repeated tie-breaker", { tieBreakers: ["wins", "wins", "drawLots"] }],
    ["places out of order", { berths: [fromStage("liga", 3, 2)] }],
    ["a day that not every year has", { calendar: { ...testStage().calendar, from: "02-29" } }],
  ])("refuses %s", (_, change) => {
    const stages = [{ ...testStage(), ...change }];
    expect(regulationSchema.safeParse({ ...testRegulation(), stages }).success).toBe(false);
  });

  it("applies each version from its season on", () => {
    const first = testRegulation();
    const second = testRegulation({ version: 2, fromSeason: 2029 });
    const version = (season: number) => regulationFor([second, first], season)?.version;
    expect([2026, 2027, 2028, 2029, 2040].map(version)).toEqual([undefined, 1, 1, 2, 2]);
    expect(reasons(first, second)).toEqual([]);
    // A correction of the first version does not replace the second.
    const correction = testRegulation({ version: 3 });
    expect(regulationFor([first, second, correction], 2028)?.version).toBe(3);
    expect(regulationFor([first, second, correction], 2029)?.version).toBe(2);
    expect(reasons(first, testRegulation())).toEqual(["repeatedVersion 1"]);
  });

  it("finds stages that wait for each other", () => {
    const regulation = twoStages({}, { clubs: 8, berths: [fromStage("final", 1, 8)] });
    expect(
      checkRegulations([regulation])
        .filter(({ reason }) => reason === "stageCycle")
        .map(({ stageId }) => stageId),
    ).toEqual(["liga", "final"]);
  });

  it.each<[string, Regulation, string[]]>([
    [
      "a stage that does not exist",
      twoStages({ berths: [fromStage("x", 1, 8)] }),
      ["missingStage x"],
    ],
    [
      "a repeated stage",
      testRegulation({ stages: [testStage(), testStage()] }),
      ["repeatedStage liga"],
    ],
    [
      "a place beyond the last club",
      twoStages({ berths: [fromStage("liga", 14, 21)] }),
      ["placeOutOfRange 21"],
    ],
    [
      "the same place twice",
      twoStages({ berths: [fromStage("liga", 1, 4), fromStage("liga", 4, 7)] }),
      ["repeatedPlace 4"],
    ],
    [
      "the same club twice",
      testRegulation({
        stages: [
          testStage(3, { berths: [{ from: "list", clubIds: [...testClubs(2), ...testClubs(1)] }] }),
        ],
      }),
      ["repeatedClub CLUB-01"],
    ],
    [
      "more clubs than places",
      testRegulation({ stages: [testStage(20, { clubs: 19 })] }),
      ["wrongClubCount 20"],
    ],
    [
      "a stage that starts before the other ends",
      twoStages({ calendar: { ...testStage().calendar, from: "09-30" } }),
      ["stageStartsTooEarly 09-30"],
    ],
    [
      "a stage that ends before it starts",
      testRegulation({
        stages: [testStage(20, { calendar: { ...testStage().calendar, until: "03-01" } })],
      }),
      ["endsBeforeStart 03-01"],
    ],
    [
      "two champions",
      testRegulation({ outputs: [{ stageId: "liga", first: 1, last: 2, award: "champion" }] }),
      ["championCount 2"],
    ],
    [
      "groups of different sizes",
      testRegulation({
        stages: [testStage(20, { groups: { by: "region", count: 3, regionIds } })],
        outputs: [],
      }),
      ["unevenGroups 3"],
    ],
    [
      "a seed in two groups",
      testRegulation({
        outputs: [],
        stages: [
          testStage(4, {
            groups: {
              by: "seed",
              seeds: [
                [1, 4],
                [2, 4],
              ],
            },
          }),
        ],
      }),
      ["wrongSeeds 1 4 2 4"],
    ],
    [
      "a competition that does not exist",
      testRegulation({ stages: [testStage(20, { berths: [prior("OTHER", 1, 20)] })] }),
      ["missingCompetition OTHER"],
    ],
  ])("finds %s", (_, regulation, expected) => {
    expect(reasons(regulation)).toEqual(expected);
  });

  it("orders days by the season when it crosses the year", () => {
    const { calendar } = testStage();
    const stages = [testStage(20, { calendar: { ...calendar, from: "08-10", until: "05-25" } })];
    expect(reasons(testRegulation({ stages, seasonStart: "07-01" }))).toEqual([]);
    expect(reasons(testRegulation({ stages }))).toEqual(["endsBeforeStart 05-25"]);
  });

  it("compares places with the version in force the season before", () => {
    const small = testRegulation({ stages: [testStage(24)] });
    const large = testRegulation({ version: 2, fromSeason: 2028, stages: [testStage(28)] });
    const other = (fromSeason: number) =>
      testRegulation({
        competitionId: competition.parse("OTHER"),
        fromSeason,
        stages: [testStage(2, { berths: [prior("DEMO-LIGA", 27, 28)] })],
      });
    expect(reasons(small, large, other(2028))).toEqual(["placeOutOfRange 28"]);
    expect(reasons(small, large, other(2029))).toEqual([]);
  });
});
