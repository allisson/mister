import { describe, expect, it } from "vitest";
import {
  advanceMatch,
  askSubstitution,
  chooseTeam,
  createMatch,
  type Decision,
  type Match,
  type MatchEvent,
  matchEventSchema,
  matchStateSchema,
  resumeMatch,
  type Side,
} from ".";
import { countEvents, testInput, testSquad } from "./scenario";

function playAll(match: Match, steps?: number): MatchEvent[] {
  const events: MatchEvent[] = [];
  while (match.state.phase !== "finished") events.push(...advanceMatch(match, steps));
  return events;
}
const ofType = <T extends MatchEvent["type"]>(events: readonly MatchEvent[], type: T) =>
  events.filter((event): event is Extract<MatchEvent, { type: T }> => event.type === type);
const count = (match: Match, side: Side) =>
  match.state.agents.filter((agent) => agent.side === side).length;
const keepers = (match: Match, side: Side) =>
  match.state.agents.filter((a) => a.side === side && a.place.position === "goalkeeper").length;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("a match", () => {
  const input = testInput("whole");
  const match = createMatch(input);
  const events = playAll(match);

  it("finishes after two halves, with valid events in order", () => {
    expect(ofType(events, "periodEnded").map((event) => event.period)).toEqual([
      "firstHalf",
      "secondHalf",
    ]);
    expect(events.at(-1)).toMatchObject({ type: "finished", reason: "played" });
    events.forEach((event, index) => {
      expect(matchEventSchema.parse(event)).toEqual(event);
      expect(event.sequence).toBe(index + 1);
    });
    expect(matchStateSchema.parse(match.state)).toEqual(match.state);
  });

  it("plays each half for its time and what was added", () => {
    for (const { period } of ofType(events, "periodEnded")) {
      const added = ofType(events, "addedTime").find((event) => event.period === period);
      const ended = events.find((event) => event.type === "periodEnded" && event.period === period);
      const least = (45 + (added?.minutes ?? 0)) * 60_000;
      expect(ended?.time).toBeGreaterThanOrEqual(least);
      // An attack can finish, and a penalty is always taken.
      expect(ended?.time).toBeLessThan(least + 120_000);
    }
  });

  it("repeats itself with the same seed, in any number of calls", () => {
    expect(playAll(createMatch(input), 777)).toEqual(events);
    expect(playAll(createMatch({ ...input, seed: "other" }))).not.toEqual(events);
  });

  it("goes on equally from a saved half-time", () => {
    const first = createMatch(input);
    const before = advanceMatch(first);
    expect(first.state).toMatchObject({ phase: "interval", period: "secondHalf" });
    const resumed = resumeMatch(copy(input), copy(first.state));
    expect([...before, ...playAll(resumed)]).toEqual(events);
    expect(resumed.state).toEqual(match.state);
  });

  it("goes on equally from any saved step", () => {
    let current = createMatch(input);
    const found: MatchEvent[] = [];
    while (current.state.phase !== "finished") {
      found.push(...advanceMatch(current, 1_237));
      current = resumeMatch(copy(input), copy(current.state));
    }
    expect(found).toEqual(events);
  });
});

it("keeps every player and the ball in real places at all times", () => {
  const match = createMatch(testInput("bounds", 3, 4));
  const { length, width } = match.input.pitch;
  while (match.state.phase !== "finished") {
    advanceMatch(match, 40);
    const { ball, agents, phase } = match.state;
    expect(agents.every((a) => a.x > -6 && a.x < length + 6 && a.y > -6 && a.y < width + 6)).toBe(
      true,
    );
    expect(agents.every((a) => Math.sqrt(a.vx * a.vx + a.vy * a.vy) < 10.5)).toBe(true);
    if (phase === "live") {
      expect(ball.x >= 0 && ball.x <= length && ball.y >= 0 && ball.y <= width).toBe(true);
    }
  }
});

