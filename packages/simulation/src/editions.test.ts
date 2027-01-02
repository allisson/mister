import {
  type Career,
  careerIdSchema,
  careerSchema,
  type Edition,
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
  fixLineup,
  gameHandlers,
  historyView,
  leagueSummary,
  matchdayView,
  matchProblems,
  messageList,
  processCommand,
  reportView,
  scorersView,
  stageView,
  startCareer,
  withEditions,
} from ".";
import { isMarketStop, testCommand } from "./scenario";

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

/** Sends one command. IDs come from the revision, so runs can be compared. */
function send(career: Career, type: string, payload: unknown, twice = false) {
  const command = testCommand(career, career.revision + 1, type, payload);
  const { career: next, response } = processCommand(career, gameHandlers, command);
  if (response.status !== "accepted") throw new Error(JSON.stringify(response));
  return { career: twice ? processCommand(next, gameHandlers, command).career : next, response };
}

/** Presses Continue until it stops for something else than the market. */
function untilStop(career: Career, holidayUntil: string | null = null, twice = false): Career {
  for (;;) {
    const { career: next, response } = send(career, "AdvanceDay", { holidayUntil }, twice);
    career = next;
    if (!advancedDay(response)?.stopped) continue;
    if (holidayUntil || !isMarketStop(career)) return career;
  }
}

/** Plays the match that waits, with the lineup put in order by the assistant when it has to be. */
function play(career: Career, twice = false): Career {
  if (matchProblems(career).length > 0) {
    career = send(career, "SetPlan", { ...career.plan, lineup: fixLineup(career) }, twice).career;
  }
  return send(career, "PlayMatch", { changes: [] }, twice).career;
}
const reload = (career: Career) => careerSchema.parse(JSON.parse(JSON.stringify(career)));
const edition = (career: Career, index = 0) => career.editions[index] as Edition;
/** Who the manager named for the last match. */
function sheetOf(career: Career) {
  const last = edition(career).matches.findLast(({ report }) => report);
  const sheet = last?.report?.[last.homeId === clubId ? "home" : "away"];
  if (!sheet) throw new Error("No report");
  return sheet;
}
const scores = (edition: Edition) => edition.matches.flatMap(({ score }) => (score ? [score] : []));

