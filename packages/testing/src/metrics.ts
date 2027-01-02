import {
  advanceMatch,
  createMatch,
  type MatchEvent,
  type MatchInput,
  playReduced,
  playStatistical,
  type Score,
  type Side,
  teamStrength,
} from "@mister/match-engine";

/** Numbers of one match. Every key exists in every match, so that they can be averaged. */
export type Metrics = Record<string, number>;

export interface PlayedMatch {
  metrics: Metrics;
  events: MatchEvent[];
}

const other = (side: Side): Side => (side === "home" ? "away" : "home");

/** Whether the pass of `events[index]` was the next thing played by a team-mate. */
function arrived(events: readonly MatchEvent[], index: number): boolean {
  const pass = events[index];
  if (pass?.type !== "pass") return false;
  for (const next of events.slice(index + 1, index + 6)) {
    if (next.type === "control") return next.side === pass.side && next.from === "pass";
    if (next.type === "pass" || next.type === "shot" || next.type === "clearance") {
      return next.side === pass.side;
    }
    if (["restart", "offside", "periodEnded", "goal"].includes(next.type)) return false;
  }
  return false;
}

/** Counts that come from the events alone. */
export function countMetrics(events: readonly MatchEvent[], subject: Side): Metrics {
  const count = (test: (event: MatchEvent) => boolean) => events.filter(test).length;
  const type = (name: MatchEvent["type"]) => count((event) => event.type === name);
  const restarts = (kind: string) => count((e) => e.type === "restart" && e.kind === kind);
  const goals = (side: Side) => count((event) => event.type === "goal" && event.side === side);
  const shots = (side: Side) => count((event) => event.type === "shot" && event.side === side);
  const xg = (side: Side) =>
    events.reduce((sum, e) => sum + (e.type === "shot" && e.side === side ? e.xg : 0), 0);
  const rival = other(subject);
  const passes = type("pass");
  return {
    ...resultMetrics({ home: goals("home"), away: goals("away") }, subject),
    shots: type("shot"),
    shotsFor: shots(subject),
    onTarget: type("save") + count((event) => event.type === "goal" && !event.ownGoal),
    xg: xg("home") + xg("away"),
    xgFor: xg(subject),
    xgAgainst: xg(rival),
    blocks: type("block"),
    corners: restarts("corner"),
    throwIns: restarts("throwIn"),
    goalKicks: restarts("goalKick"),
    penalties: restarts("penalty"),
    fouls: type("foul"),
    yellows: count((event) => event.type === "card" && event.card === "yellow"),
    reds: count((event) => event.type === "card" && event.card !== "yellow"),
    offsides: type("offside"),
    injuries: type("injury"),
    tackles: type("tackle"),
    interceptions: count((event) => event.type === "control" && event.from === "interception"),
    passes,
    passesCompleted:
      events.filter((_, index) => arrived(events, index)).length / Math.max(1, passes),
    crosses: count((event) => event.type === "pass" && event.style === "cross"),
    substitutions: type("substitution"),
  };
}

function resultMetrics(score: Score, subject: Side): Metrics {
  const own = score[subject];
  const against = score[other(subject)];
  return {
    goals: own + against,
    wins: Number(own > against),
    draws: Number(own === against),
    losses: Number(own < against),
    goalsFor: own,
    goalsAgainst: against,
  };
}

const samples = 40;

/** Plays a match with the full engine, looking at the pitch every two seconds. */
export function playFull(input: MatchInput, subject: Side): PlayedMatch {
  const match = createMatch(input);
  const events: MatchEvent[] = [];
  const seen = { live: 0, all: 0, mine: 0, width: 0, line: 0, pressure: 0, without: 0 };
  while (match.state.phase !== "finished") {
    events.push(...advanceMatch(match, samples));
    const { agents, ball, phase, homeDirection } = match.state;
    seen.all++;
    if (phase !== "live") continue;
    seen.live++;
    const team = agents.filter(
      (agent) => agent.side === subject && agent.place.position !== "goalkeeper",
    );
    if (ball.lastSide === subject) {
      const across = team.map(({ y }) => y);
      seen.mine++;
      seen.width += Math.max(...across) - Math.min(...across);
      continue;
    }
    const forward = subject === "home" ? homeDirection : -homeDirection;
    const ahead = team.map(({ x }) => (forward > 0 ? x : input.pitch.length - x));
    seen.without++;
    seen.line += Math.min(...ahead);
    if (team.some((agent) => agent.intent === "press")) seen.pressure++;
  }
  const minutes = seen.live * (samples / 20 / 60);
  return {
    events,
    metrics: {
      ...countMetrics(events, subject),
      liveMinutes: minutes,
      possession: seen.mine / Math.max(1, seen.live),
      // Width with the ball. Height of the last defender and share of time pressing without it.
      width: seen.width / Math.max(1, seen.mine),
      line: seen.line / Math.max(1, seen.without),
      pressing: seen.pressure / Math.max(1, seen.without),
    },
  };
}

/** The quick engines have no ball and no places, so they know fewer numbers. */
export function playQuick(input: MatchInput, subject: Side) {
  const reduced = playReduced(input);
  const count = (test: (event: (typeof reduced.events)[number]) => boolean) =>
    reduced.events.filter(test).length;
  const statistical = playStatistical({
    ...input,
    home: teamStrength(input.home),
    away: teamStrength(input.away),
  });
  return {
    reduced: {
      ...resultMetrics(reduced.score, subject),
      shots: count((event) => event.type === "shot"),
      onTarget: count((event) => event.type === "shot" && event.outcome !== "missed"),
      yellows: count((event) => event.type === "card" && event.card === "yellow"),
      reds: count((event) => event.type === "card" && event.card !== "yellow"),
      injuries: count((event) => event.type === "injury"),
      substitutions: count((event) => event.type === "substitution"),
    } as Metrics,
    statistical: resultMetrics(statistical.score, subject),
    events: [reduced.events, statistical],
  };
}