it("shows the ball in the net after a goal, and out of the pitch before other restarts", () => {
  const match = createMatch(testInput("net-a", 3, 9));
  const { length, width } = match.input.pitch;
  const seen = new Set<string>();
  // Checked once at the end: an assertion at each step takes seconds.
  let farthest = 0;
  let misplaced = 0;
  let inNet = 0;
  let outOfNet = 0;
  let goalAt = Number.NEGATIVE_INFINITY;
  while (match.state.phase !== "finished") {
    const events = advanceMatch(match, 1);
    const { ball, restart, clock } = match.state;
    if (events.some((event) => event.type === "goal")) goalAt = clock;
    if (!restart) continue;
    const behind = Math.max(-ball.x, ball.x - length);
    const out = Math.max(behind, -ball.y, ball.y - width);
    farthest = Math.max(farthest, out);
    if (out > 0) seen.add(restart.kind);
    if (clock >= restart.ready && (ball.x !== restart.x || ball.y !== restart.y)) misplaced++;
    if (restart.kind === "kickOff" && clock > goalAt && clock <= goalAt + 100) {
      const inside = behind > 0 && behind <= 2 && Math.abs(ball.y - width / 2) <= 3.66;
      if (inside && ball.z <= 2.44) inNet++;
      else outOfNet++;
    }
  }
  expect([...seen].sort()).toEqual(["corner", "goalKick", "kickOff", "throwIn"]);
  expect(farthest).toBeLessThanOrEqual(4);
  expect(misplaced).toBe(0);
  expect(inNet).toBeGreaterThanOrEqual(100);
  expect(outOfNet).toBe(0);
});

describe("a ball on its way to the net", () => {
  /** Stops a match with the ball about to cross the line of the goal the home team attacks. */
  const prepare = (seed: string, ahead: number, keeperAhead: number) => {
    const given = copy(testInput(seed));
    // A goalkeeper who often drops the ball.
    for (const player of given.away.players) player.attributes.aerialAbility = 100;
    const match = createMatch(given);
    advanceMatch(match, 1_000);
    const { state, input } = match;
    while (state.phase !== "live") advanceMatch(match, 1);
    const goal = state.homeDirection > 0 ? input.pitch.length : 0;
    const spot = (meters: number) => goal - state.homeDirection * meters;
    for (const agent of state.agents) Object.assign(agent, { x: input.pitch.length / 2, y: 3 });
    const keeper = state.agents.find(
      (a) => a.side === "away" && a.place.position === "goalkeeper",
    ) as (typeof state.agents)[number];
    const striker = state.agents.find(
      (a) => a.side === "home" && a.place.x > 0.7,
    ) as (typeof state.agents)[number];
    const middle = input.pitch.width / 2;
    Object.assign(keeper, { x: spot(keeperAhead), y: middle, vx: 0, vy: 0, wait: 0 });
    Object.assign(state.ball, {
      x: spot(ahead),
      y: middle,
      z: 1,
      vx: 14 * state.homeDirection,
      vy: 0,
      vz: 1,
      ownerId: null,
      held: false,
      passerId: null,
    });
    return { match, keeper, striker };
  };

  it("gives the goal to who shot when the goalkeeper only touches it", () => {
    const { match, keeper, striker } = prepare("touched", 0.3, 20);
    const { playerId } = striker;
    Object.assign(match.state.ball, {
      kick: null,
      shooterId: playerId,
      lastId: keeper.playerId,
      lastSide: "away",
    });
    const [goal] = ofType(advanceMatch(match, 2), "goal");
    expect(goal).toMatchObject({ side: "home", playerId, ownGoal: false });
  });

  it("never goes through a goalkeeper who is in front of a pass", () => {
    let goals = 0;
    for (let seed = 0; seed < 60; seed++) {
      const { match, striker } = prepare(`through ${seed}`, 6, 5);
      const { playerId, side } = striker;
      Object.assign(match.state.ball, {
        shooterId: null,
        lastId: playerId,
        lastSide: side,
        kick: {
          kind: "pass",
          playerId,
          side,
          targetId: null,
          age: 10,
          offside: [],
          tried: [],
          restart: false,
          guess: null,
        },
      });
      goals += ofType(advanceMatch(match, 12), "goal").length;
    }
    expect(goals).toBe(0);
  });
});

it("explains the decisions on the ball without changing them", () => {
  const input = testInput("why", 1, 2, { halfMinutes: 5 });
  const events = playAll(createMatch(input));
  const match = createMatch(input);
  const decisions: Decision[] = [];
  match.onDecision = (decision) => decisions.push(decision);
  expect(playAll(match)).toEqual(events);
  expect(new Set(decisions.map(({ choice }) => choice))).toContain("pass");
  for (const { choice, pass, shot, here, carry, risk } of decisions) {
    if (choice === "pass") expect(pass?.value).toBeDefined();
    if (choice === "shoot") expect(shot).toBeDefined();
    expect([here, carry, risk].every(Number.isFinite)).toBe(true);
  }
});

