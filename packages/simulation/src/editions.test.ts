import {
  type Career,
  careerIdSchema,
  careerSchema,
  type Edition,
  type EditionMatch,
  instantSchema,
  type World,
} from "@mister/core";
import { demoCompetition, demoDatabase, generateWorld } from "@mister/generator";
import { describe, expect, it } from "vitest";
import {
  advancedDay,
  calendarView,
  careerView,
  competitionView,
  gameHandlers,
  leagueSummary,
  matchdayView,
  messageList,
  processCommand,
  startCareer,
  withEditions,
} from ".";
import { provisionalScore } from "./provisional-match";
import { testCommand } from "./scenario";

const world = generateWorld(demoDatabase.seed);
const clubId = "BRA-CLUB-0001";
const date = (clock: number) => new Date(clock - 3 * 3_600_000).toISOString().slice(0, 16);
const at = (text: string) => instantSchema.parse(Date.parse(`${text}-03:00`));

const start = (seed = "s", from: World = world) =>
  startCareer(
    { manager: "Ana", birthDate: "1985-01-01", clubId, seed },
    {
      id: careerIdSchema.parse("00000000-0000-4000-8000-000000000001"),
      database: { id: "test", version: "1.0.0" },
      packs: [],
      competitions: [demoCompetition],
      world: from,
    },
  );

/** Presses Continue until it stops. Command IDs come from the revision, so runs can be compared. */
function untilStop(career: Career, holidayUntil: string | null = null, twice = false): Career {
  for (;;) {
    const command = testCommand(career, career.revision + 1, "AdvanceDay", { holidayUntil });
    const { career: next, response } = processCommand(career, gameHandlers, command);
    if (response.status !== "accepted") throw new Error(JSON.stringify(response));
    career = twice ? processCommand(next, gameHandlers, command).career : next;
    if (advancedDay(response)?.stopped) return career;
  }
}
const reload = (career: Career) => careerSchema.parse(JSON.parse(JSON.stringify(career)));
const edition = (career: Career, index = 0) => career.editions[index] as Edition;
const scores = (edition: Edition) => edition.matches.flatMap(({ score }) => (score ? [score] : []));

describe("a season of the demo league", () => {
  const first = start();
  const stops: Career[] = [];
  for (let career = first; !edition(career).final; ) {
    career = untilStop(career);
    stops.push(career);
  }
  const end = stops.at(-1) as Career;

  it("stops after each of the 38 matches of the club, with the score and nothing else", () => {
    expect(date(careerView(first).nextStop ?? 0)).toMatch(/^2027-03-1[34]T/);
    expect(stops).toHaveLength(38);
    for (const [index, career] of stops.entries()) {
      const league = leagueSummary(career);
      expect(league?.last).toMatchObject({ matchday: index + 1, score: expect.anything() });
      expect(career.clock).toBe((league?.last?.kickoff ?? 0) + 2 * 3_600_000);
      expect(league?.standing?.played).toBe(index + 1);
      if (index < 37) expect(career.messages).toEqual([]);
    }
    // The clubs that play later in the same matchday have one match less.
    expect(scores(edition(stops[0] as Career)).length).toBeLessThanOrEqual(10);
  });

  it("gives every club 38 matches, and as many goals for as against", () => {
    const view = competitionView(end, "DEMO-LIGA");
    const rows = view?.edition?.standings ?? [];
    expect(rows).toHaveLength(20);
    expect(rows.every(({ played }) => played === 38)).toBe(true);
    const total = (key: "goalsFor" | "goalsAgainst") =>
      rows.reduce((sum, row) => sum + row[key], 0);
    expect(total("goalsFor")).toBe(total("goalsAgainst"));
    const goals = scores(edition(end)).reduce((sum, { home, away }) => sum + home + away, 0);
    expect(total("goalsFor")).toBe(goals);
    expect(scores(edition(end))).toHaveLength(380);
    expect(rows.map(({ points }) => points)).toEqual(
      rows.map(({ points }) => points).sort((a, b) => b - a),
    );
    expect(matchdayView(end, "DEMO-LIGA", 2027, 38)).toHaveLength(10);
  });

  it("freezes the champion and the standings, and says it in one message", () => {
    const { final } = edition(end);
    expect(date(end.clock)).toBe("2027-11-28T18:00");
    expect(final?.championId).toBe(final?.standings[0]?.clubId);
    expect(messageList(end)).toMatchObject([
      {
        type: "leagueEnded",
        result: {
          name: "Liga Nacional",
          season: 2027,
          champion: { id: final?.championId },
          championPoints: final?.standings[0]?.points,
          clubs: 20,
          nextFrom: "03-08",
          standing: leagueSummary(end)?.standing,
        },
      },
    ]);
    expect(competitionView(reload(end), "DEMO-LIGA")?.edition?.champion?.id).toBe(
      final?.championId,
    );
    // Only the yearly dates are left.
    expect(end.queue.map(({ type }) => type).sort()).toEqual([
      "contractsEnding",
      "contractsRenewed",
      "newYear",
    ]);
  });

  it("is the same when it is interrupted halfway and every day is sent twice", () => {
    let career = untilStop(reload(stops[17] as Career), null, true);
    while (!edition(career).final) career = untilStop(career, null, true);
    expect(JSON.stringify(career)).toBe(JSON.stringify(end));
  });

  it("plays the same matches during a holiday, without stopping for them", () => {
    const career = untilStop(first, "2027-11-29");
    expect(date(career.clock)).toBe("2027-11-29T09:00");
    expect(edition(career)).toEqual(edition(end));
  });

  it("draws another calendar for the same clubs the next year, and keeps the old edition", () => {
    let career = end;
    for (let i = 0; i < 3; i++) career = untilStop(career);
    expect(date(career.clock)).toBe("2028-01-01T09:00");
    expect(career.editions).toHaveLength(2);
    expect(edition(career)).toBe(edition(end));
    const pairs = ({ matches }: Edition) => matches.map(({ homeId, awayId }) => homeId + awayId);
    expect(pairs(edition(career, 1))).not.toEqual(pairs(edition(career)));
    expect(pairs(edition(career, 1)).sort()).toEqual(pairs(edition(career)).sort());
    expect(competitionView(career, "DEMO-LIGA")?.seasons).toEqual([2028, 2027]);
    expect(competitionView(career, "DEMO-LIGA", 2027)?.edition?.champion).not.toBeNull();
    career = untilStop(career);
    expect(leagueSummary(career)).toMatchObject({ season: 2028, last: { matchday: 1 } });

    // The end of the second edition leaves the first as it was, with its one message.
    career = untilStop(career, "2028-12-20");
    expect(edition(career)).toBe(edition(end));
    const ended = messageList(career).filter(({ type }) => type === "leagueEnded");
    expect(ended.map(({ result }) => result?.season)).toEqual([2028, 2027]);
  });

  it("shows the matches of the club in the calendar, in order", () => {
    const items = calendarView(stops[0] as Career);
    const matches = items.filter(({ type }) => type === "match");
    expect(matches).toHaveLength(38);
    expect(matches.filter(({ match }) => match?.score)).toHaveLength(1);
    expect(items.map(({ at }) => at)).toEqual(items.map(({ at }) => at).sort((a, b) => a - b));
    expect(new Set(items.map(({ type }) => type))).toEqual(
      new Set(["careerStart", "match", "contractsEnding", "contractsRenewed", "newYear"]),
    );
  });
});

