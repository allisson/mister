import { createRandomState } from "@mister/core";
import { describe, expect, it } from "vitest";
import { type Pairing, roundRobin } from "./round-robin";
import { testClubs } from "./testing";

const draw = (count: number, legs: number, seed = "seed") =>
  roundRobin(createRandomState(seed, "edition"), testClubs(count), legs);

/** "H" or "A" for each match of a club, in order. */
const venues = (pairings: Pairing[], clubId: string) =>
  pairings
    .filter(({ homeId, awayId }) => homeId === clubId || awayId === clubId)
    .map(({ homeId }) => (homeId === clubId ? "H" : "A"))
    .join("");

const counts = Array.from({ length: 39 }, (_, index) => index + 2);

describe("round robin", () => {
  it("gives 20 clubs in two legs 380 matches, 38 each and 19 at home", () => {
    const pairings = draw(20, 2);
    expect(pairings).toHaveLength(380);
    expect(new Set(pairings.map(({ homeId, awayId }) => `${homeId} ${awayId}`)).size).toBe(380);
    for (const clubId of testClubs(20)) {
      const played = venues(pairings, clubId);
      expect(played).toHaveLength(38);
      expect(played.replaceAll("A", "")).toHaveLength(19);
    }
  });

  it.each(counts)("is complete and balanced with %i clubs", (count) => {
    for (const legs of [1, 2, 3, 4]) {
      const pairings = draw(count, legs);
      const turns = count % 2 === 0 ? count - 1 : count;
      expect(pairings).toHaveLength((legs * count * (count - 1)) / 2);

      const meetings = new Map<string, number>();
      for (const { homeId, awayId } of pairings) {
        const pair = [homeId, awayId].sort().join(" ");
        meetings.set(pair, (meetings.get(pair) ?? 0) + 1);
      }
      expect(new Set(meetings.values())).toEqual(new Set([legs]));

      for (let matchday = 1; matchday <= legs * turns; matchday++) {
        const clubs = pairings
          .filter((pairing) => pairing.matchday === matchday)
          .flatMap(({ homeId, awayId }) => [homeId, awayId]);
        expect(new Set(clubs).size).toBe(clubs.length);
        expect(clubs).toHaveLength(count - (count % 2));
      }

      const limit = count === 4 && legs > 1 ? 3 : 2;
      for (const clubId of testClubs(count)) {
        const played = venues(pairings, clubId);
        const home = played.replaceAll("A", "").length;
        expect(Math.abs(2 * home - played.length)).toBeLessThanOrEqual(1);
        expect(played).not.toMatch(new RegExp(`H{${limit + 1}}|A{${limit + 1}}`));
      }
    }
  });

  it("gives every club of an odd league one bye in each leg", () => {
    const pairings = draw(7, 2);
    const byes = testClubs(7).map((clubId) =>
      Array.from({ length: 14 }, (_, index) => index + 1).filter(
        (matchday) =>
          !pairings.some(
            (pairing) =>
              pairing.matchday === matchday &&
              (pairing.homeId === clubId || pairing.awayId === clubId),
          ),
      ),
    );
    for (const [first = 0, second, ...rest] of byes) {
      expect(first).toBeLessThanOrEqual(7);
      expect(second).toBe(first + 7);
      expect(rest).toEqual([]);
    }
    expect(new Set(byes.map(([first]) => first)).size).toBe(7);
  });

  it("repeats the first leg with home and away exchanged", () => {
    const pairings = draw(20, 2);
    const first = pairings.slice(0, 190);
    expect(pairings.slice(190)).toEqual(
      first.map(({ matchday, homeId, awayId }) => ({
        matchday: matchday + 19,
        homeId: awayId,
        awayId: homeId,
      })),
    );
  });

  it("depends only on the seed", () => {
    expect(draw(20, 2)).toEqual(draw(20, 2));
    expect(draw(20, 2)).not.toEqual(draw(20, 2, "other"));
  });
});