describe("the laws", () => {
  const matches = ["a", "b", "c", "d"].map((seed, index) => {
    const match = createMatch(testInput(seed, index + 5, index + 11));
    return { match, events: playAll(match) };
  });
  const all = matches.flatMap(({ events }) => events);

  it("gets the score from the events", () => {
    for (const { match, events } of matches) {
      const goals = ofType(events, "goal");
      for (const side of ["home", "away"] as const) {
        expect(goals.filter((goal) => goal.side === side)).toHaveLength(match.state.score[side]);
      }
    }
    // Without a winner, the check above would not notice the sides swapped.
    expect(matches.some(({ match }) => match.state.score.home !== match.state.score.away)).toBe(
      true,
    );
  });

  it("has a believable number of shots and passes", () => {
    const shots = countEvents(all, "shot") / matches.length;
    expect(shots).toBeGreaterThan(12);
    expect(shots).toBeLessThan(40);
    expect(countEvents(all, "pass") / matches.length).toBeGreaterThan(600);
  });

  it("expects more goals from better chances, whoever shoots", () => {
    const shots = ofType(all, "shot");
    const open = shots.filter(({ style }) => style === "foot");
    const away = (shot: (typeof open)[number]) =>
      Math.min(
        Math.sqrt(shot.x * shot.x + (shot.y - 34) * (shot.y - 34)),
        Math.sqrt((105 - shot.x) * (105 - shot.x) + (shot.y - 34) * (shot.y - 34)),
      );
    const mean = (found: typeof open) => found.reduce((sum, { xg }) => sum + xg, 0) / found.length;
    const near = open.filter((shot) => away(shot) < 12);
    const far = open.filter((shot) => away(shot) > 20);
    expect(near.length * far.length).toBeGreaterThan(0);
    expect(mean(near)).toBeGreaterThan(2 * mean(far));
  });

  it("sees every kind of restart and of stoppage", () => {
    const kinds = new Set(ofType(all, "restart").map((event) => event.kind));
    expect([...kinds].sort()).toEqual(
      expect.arrayContaining(["corner", "freeKick", "goalKick", "kickOff", "throwIn"]),
    );
    for (const type of ["save", "block", "foul", "card", "offside", "substitution"] as const) {
      expect(countEvents(all, type), type).toBeGreaterThan(0);
    }
  });

  it("restarts after each offside with a free kick for the other team", () => {
    for (const { events } of matches) {
      events.forEach((event, index) => {
        if (event.type !== "offside") return;
        const next = events.slice(index).find((e) => ["restart", "periodEnded"].includes(e.type));
        if (next?.type !== "restart") return;
        expect(next.kind).toBe("freeKick");
        expect(next.side).not.toBe(event.side);
      });
    }
  });

  it("kicks off after a goal, by the team that conceded it", () => {
    for (const { events } of matches) {
      events.forEach((event, index) => {
        if (event.type !== "goal") return;
        const next = events.slice(index).find((e) => ["restart", "periodEnded"].includes(e.type));
        if (next?.type !== "restart") return;
        expect(next.kind).toBe("kickOff");
        expect(next.side).not.toBe(event.side);
      });
    }
  });

  it("starts the halves with a kick-off by different teams, who change ends", () => {
    for (const { events } of matches) {
      const [first, second] = (["firstHalf", "secondHalf"] as const).map((period) =>
        ofType(events, "restart").find((event) => event.period === period),
      );
      expect(first?.kind).toBe("kickOff");
      expect(second?.kind).toBe("kickOff");
      expect(first?.side).not.toBe(second?.side);
    }
    const match = createMatch(testInput("ends"));
    advanceMatch(match, 1);
    const before = match.state.homeDirection;
    advanceMatch(match);
    advanceMatch(match, 1);
    expect(match.state.homeDirection).toBe(-before);
  });

  it("respects the limits of substitutions", () => {
    for (const { events, match } of matches) {
      for (const side of ["home", "away"] as const) {
        const made = ofType(events, "substitution").filter((event) => event.side === side);
        expect(made.length).toBeLessThanOrEqual(5);
        const windows = new Set(
          made.filter((e) => e.time > 0).map((event) => `${event.period} ${event.time}`),
        );
        expect(windows.size).toBeLessThanOrEqual(3);
        expect(new Set(made.map((event) => event.onId)).size).toBe(made.length);
        expect(match.state.bench[side]).toHaveLength(12 - made.length);
      }
    }
  });
});

