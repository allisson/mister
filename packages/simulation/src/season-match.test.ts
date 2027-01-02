import {
  type Career,
  careerIdSchema,
  careerSchema,
  type EntityId,
  type LiveChange,
  type Moment,
  messageLimit,
  type SeasonPlayer,
} from "@mister/core";
import { demoCompetition, demoDatabase, generateWorld } from "@mister/generator";
import { advanceMatch } from "@mister/match-engine";
import { describe, expect, it } from "vitest";
import {
  careerView,
  fixLineup,
  gameHandlers,
  goalsUntil,
  LiveMatch,
  matchProblems,
  nextManagerMatch,
  playWhole,
  preMatchView,
  processCommand,
  provisionalTable,
  roundView,
  startCareer,
  tacticInUse,
  watchPending,
} from ".";
import { countMatch, recordWhole, unplayed } from "./match-record";
import { testCommand } from "./scenario";

type PersonId = EntityId<"person">;
const clubId = "BRA-CLUB-0001";

function send(career: Career, type: string, payload: unknown = {}) {
  return processCommand(
    career,
    gameHandlers,
    testCommand(career, career.revision + 1, type, payload),
  );
}
const done = (career: Career, type: string, payload: unknown = {}) => {
  const { career: next, response } = send(career, type, payload);
  if (response.status !== "accepted") throw new Error(JSON.stringify(response));
  return next;
};

/** At the first kickoff of the season. */
let kickoff = startCareer(
  { manager: "Ana", birthDate: "1985-01-01", clubId, seed: "s" },
  {
    id: careerIdSchema.parse("00000000-0000-4000-8000-000000000001"),
    database: { id: "test", version: "1.0.0" },
    packs: [],
    competitions: [demoCompetition],
    world: generateWorld(demoDatabase.seed),
  },
);
while (!careerView(kickoff).match) kickoff = done(kickoff, "AdvanceDay", { holidayUntil: null });
const starters = kickoff.plan.lineup.starters as PersonId[];
const lastMatch = ({ editions }: Career) =>
  editions[0]?.matches.find(({ report }) => report) as NonNullable<
    Career["editions"][number]["matches"][number]
  >;
const without = (ids: readonly PersonId[], from = kickoff): Career => {
  const teams = Object.fromEntries(
    Object.entries(from.world.teams).map(([id, team]) => [
      id,
      { ...team, squad: team.squad.filter((person) => !ids.includes(person)) },
    ]),
  );
  return { ...from, world: { ...from.world, teams } as Career["world"] };
};
const withPlayer = (id: PersonId, change: Partial<SeasonPlayer>, from = kickoff): Career => {
  const player = {
    clubId: clubId as SeasonPlayer["clubId"],
    played: 5,
    goals: 0,
    assists: 0,
    yellows: 0,
    reds: 0,
    cautions: 0,
    ban: 0,
    ...change,
  };
  const editions = from.editions.map((edition) => ({
    ...edition,
    players: { ...edition.players, [id]: player },
  }));
  return { ...from, editions };
};

