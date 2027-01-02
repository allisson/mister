import { checkRegulations, regulationFor } from "@mister/competitions";
import {
  createRandomState,
  dateOfDay,
  type Edition,
  localDay,
  nextInteger,
  type RandomState,
} from "@mister/core";
import { demoDatabase, generateWorld, pyramid } from "@mister/generator";
import { describe, expect, it } from "vitest";
import { createEdition, withNextStages } from "./editions";
import { groupStandings, isOver, tieOf } from "./stages";

const world = generateWorld(demoDatabase.seed);
const allClubs = Object.keys(world.clubs).sort();
const [A, B, C, D, R] = pyramid.map(({ id }) => id as string) as [
  string,
  string,
  string,
  string,
  string,
];
const zone = "America/Sao_Paulo";
const dayOf = (kickoff: number) => dateOfDay(localDay(kickoff as never, zone));

/** Gives every match a drawn score, without the engine, until the edition ends. */
function finish(random: RandomState, edition: Edition, editions: Edition[]): Edition {
  const goals = () => nextInteger(random, 0, 3);
  let next = edition;
  while (!isOver(next)) {
    for (const leg of [1, 2] as const) {
      const matches = next.matches.map((match) => {
        const tie = tieOf(next, match);
        if (match.score || (tie && tie.leg !== leg)) return match;
        const score = { home: goals(), away: goals() };
        const isLevel = tie?.first && score.home + tie.first.home === score.away + tie.first.away;
        const shootout = { home: 4, away: nextInteger(random, 0, 1) * 2 + 3 };
        return {
          ...match,
          score,
          ...(isLevel && tie?.level === "shootout" && { shootout }),
        };
      });
      next = { ...next, matches };
    }
    next = withNextStages({ seed: "s", world }, next, editions);
  }
  return { ...next, final: {} };
}

/** Every division from 2027 on. Each season takes its clubs from the one before. */
function playSeasons(seed: string, last: number): Map<number, Map<string, Edition>> {
  const random = createRandomState(seed, "test");
  const seasons = new Map<number, Map<string, Edition>>();
  let prior: Edition[] = [];
  for (let season = 2027; season <= last; season++) {
    const editions = pyramid.map((competition) => {
      const regulation = regulationFor(competition.regulations, season);
      if (!regulation) throw new Error("No regulation");
      const edition = createEdition({ seed, world }, competition, regulation, season, prior);
      if (!edition) throw new Error(`${competition.id} ${season} could not start`);
      return finish(random, edition, prior);
    });
    seasons.set(season, new Map(editions.map((found) => [found.competitionId, found])));
    prior = editions;
  }
  return seasons;
}

// Long enough for every day of the week to fall on each date.
const seasons = playSeasons("s", 2040);
const at = (season: number, id: string) => seasons.get(season)?.get(id) as Edition;
const orderIn = (edition: Edition, stageId: string) =>
  edition.stages.find(({ id }) => id === stageId)?.order ?? [];