describe("cards and injuries", () => {
  /** Plays until the ball is next out of play. */
  const untilStoppage = (match: Match) => {
    const events: MatchEvent[] = [];
    while (match.state.phase === "stopped") events.push(...advanceMatch(match, 1));
    while (match.state.phase === "live") events.push(...advanceMatch(match, 1));
    return events;
  };
  const started = (automatic: boolean) => {
    const input = testInput("cards");
    input.home.automaticSubstitutions = automatic;
    input.away.automaticSubstitutions = automatic;
    const match = createMatch(input);
    advanceMatch(match, 1_000);
    return match;
  };

  it("sends off a player after two yellow cards, without replacing him", () => {
    const match = started(true);
    const agent = match.state.agents.find((a) => a.side === "home" && a.place.x > 0.4);
    if (!agent) throw new Error("No player");
    match.state.cards.push({ playerId: agent.playerId, red: false });
    expect(ofType(untilStoppage(match), "card")[0]).toMatchObject({ card: "yellow" });
    expect(count(match, "home")).toBe(11);
    match.state.cards.push({ playerId: agent.playerId, red: false });
    expect(ofType(untilStoppage(match), "card")[0]).toMatchObject({ card: "secondYellow" });
    expect(count(match, "home")).toBe(10);
    expect(match.state.agents).not.toContain(agent);
  });

  it("replaces a goalkeeper who is sent off, taking off an outfield player", () => {
    const match = started(true);
    const [keeper] = match.state.agents.filter((a) => a.place.position === "goalkeeper");
    if (!keeper) throw new Error("No goalkeeper");
    match.state.cards.push({ playerId: keeper.playerId, red: true });
    untilStoppage(match);
    expect(count(match, keeper.side)).toBe(10);
    expect(keepers(match, keeper.side)).toBe(1);
    expect(match.state.substitutions.used[keeper.side]).toBe(1);
  });

  it("puts an outfield player in goal when nobody can replace the goalkeeper", () => {
    const match = started(false);
    const [keeper] = match.state.agents.filter((a) => a.place.position === "goalkeeper");
    if (!keeper) throw new Error("No goalkeeper");
    keeper.injured = true;
    untilStoppage(match);
    // Without automatic substitutions, the manager has until the restart.
    while (match.state.phase === "stopped") advanceMatch(match, 1);
    expect(count(match, keeper.side)).toBe(10);
    expect(keepers(match, keeper.side)).toBe(1);
  });

  it("replaces an injured player, or plays on with one less", () => {
    for (const automatic of [true, false]) {
      const match = started(automatic);
      const agent = match.state.agents.find((a) => a.side === "away" && a.place.x > 0.4);
      if (!agent) throw new Error("No player");
      agent.injured = true;
      untilStoppage(match);
      while (match.state.phase === "stopped") advanceMatch(match, 1);
      expect(match.state.agents).not.toContain(agent);
      expect(count(match, "away")).toBe(automatic ? 11 : 10);
    }
  });

  it("is abandoned when a team has fewer than seven players", () => {
    const match = started(false);
    for (const agent of match.state.agents.filter((a) => a.side === "home").slice(5)) {
      match.state.cards.push({ playerId: agent.playerId, red: true });
    }
    expect(untilStoppage(match).at(-1)).toMatchObject({ type: "finished", reason: "abandoned" });
    expect(advanceMatch(match)).toEqual([]);
  });
});