describe("watching a match or asking for its result", () => {
  /** Plays it as the Worker does: a minute at a time, with the change in the middle. */
  function watch(career: Career, moment?: Moment, edit?: (change: LiveChange) => LiveChange) {
    const found = watchPending(career);
    if (!found) throw new Error("Nothing to watch");
    const live = new LiveMatch(found.input, found.teams.side, tacticInUse(found.plan));
    const playOn = () => {
      while (live.match.state.phase !== "finished") {
        advanceMatch(live.match, 1200);
        live.keep();
      }
    };
    playOn();
    const changes: { moment: Moment; change: LiveChange }[] = [];
    if (moment && edit) {
      const { tactic, starters, substitutions, assistantSubstitutes } = live.at(moment);
      const change = edit({ tactic, starters, substitutions, assistantSubstitutes });
      expect(live.change(moment, change)).toEqual({ ok: true });
      changes.push({ moment, change });
      playOn();
    }
    return { live, changes };
  }

  it("gives the same score, with the same career at the end", () => {
    const { live, changes } = watch(kickoff);
    const instant = done(kickoff, "PlayMatch", { changes: [] });
    const watched = done(done(kickoff, "StartMatch"), "PlayMatch", { changes });
    expect(lastMatch(instant).score).toEqual(live.match.state.score);
    expect(watched.editions).toEqual(instant.editions);
    expect(watched.world).toEqual(instant.world);
    expect(watched.clock).toBe(instant.clock);
  });

  it.each([
    ["in play", { period: "secondHalf", time: 612_345, isBreak: false }],
    ["in the interval", { period: "firstHalf", time: 2_800_000, isBreak: true }],
  ] as const)("plays a change made %s exactly as it was seen", (_, moment) => {
    const [bench] = kickoff.plan.lineup.bench.slice(1);
    const { live, changes } = watch(kickoff, moment, (change) => ({
      ...change,
      tactic: {
        ...change.tactic,
        instructions: { ...change.tactic.instructions, mentality: 2, pressing: 1 },
      },
      substitutions: [{ offId: starters[9] as PersonId, onId: bench as PersonId }],
      assistantSubstitutes: false,
    }));
    const career = done(done(kickoff, "StartMatch"), "PlayMatch", { changes });
    const { score, incidents } = lastMatch(career);
    expect(score).toEqual(live.match.state.score);
    expect(incidents).toContainEqual(
      expect.objectContaining({ type: "substitution", offId: starters[9], onId: bench }),
    );
  });

  it("refuses a change that was never possible, and keeps the match waiting", () => {
    const moment = { period: "firstHalf", time: 0, isBreak: false };
    const change = {
      tactic: tacticInUse(kickoff.plan),
      starters: [...kickoff.plan.lineup.starters].reverse(),
      substitutions: [],
      assistantSubstitutes: true,
    };
    const { career, response } = send(kickoff, "PlayMatch", { changes: [{ moment, change }] });
    expect(response).toMatchObject({ error: { reason: "invalidChange" } });
    expect(career).toBe(kickoff);
  });

  it("goes on with the plan of the kickoff, whatever changes in the tactics screen", () => {
    const open = done(kickoff, "StartMatch");
    expect(careerView(open).match).toBe("open");
    expect(careerSchema.parse(JSON.parse(JSON.stringify(open)))).toEqual(open);
    expect(send(open, "StartMatch").response).toMatchObject({ error: { reason: "matchStarted" } });
    const lineup = { ...open.plan.lineup, starters: open.plan.lineup.starters.map(() => null) };
    const edited = done(open, "SetPlan", { ...open.plan, lineup });
    const [a, b] = [edited, open].map((from) => done(from, "PlayMatch", { changes: [] }));
    expect(a?.editions).toEqual(b?.editions);
    // From another version of the game it starts over, with the lineup of today.
    const outdated = { ...open, match: open.match && { ...open.match, engineVersion: 1 } };
    expect(careerView(outdated).match).toBe("ready");
    expect(preMatchView(outdated, outdated.engineVersion)).toMatchObject({
      isOutdated: true,
      open: null,
    });
  });
});

describe("who can play", () => {
  const banned = withPlayer(starters[5] as PersonId, { ban: 1 });

  it("does not start with someone suspended, and says who", () => {
    expect(matchProblems(banned)).toEqual([{ reason: "suspended", id: starters[5] }]);
    for (const type of ["StartMatch", "PlayMatch"]) {
      const payload = type === "PlayMatch" ? { changes: [] } : {};
      expect(send(banned, type, payload).response).toMatchObject({
        error: { reason: "lineupProblem" },
      });
    }
    expect(preMatchView(banned, 3)?.starters[5]?.isSuspended).toBe(true);
  });

  it("lets the assistant replace only who cannot play", () => {
    const lineup = fixLineup(banned);
    const changed = lineup.starters.filter((id, index) => id !== starters[index]);
    expect(changed).toHaveLength(1);
    expect(lineup.starters).not.toContain(starters[5]);
    expect(lineup.bench).toHaveLength(banned.plan.lineup.bench.length);
    const fixed = done(banned, "SetPlan", { ...banned.plan, lineup });
    expect(matchProblems(fixed)).toEqual([]);
    const after = done(fixed, "PlayMatch", { changes: [] });
    expect(after.editions[0]?.players[starters[5] as PersonId]?.ban).toBe(0);
  });

  it("replaces the goalkeeper with the other one", () => {
    const career = withPlayer(starters[0] as PersonId, { ban: 1 });
    const [keeper] = fixLineup(career).starters;
    expect(career.world.players[keeper as PersonId]?.positions.goalkeeper).toBeDefined();
    expect(keeper).not.toBe(starters[0]);
  });

  it("goes on with a short squad, and loses by the rule with fewer than seven", () => {
    const squad = Object.values(kickoff.world.teams).find((team) => team.clubId === clubId)
      ?.squad as PersonId[];
    const keep = (count: number) => {
      const career = without(squad.slice(count));
      const lineup = fixLineup(career);
      expect(matchProblems(career, lineup)).toEqual([]);
      const plan = { ...career.plan, lineup };
      return lastOwn(done({ ...career, plan }, "PlayMatch", { changes: [] }));
    };
    const lastOwn = ({ editions }: Career) =>
      editions[0]?.matches.find(
        ({ score, homeId, awayId }) => score && [homeId, awayId].includes(clubId as never),
      );
    expect(keep(9)?.report).toBeDefined();
    const side = nextManagerMatch(kickoff)?.side;
    for (const count of [6, 0]) {
      const match = keep(count);
      expect(match?.forfeit).toBe(side);
      expect(match?.score).toEqual(side === "home" ? { home: 0, away: 3 } : { home: 3, away: 0 });
    }
  });
});