describe("the Brazilian pyramid", () => {
  it("has rules without broken references or totals", () => {
    expect(checkRegulations(pyramid.flatMap(({ regulations }) => regulations))).toEqual([]);
  });

  it("grows the Série C from 24 to 28 clubs in 2028, and no club is in two divisions", () => {
    const sizes = (season: number) => pyramid.map(({ id }) => at(season, id).lots.length);
    expect(sizes(2027)).toEqual([20, 20, 24, 96, 36]);
    for (const season of seasons.keys()) {
      if (season > 2027) expect(sizes(season)).toEqual([20, 20, 28, 96, 32]);
      const clubs = pyramid.flatMap(({ id }) => at(season, id).lots);
      expect(clubs.toSorted()).toEqual(allClubs);
    }
  });

  it("moves exactly who the regulation says", () => {
    for (let season = 2027; season < 2040; season++) {
      for (const { id } of pyramid) {
        const edition = at(season, id);
        const moved = new Set<string>();
        for (const { stageId, first, last, award, to } of edition.regulation.outputs) {
          if (award === "champion" || !to) continue;
          for (const group of orderIn(edition, stageId)) {
            for (const clubId of group.slice(first - 1, last)) {
              moved.add(clubId);
              expect(at(season + 1, to).lots).toContain(clubId);
            }
          }
        }
        const stayed = edition.lots.filter((clubId) => !moved.has(clubId));
        expect(at(season + 1, id).lots).toEqual(expect.arrayContaining(stayed));
        const count = { [A]: 4, [B]: 8, [C]: season === 2027 ? 6 : 10, [D]: 22 }[id];
        expect(moved.size).toBe(count ?? (season === 2027 ? 20 : 16));
      }
    }
  });

  it("plays the right number of matches", () => {
    const count = (season: number, id: string) => at(season, id).matches.length;
    // Groups, and then ties of two legs: 32, 16, 8, 4, 2 and 2, and the final.
    expect(count(2027, D)).toBe(16 * 30 + 2 * (32 + 16 + 8 + 4 + 2 + 2 + 1));
    expect(count(2027, A)).toBe(380);
    expect(count(2027, B)).toBe(384);
    expect(count(2027, C)).toBe(276 + 24 + 2);
    expect(count(2028, C)).toBe(2 * 182 + 24 + 2);
    expect(count(2027, R)).toBe(4 * 72);
    expect(count(2028, R)).toBe(4 * 56);
  });

  it("keeps every stage inside its dates and every club rested, whatever the weekday", () => {
    for (const editions of seasons.values()) {
      for (const edition of editions.values()) {
        for (const { id, calendar } of edition.regulation.stages) {
          const days = edition.matches.flatMap(({ stageId, kickoff }) =>
            stageId === id ? [dayOf(kickoff).slice(5)] : [],
          );
          expect(days.every((day) => day >= calendar.from && day <= calendar.until)).toBe(true);
          for (const pause of calendar.breaks ?? []) {
            expect(days.some((day) => day >= pause.from && day <= pause.until)).toBe(false);
          }
        }
        const last = new Map<string, number>();
        for (const { homeId, awayId, kickoff } of edition.matches) {
          for (const clubId of [homeId, awayId]) {
            expect(kickoff - (last.get(clubId) ?? 0)).toBeGreaterThanOrEqual(68 * 3_600_000);
            last.set(clubId, kickoff);
          }
        }
      }
    }
    // Real dates of 2027.
    const range = (id: string) => {
      const { matches } = at(2027, id);
      return [matches[0], matches.at(-1)].map((match) => dayOf(match?.kickoff ?? 0));
    };
    expect(range(A)).toEqual(["2027-01-30", "2027-11-28"]);
    expect(range(B)).toEqual(["2027-03-20", "2027-11-27"]);
    expect(range(C)).toEqual(["2027-04-03", "2027-10-31"]);
    expect(range(D)).toEqual(["2027-04-03", "2027-09-12"]);
  });

  it("is held even when a pack gives every club the same stadium", () => {
    const [stadiumId] = Object.values(world.clubs).map((club) => club.stadiumId);
    const clubs = Object.fromEntries(
      Object.entries(world.clubs).map(([id, club]) => [id, { ...club, stadiumId }]),
    );
    const shared = { ...world, clubs } as typeof world;
    for (const competition of pyramid) {
      const regulation = regulationFor(competition.regulations, 2027);
      if (!regulation) throw new Error("No regulation");
      const edition = createEdition(
        { seed: "s", world: shared },
        competition,
        regulation,
        2027,
        [],
      );
      expect(edition?.matches.every((match) => match.stadiumId === stadiumId)).toBe(true);
    }
  });

  it("gives a club matchdays of its own, one after the other", () => {
    for (const edition of seasons.get(2027)?.values() ?? []) {
      const seen = new Set<string>();
      for (const { matchday, homeId, awayId } of edition.matches) {
        for (const clubId of [homeId, awayId]) {
          expect(seen.has(`${clubId} ${matchday}`)).toBe(false);
          seen.add(`${clubId} ${matchday}`);
        }
      }
    }
  });
});

describe("the Série D of 2026", () => {
  const edition = at(2027, D);
  const groups = orderIn(edition, "groups");
  const stage = (id: string) =>
    edition.stages.find((found) => found.id === id) as never as {
      groups: string[][];
      order: string[][];
    };

  it("has 16 groups of six neighbors, and four of each go on", () => {
    expect(groups.map((group) => group.length)).toEqual(Array(16).fill(6));
    const states = stage("groups").groups.map(
      (group) =>
        new Set(
          group.map((id) => world.cities[world.clubs[id as never]?.cityId as never]?.regionId),
        ).size,
    );
    expect(Math.max(...states)).toBeLessThanOrEqual(5);
    expect(new Set(stage("second").groups.flat())).toEqual(
      new Set(groups.flatMap((group) => group.slice(0, 4))),
    );
  });

  it("crosses neighbor groups, and the first two decide at home", () => {
    const place = (group: number, place: number) => groups[group - 1]?.[place - 1];
    expect(stage("second").groups.slice(0, 4)).toEqual([
      [place(1, 1), place(2, 4)],
      [place(2, 2), place(1, 3)],
      [place(2, 1), place(1, 4)],
      [place(1, 2), place(2, 3)],
    ]);
    expect(stage("second").groups.at(-1)).toEqual([place(15, 2), place(16, 3)]);
  });

  it("follows the official bracket until the quarterfinals", () => {
    for (const [from, to] of [
      ["second", "third"],
      ["third", "round-of-16"],
    ] as const) {
      const winners = stage(from).order[0] ?? [];
      const ties = stage(to).groups.map((tie) =>
        tie.map((id) => winners.indexOf(id) + 1).sort((a, b) => a - b),
      );
      expect(ties.slice(0, 4)).toEqual([
        [1, 6],
        [2, 5],
        [3, 8],
        [4, 7],
      ]);
    }
  });

  it("promotes the four semifinalists and two of the clubs they beat", () => {
    const [order = []] = stage("quarterfinals").order;
    expect(new Set(stage("semifinals").groups.flat())).toEqual(new Set(order.slice(0, 4)));
    expect(new Set(stage("playoffs").groups.flat())).toEqual(new Set(order.slice(4)));
    const up = [...order.slice(0, 4), ...(stage("playoffs").order[0] ?? []).slice(0, 2)];
    expect(up.every((id) => at(2028, C).lots.includes(id as never))).toBe(true);
    expect(new Set(up).size).toBe(6);
  });

  it("keeps the table of a group as it ended", () => {
    const [first] = edition.stages;
    if (!first) throw new Error("No stage");
    const rows = groupStandings(edition, first, 3);
    expect(rows.map(({ clubId }) => clubId)).toEqual(groups[3]);
    expect(rows.every(({ played }) => played === 10)).toBe(true);
  });
});
