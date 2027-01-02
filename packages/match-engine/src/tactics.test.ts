import {
  createTactic,
  type FormationName,
  neutralInstructions,
  type TeamInstructions,
} from "@mister/core";
import { describe, expect, it } from "vitest";
import {
  advanceMatch,
  askSubstitution,
  changeTactics,
  chooseTeam,
  createMatch,
  type Match,
  type MatchEvent,
  type MatchInput,
  placesOf,
  resumeMatch,
} from ".";
import { testInput, testSquad } from "./scenario";

const half = 45 * 60 * 20;

function playAll(match: Match): MatchEvent[] {
  const events: MatchEvent[] = [];
  while (match.state.phase !== "finished") events.push(...advanceMatch(match));
  return events;
}
const withOrders = (name: string, orders: Partial<TeamInstructions>): MatchInput => {
  const input = testInput(name);
  input.home.instructions = { ...neutralInstructions, ...orders };
  return input;
};
const passesOf = (events: readonly MatchEvent[]) =>
  events.filter((event) => event.type === "pass" && event.side === "home");

/** What the home team does in the first half of two matches, looking once per second. */
function observe(orders: Partial<TeamInstructions>) {
  const total = {
    width: 0,
    line: 0,
    passes: 0,
    left: 0,
    lofted: 0,
    waiting: 0,
    near: 0,
    energy: 0,
  };
  let [withBall, without] = [0, 0];
  for (const name of ["first", "second"]) {
    const match = createMatch(withOrders(name, orders));
    const { state } = match;
    const ahead = (x: number) => (state.homeDirection > 0 ? x : 105 - x);
    const events = [...advanceMatch(match, 1)];
    while (state.period === "firstHalf" && state.clock < half) {
      events.push(...advanceMatch(match, 20));
      const { ball, phase, restart, agents } = state;
      if (phase === "stopped" && restart?.side === "home") total.waiting++;
      const owner = agents.find(({ playerId }) => playerId === ball.ownerId);
      if (phase !== "live" || !owner) continue;
      const team = agents.filter((a) => a.side === "home" && a.place.position !== "goalkeeper");
      if (owner.side === "home") {
        const sideways = team.map(({ y }) => y);
        total.width += Math.max(...sideways) - Math.min(...sideways);
        withBall++;
      } else {
        const last = team.map(({ x }) => ahead(x)).sort((a, b) => a - b);
        total.line += last.slice(0, 4).reduce((sum, x) => sum + x / 4, 0);
        const near = Math.min(...team.map(({ x, y }) => Math.hypot(x - owner.x, y - owner.y)));
        total.near += Number(near < 2.5);
        without++;
      }
    }
    for (const { energy, side } of state.agents) if (side === "home") total.energy += energy;
    for (const event of passesOf(events)) {
      if (event.type !== "pass") continue;
      total.passes++;
      total.lofted += Number(event.style === "lofted");
      total.left += Number(state.homeDirection > 0 ? event.y < 34 : event.y > 34);
    }
  }
  return {
    ...total,
    width: total.width / withBall,
    line: total.line / without,
    near: total.near / without,
    left: total.left / total.passes,
    lofted: total.lofted / total.passes,
  };
}

