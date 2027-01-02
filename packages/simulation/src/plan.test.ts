import {
  type Career,
  careerIdSchema,
  createTactic,
  type EntityId,
  type LiveChange,
  type Moment,
  type Plan,
} from "@mister/core";
import { demoCompetition, demoDatabase, generateWorld } from "@mister/generator";
import { chooseTeam, type MatchEvent, type Side } from "@mister/match-engine";
import { describe, expect, it } from "vitest";
import {
  exhibition,
  gameHandlers,
  LiveMatch,
  lineupProblems,
  planView,
  processCommand,
  squadOf,
  startCareer,
  suggestLineup,
  tacticInUse,
  teamFrom,
} from ".";
import { createTestCareer, testCommand } from "./scenario";

const world = generateWorld(demoDatabase.seed);
const career = startCareer(
  { manager: "Ana", birthDate: "1985-01-01", clubId: "BRA-CLUB-0001", seed: "s" },
  {
    id: careerIdSchema.parse("00000000-0000-4000-8000-000000000001"),
    database: { id: "test", version: "1.0.0" },
    packs: [],
    competitions: [demoCompetition],
    world,
  },
);
const squad = squadOf(career);
const setPlan = (from: Career, plan: unknown) =>
  processCommand(from, gameHandlers, testCommand(from, from.revision + 1, "SetPlan", plan));
const stranger = Object.values(world.players).find(
  (player) => !squad.some(({ personId }) => personId === player.personId),
)?.personId as EntityId<"person">;

describe("the plan of a new career", () => {
  it("plays the team that was being picked for it, in the usual way", () => {
    const { lineup, bench } = chooseTeam(squad);
    const team = teamFrom(career.plan, squad);
    const bare = ({ playerId, position, x, y }: (typeof lineup)[number]) => ({
      playerId,
      position,
      x,
      y,
    });
    expect(team.lineup.map(bare)).toEqual(lineup.map(bare));
    expect(team.bench).toEqual(bench);
    expect(planView(career).problems).toEqual([]);
  });

  it("picks a captain and takers among the starters", () => {
    const { starters, captainId, takers } = suggestLineup(squad, createTactic("x", "3-4-3"));
    expect(starters).toContain(captainId);
    for (const order of Object.values(takers)) {
      expect(order).toHaveLength(3);
      for (const id of order) expect(starters.slice(1)).toContain(id);
    }
  });

  it("leaves places empty when the squad is too small", () => {
    const { starters, bench } = suggestLineup(squad.slice(0, 5), createTactic("x"));
    expect(starters.filter((id) => id !== null)).toHaveLength(5);
    expect(bench).toEqual([]);
  });
});

describe("why a lineup cannot play", () => {
  const ids = new Set<string>(squad.map(({ personId }) => personId));
  const { lineup } = career.plan;
  const spare = squad.map(({ personId }) => personId).filter((id) => !lineup.starters.includes(id));

  it("says each reason", () => {
    expect(lineupProblems(lineup, ids)).toEqual([]);
    const [, , ...rest] = lineup.starters;
    expect(lineupProblems({ ...lineup, starters: [null, null, ...rest] }, ids)).toEqual([
      { reason: "noKeeper" },
      { reason: "missing", count: 9 },
    ]);
    expect(lineupProblems({ ...lineup, bench: spare.slice(0, 13) }, ids)).toEqual([
      { reason: "benchFull", count: 13, limit: 12 },
    ]);
    expect(lineupProblems({ ...lineup, bench: [stranger] }, ids)).toEqual([
      { reason: "notInSquad", id: stranger },
    ]);
  });
});

describe("SetPlan", () => {
  const plan: Plan = {
    ...career.plan,
    tactics: [...career.plan.tactics, createTactic("Ataque", "4-3-3")],
    current: 1,
  };

  it("keeps the plan and nothing else", () => {
    const { career: after, response } = setPlan(career, plan);
    expect(response.status).toBe("accepted");
    expect(after.plan).toEqual(plan);
    expect({ ...after, plan: 0, revision: 0, receipts: [] }).toEqual({
      ...career,
      plan: 0,
      revision: 0,
      receipts: [],
    });
  });

  it("keeps an incomplete lineup, which only has to be ready to play", () => {
    const starters = [null, ...plan.lineup.starters.slice(1)];
    const { career: after } = setPlan(career, { ...plan, lineup: { ...plan.lineup, starters } });
    expect(planView(after).problems).toEqual([{ reason: "noKeeper" }]);
  });

  it("refuses players of others, repeated ones and managers without a team", () => {
    const lineup = { ...plan.lineup, bench: [stranger] };
    const reason = (from: Career, plan: unknown) => {
      const { career: after, response } = setPlan(from, plan);
      expect(after).toBe(from);
      return response.status === "rejected" && response.error.reason;
    };
    expect(reason(career, { ...plan, lineup })).toBe("notInSquad");
    const [first] = plan.lineup.starters;
    expect(reason(career, { ...plan, lineup: { ...plan.lineup, bench: [first] } })).toBe(
      "invalidPayload",
    );
    const free = createTestCareer();
    expect(reason(free, free.plan)).toBe("noTeam");
  });
});

