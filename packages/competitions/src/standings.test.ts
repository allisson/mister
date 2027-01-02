import { createRandomState, nextInteger, type RoundRobinStage } from "@mister/core";
import { describe, expect, it } from "vitest";
import { roundRobin } from "./round-robin";
import { computeStandings, type Result } from "./standings";
import { testClubs, testStage } from "./testing";

const clubs = testClubs(20);

/** "1 2-0 3" is club 1 at home beating club 3 by 2 to 0. */
function results(...scores: string[]): Result[] {
  return scores.map((score) => {
    const [home = 0, homeGoals = 0, awayGoals = 0, away = 0] = score.split(/[ -]/).map(Number);
    return {
      homeId: clubs[home - 1] as (typeof clubs)[number],
      awayId: clubs[away - 1] as (typeof clubs)[number],
      homeGoals,
      awayGoals,
    };
  });
}

/** Club numbers from first to last. Lots favor the lower number. */
function order(count: number, tieBreakers: RoundRobinStage["tieBreakers"], ...scores: string[]) {
  const stage = testStage(count, { tieBreakers });
  return computeStandings(stage, clubs.slice(0, count), results(...scores)).map(({ clubId }) =>
    Number(clubId.slice(-2)),
  );
}

describe("standings", () => {
  it("counts what each club did", () => {
    const [first, second, third] = computeStandings(
      testStage(3),
      clubs.slice(0, 3),
      results("1 2-0 2", "2 1-1 3", "3 0-3 1"),
    );
    expect(first).toEqual({
      clubId: "CLUB-01",
      points: 6,
      played: 2,
      wins: 2,
      draws: 0,
      losses: 0,
      goalsFor: 5,
      goalsAgainst: 0,
    });
    expect(second).toMatchObject({ clubId: "CLUB-02", points: 1, draws: 1, losses: 1 });
    expect(third).toMatchObject({ clubId: "CLUB-03", points: 1, goalsFor: 1, goalsAgainst: 4 });
  });

  it("applies each tie-breaker in the order of the regulation", () => {
    // Club 2 has one win and two losses, and club 1 three draws.
    const wins = ["1 0-0 3", "1 0-0 4", "1 0-0 5", "2 1-0 3", "4 1-0 2", "5 1-0 2"];
    expect(order(5, ["drawLots"], ...wins).indexOf(1)).toBeLessThan(
      order(5, ["drawLots"], ...wins).indexOf(2),
    );
    expect(order(5, ["wins", "drawLots"], ...wins).indexOf(2)).toBeLessThan(
      order(5, ["wins", "drawLots"], ...wins).indexOf(1),
    );

    const goals = ["1 1-0 3", "2 5-3 4"];
    expect(order(4, ["goalDifference", "drawLots"], ...goals).slice(0, 2)).toEqual([2, 1]);
    const scored = ["1 1-0 3", "2 4-3 4"];
    expect(order(4, ["goalDifference", "drawLots"], ...scored).slice(0, 2)).toEqual([1, 2]);
    expect(order(4, ["goalsScored", "drawLots"], ...scored).slice(0, 2)).toEqual([2, 1]);
  });

  it("counts head to head only among the clubs still tied", () => {
    // Each club beat one of the others. Club 1 scored two goals, and 2 and 3 scored one.
    const scores = ["1 2-0 3", "3 1-0 2", "2 1-0 1"];
    // Among the three, the goal difference decides.
    expect(order(3, ["headToHead", "drawLots"], ...scores)).toEqual([1, 2, 3]);
    // Once the goals scored put club 1 apart, only the win of club 3 over club 2 counts.
    expect(order(3, ["goalsScored", "headToHead", "drawLots"], ...scores)).toEqual([1, 3, 2]);
  });

  it("can leave head to head for only two clubs, and then count the cards", () => {
    const scores = ["1 2-0 3", "3 1-0 2", "2 1-0 1"];
    expect(order(3, ["headToHeadOfTwo", "drawLots"], ...scores)).toEqual([1, 2, 3]);
    expect(order(2, ["headToHeadOfTwo", "drawLots"], "2 1-0 1", "1 1-0 2", "2 0-0 1")).toEqual([
      1, 2,
    ]);
    const pair = ["2 1-0 1", "1 1-0 3", "1 1-0 4", "2 1-1 4", "2 2-2 3", "2 0-0 5", "1 0-0 5"];
    expect(order(5, ["headToHeadOfTwo", "drawLots"], ...pair).slice(0, 2)).toEqual([1, 2]);

    const cards = (yellows: number, reds: number) => ({ yellows, reds });
    const played = results("1 1-1 2").map((result) => ({
      ...result,
      cards: { home: cards(1, 1), away: cards(4, 1) },
    }));
    const first = (tieBreakers: RoundRobinStage["tieBreakers"], home = cards(1, 1)) =>
      computeStandings(
        testStage(2, { tieBreakers }),
        [clubs[1], clubs[0]] as typeof clubs,
        played.map((result) => ({ ...result, cards: { ...result.cards, home } })),
      )[0]?.clubId;
    expect(first(["fewerReds", "drawLots"])).toBe("CLUB-02");
    expect(first(["fewerReds", "fewerYellows", "drawLots"])).toBe("CLUB-01");
    expect(first(["fewerReds", "fewerYellows", "drawLots"], cards(0, 2))).toBe("CLUB-02");
  });

  it("keeps the drawn lots when nothing else separates", () => {
    const stage = testStage(3);
    const lots = [clubs[2], clubs[0], clubs[1]] as typeof clubs;
    expect(computeStandings(stage, lots, []).map(({ clubId }) => clubId)).toEqual(lots);
  });

  it("does not depend on the order of the results, and scored equals conceded", () => {
    const random = createRandomState("seed", "results");
    const played = roundRobin(random, clubs, 2).map(({ homeId, awayId }) => ({
      homeId,
      awayId,
      homeGoals: nextInteger(random, 0, 3),
      awayGoals: nextInteger(random, 0, 3),
    }));
    const table = computeStandings(testStage(), clubs, played);
    expect(computeStandings(testStage(), clubs, played.toReversed())).toEqual(table);
    const total = (field: "goalsFor" | "goalsAgainst" | "wins" | "losses" | "played") =>
      table.reduce((sum, row) => sum + row[field], 0);
    expect(total("played")).toBe(760);
    expect(total("goalsFor")).toBe(total("goalsAgainst"));
    expect(total("wins")).toBe(total("losses"));
  });
});