describe("team instructions", () => {
  it("plays the same without them and with neutral ones", () => {
    expect(playAll(createMatch(withOrders("neutral", {})))).toEqual(
      playAll(createMatch(testInput("neutral"))),
    );
  });

  it("stretches the team with more width, in the same match", () => {
    const [narrow, normal, wide] = ([-1, 0, 1] as const).map((width) => observe({ width }).width);
    expect(normal).toBeGreaterThan((narrow as number) + 3);
    expect(wide).toBeGreaterThan((normal as number) + 3);
  });

  it.each([
    ["line", "line", 3],
    ["tempo", "passes", 20],
    ["side", "left", -0.15],
    ["passing", "lofted", 0.05],
    ["pressing", "near", 0.04],
    ["pressing", "energy", -0.2],
    ["time", "waiting", 100],
  ] as const)("changes what %s promises: %s", (instruction, measure, least) => {
    const less = observe({ [instruction]: -1 })[measure];
    const more = observe({ [instruction]: 1 })[measure];
    if (least > 0) expect(more - less).toBeGreaterThan(least);
    else expect(more - less).toBeLessThan(least);
  });

  it("starts from the back or with long balls of the goalkeeper", () => {
    const long = ([-1, 1] as const).map((buildup) => {
      const input = withOrders("keeper", { buildup });
      const keeper = input.home.lineup.find(({ position }) => position === "goalkeeper")?.playerId;
      const kicks = passesOf(playAll(createMatch(input))).filter(
        (event) => event.type === "pass" && event.playerId === keeper,
      );
      const lofted = kicks.filter((event) => event.type === "pass" && event.style === "lofted");
      return lofted.length / kicks.length;
    });
    expect(long[0]).toBeGreaterThan(0.6);
    expect(long[1]).toBeLessThan(0.1);
  });
});

describe("changes during a match", () => {
  const change = (match: Match) =>
    changeTactics(match, {
      side: "home",
      instructions: { ...neutralInstructions, mentality: 2, width: 1 },
      places: match.state.agents
        .filter(({ side }) => side === "home")
        .map(({ playerId }, index) => ({
          playerId,
          place: placesOf("4-3-3")[index] as ReturnType<typeof placesOf>[number],
        })),
    });

  it("leaves what was played as it was, and goes on the same after saving", () => {
    const [changed, untouched] = [createMatch(testInput("live")), createMatch(testInput("live"))];
    expect(advanceMatch(changed, 30_000)).toEqual(advanceMatch(untouched, 30_000));
    change(changed);
    const resumed = resumeMatch(changed.input, JSON.parse(JSON.stringify(changed.state)));
    const events = playAll(changed);
    expect(playAll(resumed)).toEqual(events);
    expect(playAll(untouched)).not.toEqual(events);
  });

  it("never takes the goalkeeper out of goal", () => {
    const match = createMatch(testInput("keeper"));
    advanceMatch(match, 100);
    const [keeper, other] = match.state.agents.filter(({ side }) => side === "home");
    if (!keeper || !other) throw new Error("No players");
    const places = [
      { playerId: keeper.playerId, place: other.place },
      { playerId: other.playerId, place: keeper.place },
    ];
    changeTactics(match, { side: "home", places });
    expect(keeper.place.position).toBe("goalkeeper");
    expect(other.place.position).not.toBe("goalkeeper");
  });

  it("makes each substitution once, when the ball is out of play", () => {
    const input = testInput("substitution");
    input.home.automaticSubstitutions = false;
    const match = createMatch(input);
    advanceMatch(match, 2_000);
    while (match.state.phase !== "live") advanceMatch(match, 1);
    const off = match.state.agents.find(({ side, place }) => side === "home" && place.x > 0.7);
    const onId = match.state.bench.home[3];
    if (!off || !onId) throw new Error("No players");
    const order = { side: "home", offId: off.playerId, onId } as const;
    expect(askSubstitution(match, order)).toBeUndefined();
    expect(askSubstitution(match, order)).toBe("alreadyAsked");
    const made: MatchEvent[] = [];
    while ((match.state.phase as string) !== "finished") {
      const before: string = match.state.phase;
      for (const event of advanceMatch(match, 1)) {
        if (event.type !== "substitution" || event.side !== "home") continue;
        made.push(event);
        // The step that stopped play, and never one that left it going.
        expect([before, match.state.phase]).not.toEqual(["live", "live"]);
      }
    }
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject(order);
  });

  it("makes one asked for in a stoppage before the ball is back", () => {
    const input = testInput("stoppage");
    input.home.automaticSubstitutions = false;
    const match = createMatch(input);
    advanceMatch(match, 2_000);
    while (match.state.phase !== "live") advanceMatch(match, 1);
    while (match.state.phase === "live") advanceMatch(match, 1);
    const off = match.state.agents.find(({ side, place }) => side === "home" && place.x > 0.7);
    const onId = match.state.bench.home[3];
    if (!off || !onId) throw new Error("No players");
    askSubstitution(match, { side: "home", offId: off.playerId, onId });
    const events: MatchEvent[] = [];
    while (match.state.phase === "stopped") events.push(...advanceMatch(match, 1));
    expect(events.map(({ type }) => type)).toEqual(["substitution", "restart", "pass"]);
    expect(match.state.substitutions.windows.home).toBe(1);
  });

  it("gives a manager until the restart to replace an injured player", () => {
    const input = testInput("injury");
    input.home.automaticSubstitutions = false;
    for (const isReplaced of [true, false]) {
      const match = createMatch(input);
      advanceMatch(match, 2_000);
      while (match.state.phase !== "live") advanceMatch(match, 1);
      const hurt = match.state.agents.find(({ side, place }) => side === "home" && place.x > 0.7);
      const onId = match.state.bench.home[3];
      if (!hurt || !onId) throw new Error("No players");
      hurt.injured = true;
      while (match.state.phase === "live") advanceMatch(match, 1);
      const isHere = () => match.state.agents.some(({ playerId }) => playerId === hurt.playerId);
      expect(isHere()).toBe(true);
      if (isReplaced) askSubstitution(match, { side: "home", offId: hurt.playerId, onId });
      while (match.state.phase === "stopped") advanceMatch(match, 1);
      expect(isHere()).toBe(false);
      const team = match.state.agents.filter(({ side }) => side === "home");
      expect(team).toHaveLength(isReplaced ? 11 : 10);
    }
  });
});

