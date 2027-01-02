import { createRandomState, entityIdSchemas, type KnockoutStage } from "@mister/core";
import { describe, expect, it } from "vitest";
import {
  campaignOrder,
  formGroups,
  settleTie,
  stageOrder,
  stagePairings,
  type TieResult,
} from "./stages";
import { testClubs, testStage } from "./testing";

const clubs = testClubs(8);
const numbers = (groups: readonly (readonly string[])[]) =>
  groups.map((group) => group.map((id) => Number(id.slice(-2))));
const club = (number: number) => clubs[number - 1] as (typeof clubs)[number];
const result = (home: number, homeGoals: number, awayGoals: number, away: number): TieResult => ({
  homeId: club(home),
  awayId: club(away),
  homeGoals,
  awayGoals,
});

const { berths, calendar } = testStage(4);
const knockout: KnockoutStage = {
  id: "semi",
  type: "knockout",
  clubs: 4,
  berths,
  calendar,
  seeds: "berths",
  ties: [
    [1, 4],
    [2, 3],
  ],
  host: "first",
  level: "shootout",
};
const none = () => undefined;

describe("stages", () => {
  it("divides the clubs by neighborhood, and leaves unknown regions for the end", () => {
    const regionIds = ["NORTH", "SOUTH"].map((id) => entityIdSchemas.region.parse(id));
    const regionOf = (id: string) =>
      id === "CLUB-01" ? undefined : regionIds[Number(id.slice(-2)) % 2];
    const stage = testStage(8, { groups: { by: "region", count: 2, regionIds } });
    expect(numbers(formGroups(stage, clubs, clubs, regionOf))).toEqual([
      [2, 4, 6, 8],
      [3, 5, 7, 1],
    ]);
  });

  it("divides the clubs by seed, or keeps them all together", () => {
    const seeds = [
      [1, 4, 5, 8],
      [2, 3, 6, 7],
    ];
    const stage = testStage(8, { groups: { by: "seed", seeds } });
    expect(numbers(formGroups(stage, clubs, clubs, none))).toEqual(seeds);
    expect(formGroups(testStage(8), clubs, clubs, none)).toEqual([clubs]);
  });

  it("plays every group on the same matchdays, and a tie once at each home", () => {
    const random = createRandomState("seed", "stages");
    const groups = [clubs.slice(0, 4), clubs.slice(4)];
    const pairings = stagePairings(random, testStage(8), groups);
    expect(pairings).toHaveLength(24);
    expect(pairings.filter(({ matchday }) => matchday === 6)).toHaveLength(4);
    expect(stagePairings(random, knockout, [[club(1), club(4)]])).toEqual([
      { matchday: 1, homeId: club(4), awayId: club(1) },
      { matchday: 2, homeId: club(1), awayId: club(4) },
    ]);
  });

  it("gives the second leg at home to the first of the pair or to the best campaign", () => {
    const four = clubs.slice(0, 4);
    const campaign = [club(3), club(4), club(2), club(1)];
    const pairs = (changes: Partial<KnockoutStage>) =>
      numbers(formGroups({ ...knockout, ...changes }, four, campaign, none));
    expect(pairs({})).toEqual([
      [1, 4],
      [2, 3],
    ]);
    expect(pairs({ host: "campaign" })).toEqual([
      [4, 1],
      [3, 2],
    ]);
    expect(pairs({ seeds: "campaign" })).toEqual([
      [3, 1],
      [4, 2],
    ]);
  });

  it("settles a tie on the goals of both legs, then on kicks, then for the host", () => {
    const tie = [club(1), club(2)];
    const winner = (...legs: TieResult[]) => settleTie(tie, legs)[0];
    expect(winner(result(2, 2, 0, 1), result(1, 3, 0, 2))).toBe(club(1));
    expect(winner(result(2, 2, 0, 1), result(1, 1, 0, 2))).toBe(club(2));
    const level = result(1, 2, 0, 2);
    expect(winner(result(2, 2, 0, 1), level)).toBe(club(1));
    const kicks = { ...level, shootout: { home: 3, away: 4 } };
    expect(winner(result(2, 2, 0, 1), kicks)).toBe(club(2));
  });

  it("orders a knockout stage with the winners first, and groups one by one", () => {
    const groups = [
      [club(1), club(4)],
      [club(2), club(3)],
    ];
    const results = [
      result(4, 1, 0, 1),
      result(1, 0, 0, 4),
      result(3, 0, 0, 2),
      result(2, 1, 0, 3),
    ];
    expect(numbers(stageOrder(knockout, { groups }, clubs, results))).toEqual([[4, 2, 1, 3]]);
    expect(numbers(stageOrder(testStage(4), { groups }, clubs, results))).toEqual([
      [4, 1],
      [2, 3],
    ]);
  });

  it("ranks the campaign of every club in all the stages", () => {
    const results = [result(1, 1, 0, 2), result(3, 3, 0, 2), result(1, 0, 0, 4)];
    expect(numbers([campaignOrder([knockout], clubs.slice(0, 4), results)])).toEqual([
      [1, 3, 4, 2],
    ]);
  });
});