describe("a shootout", () => {
  it("decides a level tie, and its kicks count neither as goals nor as shots", () => {
    const watched = watchPending(kickoff);
    if (!watched) throw new Error("No match");
    const { input, teams } = watched;
    const rules = { ...input.rules, shootout: true };
    const plain = playWhole(input, teams.side, []);
    const { home, away } = plain?.match.state.score ?? { home: 0, away: 0 };
    // The first leg makes up for what this match gives.
    const carried = { home: away, away: home };
    const level = playWhole({ ...input, rules, carried }, teams.side, []);
    if (!plain || !level) throw new Error("Not played");
    expect(level.match.state.score).toEqual({ home, away });
    const { record } = recordWhole(level, 3);
    expect(record.shootout?.home).not.toBe(record.shootout?.away);
    expect(record.report?.kicks?.filter(({ scored }) => scored)).toHaveLength(
      (record.shootout?.home ?? 0) + (record.shootout?.away ?? 0),
    );
    expect(record.report?.stats.shots).toEqual(recordWhole(plain, 3).record.report?.stats.shots);
    expect(record.incidents.filter(({ type }) => type === "goal")).toHaveLength(home + away);

    const settled = playWhole({ ...input, rules, carried: { home: 9, away: 0 } }, teams.side, []);
    expect(settled?.match.state.shootout).toBeNull();
  });
});

describe("cards", () => {
  const [a, b] = starters as [PersonId, PersonId];
  const match = { homeId: clubId, awayId: "BRA-CLUB-0002" } as never;
  const card = (playerId: PersonId, card: "yellow" | "secondYellow" | "red") =>
    ({ type: "card", period: "firstHalf", minute: 10, side: "home", playerId, card }) as const;
  const count = (incidents: ReturnType<typeof card>[], before: Record<string, SeasonPlayer>) => {
    const played = unplayed("both", 3);
    played.record.incidents = incidents;
    const players = { ...before };
    return { players, suspended: countMatch(players, match, played, 3) };
  };

  it("suspend for one match at the third yellow, and start again from zero", () => {
    let players = {};
    const bans: (number | undefined)[] = [];
    for (let i = 0; i < 6; i++) {
      const counted = count([card(a, "yellow")], players);
      players = counted.players;
      bans.push(counted.players[a]?.ban);
      expect(counted.suspended.has(a)).toBe(i % 3 === 2);
    }
    expect(bans).toEqual([0, 0, 1, 0, 0, 1]);
    expect(players).toMatchObject({ [a]: { yellows: 6, cautions: 0 } });
  });

  it("make an expulsion of two yellows, without counting them for the series", () => {
    const { players } = count([card(a, "yellow"), card(a, "secondYellow"), card(b, "red")], {});
    expect(players[a]).toMatchObject({ yellows: 0, cautions: 0, reds: 1, ban: 1 });
    expect(players[b]).toMatchObject({ reds: 1, ban: 1 });
    // The next match serves it.
    expect(count([], players).players[a]?.ban).toBe(0);
  });
});

it("follows the other matches of the same time, minute by minute", () => {
  const round = roundView(kickoff);
  if (!round) throw new Error("No round");
  const end = done(kickoff, "PlayMatch", { changes: [] });
  const final = round.matches.map(({ home, away, goals, isOwn }) => {
    const match = end.editions[0]?.matches.find(
      ({ homeId, awayId }) => homeId === home.id && awayId === away.id,
    );
    const until = goalsUntil(goals, "end");
    const at = (side: "home" | "away") => until.filter((goal) => goal.side === side).length;
    // What the manager saw is what stays.
    if (!isOwn) expect({ home: at("home"), away: at("away") }).toEqual(match?.score);
    return match?.score ?? { home: 0, away: 0 };
  });
  expect(round.matches.length + round.others).toBe(10);
  const table = provisionalTable(round, final);
  expect(table.reduce((sum, { played }) => sum + played, 0)).toBe(
    2 * ((round.table?.results.length ?? 0) + final.length),
  );
  const goals = [
    { side: "home", period: "firstHalf", minute: 47, name: "A" },
    { side: "away", period: "secondHalf", minute: 3, name: "B" },
  ] as const;
  const seen = (moment: Moment) => goalsUntil(goals, moment).map(({ name }) => name);
  expect(seen({ period: "firstHalf", time: 44 * 60_000, isBreak: false })).toEqual([]);
  expect(seen({ period: "firstHalf", time: 45 * 60_000, isBreak: true })).toEqual(["A"]);
  expect(seen({ period: "secondHalf", time: 125_000, isBreak: false })).toEqual(["A", "B"]);
});

it("keeps only the newest messages", () => {
  const messages = Array.from({ length: messageLimit + 20 }, (_, index) => ({
    id: 10_000 + index,
    at: kickoff.clock,
    type: "newYear",
    personIds: [],
    read: true,
  }));
  const career = done({ ...kickoff, messages }, "ReadMessages", { ids: [10_200] });
  expect(career.messages).toHaveLength(messageLimit);
  expect(career.messages[0]?.id).toBe(10_020);
});