describe("when a career gets its league", () => {
  const without = (clock: string): Career => {
    const career = start();
    const queue = career.queue.filter(({ type }) => type !== "matches");
    return { ...career, queue, editions: [], clock: at(clock) };
  };

  it("joins this year before the first match", () => {
    const career = withEditions(without("2027-03-12T09:00"));
    expect(leagueSummary(career)).toMatchObject({ state: "held", standing: { played: 0 } });
    expect(career.queue.filter(({ type }) => type === "matches")).toHaveLength(1);
  });

  it("waits for the next year after it, without inventing results", () => {
    let career = withEditions(without("2027-08-20T09:00"));
    expect(career.editions).toEqual([]);
    expect(career.messages).toEqual([]);
    expect(leagueSummary(career)).toMatchObject({ state: "nextSeason", last: null });
    expect(competitionView(career, "DEMO-LIGA")).toMatchObject({ seasons: [], edition: null });
    for (let i = 0; i < 3; i++) career = untilStop(career);
    expect(leagueSummary(career)).toMatchObject({ season: 2028, state: "held" });
  });

  it("goes on without it when the calendar is impossible, and explains it every year", () => {
    const [stadiumId] = Object.values(world.clubs).map((club) => club.stadiumId);
    const clubs = Object.fromEntries(
      Object.entries(world.clubs).map(([id, club]) => [id, { ...club, stadiumId }]),
    );
    let career = start("s", { ...world, clubs } as World);
    expect(career.editions).toEqual([]);
    expect(messageList(career)).toMatchObject([{ type: "leagueNotHeld", read: false }]);
    expect(leagueSummary(career)?.state).toBe("notHeld");
    for (let i = 0; i < 3; i++) career = untilStop(career);
    expect(date(career.clock)).toBe("2028-01-01T09:00");
    expect(messageList(career).filter(({ type }) => type === "leagueNotHeld")).toHaveLength(2);
  });
});

describe("provisional score", () => {
  const { matches, ...rest } = edition(start());
  const play = (seed: string, from = world) =>
    matches.map((match) => provisionalScore(from, seed, rest, match));
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

  it("gives about 2.5 goals a match, and the home club a little under half of them", () => {
    const all = Array.from({ length: 10 }, (_, index) => play(`seed ${index}`)).flat();
    const goals = mean(all.map(({ home, away }) => home + away));
    expect(goals).toBeGreaterThan(2.3);
    expect(goals).toBeLessThan(2.7);
    const wins = mean(all.map(({ home, away }) => Number(home > away)));
    expect(wins).toBeGreaterThan(0.42);
    expect(wins).toBeLessThan(0.5);
  });

  it("depends only on the match, so the order in which they are played does not matter", () => {
    const one = matches.at(-1) as EditionMatch;
    expect(provisionalScore(world, "s", rest, one)).toEqual(play("s").at(-1));
  });

  it("plays with a squad that cannot fill the eleven, only weaker", () => {
    const teams = Object.fromEntries(
      Object.entries(world.teams).map(([id, team]) => [
        id,
        team.clubId === clubId ? { ...team, squad: team.squad.slice(0, 3) } : team,
      ]),
    );
    const difference = (from: World) =>
      play("s", from).reduce((total, { home, away }, index) => {
        if (matches[index]?.homeId === clubId) return total + home - away;
        return matches[index]?.awayId === clubId ? total + away - home : total;
      }, 0);
    expect(difference({ ...world, teams } as World)).toBeLessThan(difference(world) - 30);
  });
});