describe("a substitution the manager asks for", () => {
  const start = () => {
    const input = testInput("manager");
    input.home.automaticSubstitutions = false;
    const match = createMatch(input);
    advanceMatch(match, 1_000);
    return match;
  };
  const change = (match: Match, index = 0) => ({
    side: "home" as const,
    offId: match.input.home.lineup[10 - index]?.playerId as never,
    onId: match.input.home.bench[1 + index] as never,
  });

  it("waits for a stoppage, happens once and keeps the place in the formation", () => {
    const match = start();
    while (match.state.phase !== "live") advanceMatch(match, 1);
    const asked = change(match);
    const before = match.state.agents.find((a) => a.playerId === asked.offId);
    expect(askSubstitution(match, asked)).toBeUndefined();
    expect(askSubstitution(match, asked)).toBe("alreadyAsked");
    const events: MatchEvent[] = [];
    while (match.state.phase === "live") {
      expect(match.state.agents).toContain(before);
      events.push(...advanceMatch(match, 1));
    }
    events.push(...playAll(match));
    expect(ofType(events, "substitution").filter((e) => e.side === "home")).toEqual([
      expect.objectContaining(asked),
    ]);
    expect(askSubstitution(match, asked)).toBe("finished");
  });

  it("is refused for who is not there and after the last window", () => {
    const match = start();
    const asked = change(match);
    expect(askSubstitution(match, { ...asked, offId: asked.onId })).toBe("notOnPitch");
    expect(askSubstitution(match, { ...asked, onId: asked.offId })).toBe("notOnBench");
    match.state.substitutions.windows.home = 3;
    expect(askSubstitution(match, asked)).toBe("noWindowLeft");
    match.state.substitutions.used.home = 5;
    expect(askSubstitution(match, asked)).toBe("noneLeft");
  });

  it("does not use a window at half-time", () => {
    const match = start();
    advanceMatch(match);
    expect(askSubstitution(match, change(match))).toBeUndefined();
    const windows = match.state.substitutions.windows.home;
    const [first] = advanceMatch(match, 1);
    expect(first?.type).toBe("substitution");
    expect(match.state.substitutions.windows.home).toBe(windows);
  });
});

describe("extra time and shootouts", () => {
  const drawn = (rules: Parameters<typeof testInput>[3]) => {
    const match = createMatch(
      testInput("drawn", 1, 2, { halfMinutes: 1, extraHalfMinutes: 1, ...rules }),
    );
    return match;
  };

  it("plays extra time and then kicks until one team is ahead", () => {
    let longest = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const match = createMatch({
        ...testInput(`kicks ${seed}`, 1, 2, {
          extraTime: true,
          shootout: true,
          halfMinutes: 1,
          extraHalfMinutes: 1,
        }),
      });
      const events: MatchEvent[] = [];
      while (match.state.phase !== "finished") {
        events.push(...advanceMatch(match));
        // Any goal of these short periods is taken back, to get to the kicks.
        if (match.state.phase === "interval" && match.state.period !== "shootout") {
          match.state.score = { home: 0, away: 0 };
        }
      }
      const kicks = ofType(events, "shootoutKick");
      if (kicks.length === 0) continue;
      longest = Math.max(longest, kicks.length);
      const goals = { home: 0, away: 0 };
      const taken = { home: 0, away: 0 };
      kicks.forEach((kick, index) => {
        taken[kick.side]++;
        if (kick.scored) goals[kick.side]++;
        if (index > 0) expect(kick.side).not.toBe(kicks[index - 1]?.side);
      });
      expect(goals.home).not.toBe(goals.away);
      expect(match.state.shootout?.goals).toEqual(goals);
      expect(Math.abs(taken.home - taken.away)).toBeLessThanOrEqual(1);
      // In sudden death, the second team always gets to answer.
      if (kicks.length > 10) expect(taken.home).toBe(taken.away);
      expect(
        countEvents(
          events.filter((e) => e.period === "shootout"),
          "goal",
        ),
      ).toBe(0);
    }
    // Some have to go beyond the first five kicks of each team.
    expect(longest).toBeGreaterThan(10);
  });

  it("ends drawn when the rules want nothing else", () => {
    const match = drawn({});
    const periods = ofType(playAll(match), "periodEnded").map((event) => event.period);
    expect(periods).toEqual(["firstHalf", "secondHalf"]);
  });
});

describe("the default team", () => {
  it("has eleven players in known positions and a goalkeeper on the bench", () => {
    for (let club = 1; club <= 20; club++) {
      const squad = testSquad(club);
      const { lineup, bench } = chooseTeam(squad);
      expect(lineup).toHaveLength(11);
      expect(bench).toHaveLength(12);
      for (const { playerId, position } of lineup) {
        const player = squad.find((found) => found.personId === playerId);
        expect(player?.positions[position], `${club} ${position}`).toBeDefined();
      }
      const reserves = squad.filter((player) => bench.includes(player.personId));
      expect(reserves.filter((player) => player.positions.goalkeeper)).toHaveLength(1);
    }
  });
});