describe("set pieces", () => {
  it("gives them to the first taker on the pitch", () => {
    const input = testInput("takers");
    const [, gone, second] = input.home.lineup.map(({ playerId }) => playerId);
    const bench = input.home.bench[0];
    if (!gone || !second || !bench) throw new Error("No players");
    const order = [bench, second, gone];
    input.home.takers = { penalty: order, freeKick: order, leftCorner: order, rightCorner: order };
    input.home.automaticSubstitutions = false;
    const corners = playAll(createMatch(input)).filter(
      (event) => event.type === "restart" && event.kind === "corner" && event.side === "home",
    );
    expect(corners.length).toBeGreaterThan(0);
    for (const corner of corners) expect(corner).toMatchObject({ playerId: second });
  });

  it("sends players to the spots the manager chose", () => {
    const input = testInput("spots");
    const [, near, back] = input.home.lineup;
    const counter = input.away.lineup[1];
    if (!near || !back || !counter) throw new Error("No players");
    near.attacking = "nearPost";
    back.attacking = "back";
    counter.defending = "counter";
    const match = createMatch(input);
    const { state } = match;
    let seen = 0;
    while (state.phase !== "finished") {
      const wasStopped = state.phase === "stopped";
      advanceMatch(match, 1);
      if (state.restart?.kind !== "corner" || state.restart.side !== "home") continue;
      // Players look for their places every five steps.
      if (!wasStopped || state.clock % 5) continue;
      const goal = state.homeDirection > 0 ? 105 : 0;
      const away = (id: string) =>
        Math.abs(goal - (state.agents.find(({ playerId }) => playerId === id)?.targetX ?? goal));
      const isOn = (id: string) => state.agents.some(({ playerId }) => playerId === id);
      if (![near, back, counter].every(({ playerId }) => isOn(playerId))) continue;
      seen++;
      if (state.restart.takerId !== near.playerId) expect(away(near.playerId)).toBeCloseTo(5);
      if (state.restart.takerId !== back.playerId) expect(away(back.playerId)).toBeGreaterThan(50);
      expect(away(counter.playerId)).toBeGreaterThan(40);
    }
    expect(seen).toBeGreaterThan(0);
  });
});

it("fills every formation", () => {
  for (const name of ["4-2-3-1", "3-5-2", "3-4-3", "4-1-4-1"] satisfies FormationName[]) {
    const { lineup } = chooseTeam(testSquad(1), true, placesOf(name));
    expect(lineup).toHaveLength(createTactic("x", name).slots.length);
  }
});
