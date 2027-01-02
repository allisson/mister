import { type Career, careerIdSchema, careerSchema, type Edition } from "@mister/core";
import { demoDatabase, generateWorld, pyramid } from "@mister/generator";
import { describe, expect, it } from "vitest";
import {
  careerView,
  competitionList,
  competitionView,
  gameHandlers,
  historyView,
  leagueSummary,
  matchdayView,
  messageList,
  processCommand,
  rulesView,
  seasonView,
  stageView,
  startCareer,
} from ".";
import { testCommand } from "./scenario";

/** Vesperata, of the Série D. */
const clubId = "BRA-CLUB-0066";
const D = "BRA-SERIE-D";

const first = startCareer(
  { manager: "Ana", birthDate: "1985-01-01", clubId, seed: "s" },
  {
    id: careerIdSchema.parse("00000000-0000-4000-8000-000000000001"),
    database: { id: demoDatabase.id, version: demoDatabase.version },
    packs: [],
    competitions: [...pyramid],
    world: generateWorld(demoDatabase.seed),
  },
);

/** A holiday until a day, with the assistant in charge of every match. */
function until(given: Career, day: string): Career {
  let career = given;
  const end = Date.parse(`${day}T12:00:00Z`);
  while (career.clock < end) {
    const command = testCommand(career, career.revision + 1, "AdvanceDay", { holidayUntil: day });
    const result = processCommand(career, gameHandlers, command);
    if (result.response.status !== "accepted") throw new Error(JSON.stringify(result.response));
    career = result.career;
  }
  return career;
}
const editionOf = (career: Career, id: string, season = 2027) =>
  career.editions.find(
    (edition) => edition.competitionId === id && edition.season === season,
  ) as Edition;

describe("a career in the pyramid", () => {
  const june = until(first, "2027-06-20");
  const december = until(june, "2027-12-30");
  const january = until(december, "2028-01-02");

  it("starts every division, and shows the one of the manager", () => {
    expect(first.editions.map(({ lots }) => lots.length)).toEqual([20, 20, 24, 96, 36]);
    expect(competitionList(first, 2027).filter(({ isOwn }) => isOwn)).toMatchObject([
      { id: D, shortName: "Série D", clubs: 96, from: "04-03", until: "09-12" },
    ]);
    expect(leagueSummary(first)).toMatchObject({ id: D, state: "held", run: { status: "open" } });
    expect(competitionView(first, D)?.edition?.stages.map(({ isStarted }) => isStarted)).toEqual([
      true,
      ...Array(7).fill(false),
    ]);
  });

  it("starts the knockout after the groups, with kicks when a tie is level", () => {
    const view = competitionView(june, D)?.edition;
    expect(view?.stages.filter(({ isStarted }) => isStarted).map(({ id }) => id)).toEqual([
      "groups",
      "second",
      "third",
    ]);
    const ties = stageView(june, D, 2027, "second")?.ties ?? [];
    expect(ties).toHaveLength(32);
    for (const { legs, total, winner, shootout } of ties) {
      expect(legs).toHaveLength(2);
      const isLevel = total?.[0] === total?.[1];
      expect(winner?.by).toBe(isLevel ? "shootout" : "goals");
      if (!isLevel) expect(shootout).toBeNull();
      const leader = (isLevel ? shootout : total) as [number, number];
      expect(leader[winner?.index ?? 0]).toBeGreaterThan(leader[winner?.index === 0 ? 1 : 0]);
    }
    expect(ties.some(({ shootout }) => shootout)).toBe(true);
    const group = view?.stages[0]?.ownGroup ?? -1;
    expect(matchdayView(june, D, 2027, 1, group)).toHaveLength(3);
    expect(matchdayView(june, D, 2027, 1)).toHaveLength(48);
  });

  it("forgets only what happened in the matches of the other divisions", () => {
    for (const edition of december.editions) {
      expect(edition.final).toBeDefined();
      expect(edition.matches.every(({ score }) => score)).toBe(true);
      const isOwn = edition.competitionId === D;
      expect(edition.matches.some(({ incidents }) => incidents)).toBe(isOwn);
      expect(Object.values(edition.players).some(({ goals }) => goals > 5)).toBe(true);
    }
    expect(messageList(december).filter(({ type }) => type === "leagueEnded")).toHaveLength(1);
    expect(historyView(december)).toHaveLength(1);
  });

  it("clears the yellow cards before the knockout", () => {
    const before = until(first, "2027-05-20");
    const cautions = (career: Career) =>
      Object.values(editionOf(career, D).players).filter((player) => player.cautions > 0).length;
    expect(cautions(before)).toBeGreaterThan(300);
    expect(cautions(until(before, "2027-06-02"))).toBe(0);
  });

  it("tells who moves, and what the next season is like", () => {
    const view = seasonView(december, "BRA-SERIE-C", 2027);
    expect(view?.moves.map(({ award, to, clubs }) => [award, to, clubs.length])).toEqual([
      ["promotion", "Série B", 4],
      ["relegation", "Série D", 2],
    ]);
    expect(view?.next).toEqual({
      before: 24,
      clubs: 28,
      stay: 18,
      arrivals: [
        { name: "Série B", count: 4 },
        { name: "Série D", count: 6 },
      ],
    });
    expect(view?.divisions).toHaveLength(5);
    expect(view).toMatchObject({ own: null, run: null, championPoints: null });
    expect(seasonView(december, "BRA-SERIE-A", 2027)?.championPoints).toBeGreaterThan(50);
    expect(seasonView(december, "BRA-REGIONAL", 2027)?.champion).toBeNull();
    expect(rulesView(december, D, 2027)?.names["BRA-REGIONAL"]).toBe("Regional");
  });

  it("starts 2028 with 28 clubs in the Série C and nobody in two divisions", () => {
    const open = january.editions.filter(({ season }) => season === 2028);
    expect(open.map(({ lots }) => lots.length)).toEqual([20, 20, 28, 96, 32]);
    expect(new Set(open.flatMap(({ lots }) => lots)).size).toBe(196);
    const own = open.find(({ lots }) => lots.includes(clubId as never));
    expect(leagueSummary(january)).toMatchObject({ id: own?.competitionId, season: 2028 });
    expect(careerSchema.parse(JSON.parse(JSON.stringify(january)))).toEqual(january);
  });

  it("is the same when it is interrupted", () => {
    const reload = (career: Career) => careerSchema.parse(JSON.parse(JSON.stringify(career)));
    const again = until(reload(june), "2027-06-28");
    expect(JSON.stringify(again)).toBe(JSON.stringify(until(june, "2027-06-28")));
    expect(careerView(june).match).toBeNull();
  });
});