it("never shows attributes or the ability of a player", () => {
  const [player] = planView(career).squad;
  expect(Object.keys(player ?? {}).sort()).toEqual([
    "fitness",
    "id",
    "isSuspended",
    "isUnregistered",
    "leadership",
    "name",
    "positions",
    "proficiency",
  ]);
});

describe("a match that is changed while it is watched", () => {
  const choice = { opponentId: "BRA-CLUB-0002", venue: "away" as Side, seed: "live" };
  const start = () => {
    const { input, teams } = exhibition(career, choice);
    return new LiveMatch(input, teams.side, tacticInUse(career.plan));
  };
  async function playAll(live: LiveMatch) {
    const { advanceMatch } = await import("@mister/match-engine");
    const events: MatchEvent[] = [];
    while (live.match.state.phase !== "finished") {
      events.push(...advanceMatch(live.match, 1_200));
      live.keep();
    }
    return events;
  }
  const moment: Moment = { period: "secondHalf", time: 754_321, isBreak: false };
  const changeOf = ({
    tactic,
    starters,
    substitutions,
    assistantSubstitutes,
  }: LiveChange): LiveChange => ({ tactic, starters, substitutions, assistantSubstitutes });
  const isPast = ({ period, time }: MatchEvent) =>
    period === "firstHalf" || (period === "secondHalf" && time <= moment.time);

  it("goes on exactly as before when nothing changes", async () => {
    const live = start();
    const events = await playAll(live);
    expect(live.change(moment, changeOf(live.at(moment)))).toEqual({ ok: true });
    expect(await playAll(live)).toEqual(events.filter((event) => !isPast(event)));
  });

  it("keeps what was seen and plays the rest again, in the same way every time", async () => {
    const run = async () => {
      const live = start();
      const events = await playAll(live);
      const team = live.at(moment);
      const offId = team.starters[10];
      const onId = team.bench[2];
      if (!offId || !onId) throw new Error("No players");
      const tactic = createTactic("Ataque", "4-3-3");
      tactic.instructions.mentality = 2;
      const change = { ...changeOf(team), tactic, substitutions: [{ offId, onId }] };
      expect(live.change(moment, change)).toEqual({ ok: true });
      const waiting = live.at(moment);
      expect(waiting.substitutions).toEqual([{ offId, onId }]);
      expect(waiting.tactic.name).toBe("Ataque");
      const rest = await playAll(live);
      return { past: events.filter(isPast), events, rest, offId, onId, live };
    };
    const { past, events, rest, offId, onId, live } = await run();
    expect((await run()).rest).toEqual(rest);
    expect([...past, ...rest]).not.toEqual(events);
    expect(rest[0]?.sequence).toBe((past.at(-1)?.sequence ?? 0) + 1);
    const made = rest.filter((event) => event.type === "substitution" && event.onId === onId);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ side: "away", offId });
    const last = live.at({ period: "secondHalf", time: 2_699_000, isBreak: false });
    expect(last.gone).toContain(offId);
    expect(last.starters).toContain(onId);
  });

  it("cancels what is left out, and changes nothing when it is refused", async () => {
    const live = start();
    await playAll(live);
    const team = live.at(moment);
    const [offId, onId] = [team.starters[10], team.bench[2]];
    if (!offId || !onId) throw new Error("No players");
    const before = live.match;
    const wrong = { ...changeOf(team), substitutions: [{ offId: onId, onId: offId }] };
    expect(live.change(moment, wrong)).toEqual({ ok: false, reason: "notOnPitch" });
    const [first, second, ...others] = team.starters;
    const keeper = { ...changeOf(team), starters: [second ?? null, first ?? null, ...others] };
    expect(live.change(moment, keeper)).toEqual({ ok: false, reason: "invalid" });
    expect(live.match).toBe(before);
    live.change(moment, { ...changeOf(team), substitutions: [{ offId, onId }] });
    live.change(moment, changeOf(team));
    expect(live.at(moment).substitutions).toEqual([]);
  });

  it("substitutes in the interval without using a window", async () => {
    const live = start();
    const events = await playAll(live);
    const end = events.find((event) => event.type === "periodEnded")?.time ?? 0;
    const interval: Moment = { period: "firstHalf", time: end, isBreak: true };
    const team = live.at(interval);
    const [offId, onId] = [team.starters[10], team.bench[2]];
    if (!offId || !onId) throw new Error("No players");
    live.change(interval, { ...changeOf(team), substitutions: [{ offId, onId }] });
    const [first, second] = await playAll(live);
    expect(first).toMatchObject({ type: "substitution", offId, onId });
    expect(second?.type).toBe("periodStarted");
    const after = live.at({ period: "secondHalf", time: 1_000, isBreak: false });
    expect(after.left).toBe(team.left - 1);
    expect(after.windowsLeft).toBe(team.windowsLeft);
  });
});