describe("a season of the demo league", () => {
  const first = start();
  /** At the kickoff of every match, and right after it. */
  const kickoffs: Career[] = [];
  const stops: Career[] = [];
  for (let career = first; !edition(career).final; ) {
    career = untilStop(career);
    kickoffs.push(career);
    career = play(career);
    stops.push(career);
  }
  const end = stops.at(-1) as Career;

  it("stops at the kickoff of the 38 matches of the club, and waits there", () => {
    expect(date(careerView(first).nextStop ?? 0)).toMatch(/^2027-03-1[34]T/);
    expect(stops).toHaveLength(38);
    for (const [index, career] of kickoffs.entries()) {
      const next = leagueSummary(career)?.next;
      expect(next).toMatchObject({ matchday: index + 1, score: null });
      expect(career.clock).toBe(next?.kickoff);
      expect(careerView(career).match).toBe("ready");
    }
    const waiting = kickoffs[0] as Career;
    for (const holidayUntil of [null, "2027-04-01"]) {
      const command = testCommand(waiting, 999_999, "AdvanceDay", { holidayUntil });
      expect(processCommand(waiting, gameHandlers, command).response).toMatchObject({
        error: { reason: "matchPending" },
      });
    }
  });

  it("ends each one two hours later, with its score, its report and the others", () => {
    for (const [index, career] of stops.entries()) {
      const league = leagueSummary(career);
      expect(league?.last).toMatchObject({ matchday: index + 1, hasReport: true });
      expect(career.clock).toBe((league?.last?.kickoff ?? 0) + 2 * 3_600_000);
      expect(league?.standing?.played).toBe(index + 1);
      expect(career.match).toBeNull();
    }
    // The clubs that play later in the same matchday have one match less.
    expect(scores(edition(stops[0] as Career)).length).toBeLessThanOrEqual(10);
  });

  it("gives every club 38 matches, and as many goals for as against", () => {
    const rows = stageView(end, "DEMO-LIGA", 2027, "liga")?.tables[0]?.rows ?? [];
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

  it("knows who scored every goal, and adds it up for each player", () => {
    const { matches, players } = edition(end);
    let [scored, own] = [0, 0];
    for (const { score, incidents = [], forfeit } of matches) {
      const goals = incidents.filter((incident) => incident.type === "goal");
      if (!forfeit) expect(goals).toHaveLength((score?.home ?? 0) + (score?.away ?? 0));
      scored += goals.length;
      own += goals.filter(({ ownGoal }) => ownGoal).length;
    }
    const all = Object.values(players);
    const total = (key: "goals" | "reds" | "ban" | "yellows") =>
      all.reduce((sum, player) => sum + player[key], 0);
    expect(total("goals")).toBe(scored - own);
    const scorers = scorersView(end, "DEMO-LIGA", 2027, "goals");
    expect(scorers[0]?.goals).toBe(Math.max(...all.map(({ goals }) => goals)));
    expect(scorers.every(({ played }) => played <= 38)).toBe(true);
    // Averages of a real league: about 2.5 goals and a little over four yellow cards a match.
    expect(scored / 380).toBeGreaterThan(2.1);
    expect(scored / 380).toBeLessThan(3);
    expect(total("yellows") / 380).toBeGreaterThan(3);
    expect(total("yellows") / 380).toBeLessThan(6);
  });

  it("keeps the suspended ones out of the lineup, until they miss a match", () => {
    let missed = 0;
    for (const [index, career] of kickoffs.entries()) {
      const { players, matches } = edition(career);
      const { lineup, bench } = sheetOf(stops[index] as Career);
      for (const [id, { ban, clubId: owner }] of Object.entries(players)) {
        if (ban === 0 || owner !== clubId) continue;
        missed++;
        expect([...lineup, ...bench]).not.toContain(id);
        expect(edition(stops[index] as Career).players[id as never]).toMatchObject({
          ban: ban - 1,
        });
      }
      expect(matches.filter(({ score }) => score).length).toBeLessThan(380);
    }
    expect(missed).toBeGreaterThan(5);
  });

  it("tires who plays, and a week is enough for most of them", () => {
    const fitness = (career: Career) => {
      const { lineup } = sheetOf(stops[20] as Career);
      return lineup.map((id) => career.world.players[id]?.fitness ?? 0);
    };
    const after = fitness(stops[20] as Career);
    expect(after.filter((value) => value < 9000).length).toBeGreaterThan(8);
    const whole = kickoffs.map((career) => {
      const squad = career.world.teams[career.teamId as never]?.squad ?? [];
      const players = squad.map((id) => career.world.players[id]?.fitness ?? 0);
      return players.filter((value) => value === 10_000).length / players.length;
    });
    expect(whole.reduce((a, b) => a + b, 0) / whole.length).toBeGreaterThan(0.7);
  });

  it("freezes the champion and the standings, and says it in one message", () => {
    const { final } = edition(end);
    expect(date(end.clock)).toBe("2027-11-28T18:00");
    const [table] = stageView(end, "DEMO-LIGA", 2027, "liga")?.tables ?? [];
    expect(final?.championId).toBe(table?.rows[0]?.clubId);
    expect(messageList(end).filter(({ type }) => type === "leagueEnded")).toMatchObject([
      {
        result: {
          name: "Liga Nacional",
          season: 2027,
          champion: { id: final?.championId },
          championPoints: table?.rows[0]?.points,
          clubs: 20,
          nextFrom: "03-08",
          standing: leagueSummary(end)?.standing,
        },
      },
    ]);
    expect(historyView(end)).toMatchObject([
      { season: 2027, champion: { id: final?.championId }, own: { clubId, played: 38 }, clubs: 20 },
    ]);
    expect(competitionView(reload(end), "DEMO-LIGA")?.edition?.champion?.id).toBe(
      final?.championId,
    );
    // Only the yearly dates are left.
    expect(end.queue.map(({ type }) => type).sort()).toEqual([
      "contractsEnding",
      "contractsHalfway",
      "contractsRenewed",
      "market",
      "newYear",
    ]);
  });

  it("is the same when it is interrupted, and every command is sent twice", () => {
    let career = play(reload(kickoffs[34] as Career), true);
    while (!edition(career).final) career = play(reload(untilStop(career, null, true)), true);
    expect(JSON.stringify(career)).toBe(JSON.stringify(end));
  });

  it("plays during a holiday without stopping, with the assistant in charge", () => {
    const career = untilStop(kickoffs[0] && stops[0] ? stops[0] : first, "2027-04-01");
    expect(date(career.clock)).toBe("2027-04-01T09:00");
    expect(leagueSummary(career)?.standing?.played).toBeGreaterThanOrEqual(3);
    expect(leagueSummary(career)?.last?.hasReport).toBe(true);
    expect(careerView(career).match).toBeNull();
    // And the calendar stops again for the next one.
    expect(careerView(untilStop(career)).match).toBe("ready");
  });

  it("writes the report of a match, with the table before and after it", () => {
    const report = reportView(stops[20] as Career, "DEMO-LIGA", 2027, 21);
    expect(report).toMatchObject({ match: { matchday: 21 }, isForfeit: false });
    expect(report?.home.lineup).toHaveLength(11);
    expect(report?.matchday).toHaveLength(10);
    expect(report?.table.reduce((sum, { moved }) => sum + moved, 0)).toBe(0);
    expect(report?.next).toMatchObject({ matchday: 22 });
    expect(report?.fitness.length).toBeGreaterThanOrEqual(11);
    expect(report?.stats?.shots.home).toBeGreaterThan(0);
    // It says the same after the season.
    expect(reportView(end, "DEMO-LIGA", 2027, 21)).toMatchObject({
      table: report?.table,
      incidents: report?.incidents,
      stats: report?.stats,
    });
  });

  it("shows the matches of the club in the calendar, in order", () => {
    const items = calendarView(stops[0] as Career);
    const matches = items.filter(({ type }) => type === "match");
    expect(matches).toHaveLength(38);
    expect(matches.filter(({ match }) => match?.score)).toHaveLength(1);
    expect(items.map(({ at }) => at)).toEqual(items.map(({ at }) => at).sort((a, b) => a - b));
    expect(new Set(items.map(({ type }) => type))).toEqual(
      new Set([
        "careerStart",
        "match",
        "contractsEnding",
        "contractsRenewed",
        "newYear",
        "windowOpens",
        "windowCloses",
      ]),
    );
  });
});

describe("after a season", () => {
  it("draws another calendar for the same clubs the next year, and keeps the old edition", () => {
    // Without a team nobody has to play, and every match is quick.
    const queue = start().queue.filter(({ type }) => type !== "kickoff");
    let career = untilStop({ ...start(), teamId: null, queue });
    const ended = career;
    expect(date(career.clock)).toBe("2027-11-28T18:00");
    for (let i = 0; i < 3; i++) career = untilStop(career);
    expect(date(career.clock)).toBe("2028-01-01T09:00");
    expect(career.editions).toHaveLength(2);
    expect(edition(career)).toBe(edition(ended));
    const pairs = ({ matches }: Edition) => matches.map(({ homeId, awayId }) => homeId + awayId);
    expect(pairs(edition(career, 1))).not.toEqual(pairs(edition(career)));
    expect(pairs(edition(career, 1)).sort()).toEqual(pairs(edition(career)).sort());
    expect(edition(career, 1).players).toEqual({});
    expect(competitionView(career, "DEMO-LIGA")?.seasons).toEqual([2028, 2027]);
    expect(competitionView(career, "DEMO-LIGA", 2027)?.edition?.champion).not.toBeNull();

    // The end of the second edition leaves the first as it was, with its one message.
    career = untilStop(career, "2028-12-20");
    expect(edition(career)).toBe(edition(ended));
    const messages = messageList(career).filter(({ type }) => type === "leagueEnded");
    expect(messages.map(({ result }) => result?.season)).toEqual([2028, 2027]);
    expect(historyView(career).map(({ season }) => season)).toEqual([2028, 2027]);
  });
});

describe("when a career gets its league", () => {
  const without = (clock: string): Career => {
    const career = start();
    const queue = career.queue.filter(
      ({ type }) => !["matches", "kickoff", "contractsHalfway", "market"].includes(type),
    );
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
