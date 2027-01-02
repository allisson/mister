import { deflect, takeBall } from "./ball";
import {
  across,
  actor,
  clamp,
  distance,
  emit,
  findAgent,
  forward,
  goalX,
  hidden,
  inBox,
  isKeeper,
  type Match,
  noise,
  other,
  random,
  sides,
  skill,
} from "./match";
import { type Agent, type RestartKind, type Side, stepsPerSecond } from "./model";
import { endPeriod, finish, isOver } from "./periods";
import { applySubstitutions } from "./substitutions";
import { ordersOf } from "./tactics";

/** A defender next to the ball tries to win it. */
export function tryTackle(match: Match, agent: Agent, owner: Agent) {
  const { ball } = match.state;
  const away = distance(agent.x, agent.y, ball.x, ball.y);
  if (agent.wait > 0 || away > 1.4 || ball.held) return;
  const eager = 0.03 + 0.06 * skill(match, agent, "aggression");
  // Near the own goal there is no time to wait for a mistake.
  const urgent = forward(match, agent.side, ball.x) < 28 ? 2 : 1;
  if (random(match) > eager * urgent) return;
  const defense =
    0.6 * skill(match, agent, "tackling") +
    0.2 * skill(match, agent, "anticipation") +
    0.2 * skill(match, agent, "strength");
  const attack =
    0.5 * skill(match, owner, "dribbling") +
    0.25 * skill(match, owner, "balance") +
    0.25 * skill(match, owner, "strength");
  const chance = clamp(0.52 + 0.9 * (defense - attack) - (away - 0.8) * 0.15, 0.08, 0.85);
  const draw = random(match);
  const won = draw < chance;
  // Inside the box and after a yellow card, defenders take care. A bad temper does the opposite.
  const careful = inBox(match, agent.side, ball.x, ball.y) ? 0.3 : 1;
  const rash =
    (0.53 +
      0.14 * skill(match, agent, "aggression") +
      0.12 * (1 - hidden(match, agent, "temperament")) -
      0.1 * skill(match, agent, "tackling")) *
    careful *
    (agent.booked ? 0.35 : 1);
  emit(match, { type: "tackle", ...actor(agent), opponentId: owner.playerId, won });
  hurt(match, owner, 0.0035);
  if (!won) {
    agent.wait = 30;
    if (random(match) < rash * 0.8) foul(match, agent, owner);
    return;
  }
  owner.wait = 14;
  if (random(match) < 0.55) {
    takeBall(match, agent);
    emit(match, { type: "control", ...actor(agent), from: "interception" });
    return;
  }
  ball.ownerId = null;
  ball.lastId = agent.playerId;
  ball.lastSide = agent.side;
  ball.vx = agent.faceX * 7.5;
  ball.vy = agent.faceY * 7.5;
  deflect(match, 0.8, Math.sign(noise(match)));
  ball.vz = 0;
}

function foul(match: Match, agent: Agent, victim: Agent) {
  const { state } = match;
  const { x, y } = victim;
  const penalty = inBox(match, agent.side, x, y);
  const ahead = forward(match, victim.side, x);
  const goal = goalX(match, victim.side);
  const middle = match.input.pitch.width / 2;
  const away = distance(x, y, goal, middle);
  const promising = ahead > match.input.pitch.length - 35;
  const last =
    promising &&
    !state.agents.some(
      (mate) =>
        mate.side === agent.side &&
        mate !== agent &&
        !isKeeper(mate) &&
        distance(mate.x, mate.y, goal, middle) < away,
    );
  const advantage = !penalty && ahead > 45 && random(match) < 0.3;
  emit(match, { type: "foul", ...actor(agent), opponentId: victim.playerId, advantage });
  hurt(match, victim, 0.012);
  const temper = 0.7 + 0.6 * (1 - hidden(match, agent, "temperament"));
  const red = last ? 0.1 : 0.0015 * temper;
  const yellow = (promising ? 0.3 : 0.15) * temper;
  const draw = random(match);
  if (draw < red + yellow) state.cards.push({ playerId: agent.playerId, red: draw < red });
  if (advantage) {
    state.advantage = { side: victim.side, x, y, until: state.clock + 3 * stepsPerSecond };
    return;
  }
  if (penalty) {
    const spot = goal + Math.sign(match.input.pitch.length / 2 - goal) * 11;
    stop(match, "penalty", victim.side, spot, middle, 75);
  } else stop(match, "freeKick", victim.side, x, y, promising ? 45 : 28);
}

/** Goes back to the foul when the team that suffered it loses the ball too soon. */
export function checkAdvantage(match: Match) {
  const { advantage, ball, clock } = match.state;
  if (!advantage) return;
  if (ball.ownerId !== null && ball.lastSide !== advantage.side) {
    stop(match, "freeKick", advantage.side, advantage.x, advantage.y, 28);
  } else if (clock >= advantage.until) match.state.advantage = null;
}

/** Contact and effort injure players. Both make them leave. */
export function hurt(match: Match, agent: Agent, risk: number) {
  const { state } = match;
  const prone = 0.5 + hidden(match, agent, "injuryProneness");
  if (agent.injured || random(match) >= risk * prone * (1.5 - 0.5 * agent.energy)) return;
  agent.injured = true;
  emit(match, {
    type: "injury",
    ...actor(agent),
    severity: random(match) < 0.3 ? "serious" : "minor",
  });
  state.lostSeconds += 40;
}

export function offside(match: Match, agent: Agent) {
  emit(match, { type: "offside", ...actor(agent) });
  stop(match, "freeKick", other(agent.side), agent.x, agent.y, 28);
}

/** Stops play until a restart, which is also when cards, injuries and substitutions happen. */
export function stop(
  match: Match,
  kind: RestartKind,
  side: Side,
  x: number,
  y: number,
  seconds: number,
) {
  const { state } = match;
  const { ball } = state;
  const { length, width } = match.input.pitch;
  state.phase = "stopped";
  state.advantage = null;
  state.won = null;
  Object.assign(ball, {
    x: clamp(x, 0, length),
    y: clamp(y, 0, width),
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    ownerId: null,
    held: false,
    passerId: null,
    shooterId: null,
    kick: null,
  });
  showCards(match);
  if (kind !== "penalty" && isOver(match)) {
    endPeriod(match);
    return;
  }
  state.substitutions.opened = { home: false, away: false };
  applySubstitutions(match, "stop");
  if (isShort(match)) {
    finish(match, "abandoned");
    return;
  }
  state.restart = {
    kind,
    side,
    x: ball.x,
    y: ball.y,
    takerId: chooseTaker(match, kind, side).playerId,
    ready:
      state.clock +
      Math.round(
        seconds *
          (0.7 + 0.6 * random(match)) *
          (1 + 0.45 * ordersOf(match, side).time) *
          stepsPerSecond,
      ),
  };
}

export const isShort = ({ state, input }: Match) =>
  sides.some(
    (side) =>
      state.agents.filter((agent) => agent.side === side).length < input.rules.minimumPlayers,
  );

export function showCards(match: Match) {
  const { state } = match;
  for (const { playerId, red } of state.cards) {
    const agent = findAgent(match, playerId);
    if (!agent) continue;
    emit(match, {
      type: "card",
      ...actor(agent),
      card: red ? "red" : agent.booked ? "secondYellow" : "yellow",
    });
    state.lostSeconds += 15;
    if (red || agent.booked) state.agents.splice(state.agents.indexOf(agent), 1);
    agent.booked = true;
  }
  state.cards = [];
}

export function chooseTaker(match: Match, kind: RestartKind, side: Side): Agent {
  const { ball, agents } = match.state;
  const team = agents.filter((agent) => agent.side === side);
  const ahead = forward(match, side, ball.x);
  const { takers } = match.input[side];
  const isLeft = across(match, side, ball.y) < match.input.pitch.width / 2;
  const isNear = kind === "freeKick" && ahead > match.input.pitch.length - 35;
  const order =
    kind === "penalty"
      ? takers?.penalty
      : kind === "corner"
        ? takers?.[isLeft ? "leftCorner" : "rightCorner"]
        : isNear
          ? takers?.freeKick
          : undefined;
  for (const id of order ?? []) {
    const chosen = team.find((agent) => agent.playerId === id && !isKeeper(agent));
    if (chosen) return chosen;
  }
  const score = (agent: Agent): number => {
    const near = -distance(agent.x, agent.y, ball.x, ball.y);
    if (kind === "goalKick") return isKeeper(agent) ? 1 : 0;
    if (kind === "dropBall") return near;
    if (isKeeper(agent)) return ahead < 25 && kind === "freeKick" ? near : -1000;
    if (kind === "kickOff") return agent.place.x;
    if (kind === "corner") return skill(match, agent, "corners");
    if (kind === "penalty") return skill(match, agent, "penalties");
    if (isNear) return skill(match, agent, "freeKicks");
    return near;
  };
  return team.reduce((best, agent) => (score(agent) > score(best) ? agent : best));
}

/** Goals, corners, goal kicks and throw-ins. Returns whether the ball left the pitch. */
export function checkOut(match: Match, before: { x: number; y: number; z: number }): boolean {
  const { state, input } = match;
  const { ball } = state;
  const { length, width } = input.pitch;
  if (ball.x >= 0 && ball.x <= length && ball.y >= 0 && ball.y <= width) return false;
  const goal = ball.x < 0 ? 0 : length;
  const part = ball.x < 0 || ball.x > length ? (goal - before.x) / (ball.x - before.x || 1) : 0;
  const y = before.y + (ball.y - before.y) * clamp(part, 0, 1);
  if ((ball.x >= 0 && ball.x <= length) || y < 0 || y > width) {
    const out = ball.y < 0 || y < 0 ? 0 : width;
    stop(match, "throwIn", other(ball.lastSide), clamp(ball.x, 0.5, length - 0.5), out, 18);
    return true;
  }
  const defending: Side = goalX(match, "home") === goal ? "away" : "home";
  const z = before.z + (ball.z - before.z) * clamp(part, 0, 1);
  const off = Math.abs(y - width / 2);
  if (off < 3.66 + 0.11 && z < 2.44 + 0.11) {
    if (off < 3.66 - 0.1 && z < 2.44 - 0.1) {
      goalScored(match, other(defending));
      return true;
    }
    emit(match, { type: "woodwork", x: goal, y });
    ball.x = goal === 0 ? 0.1 : length - 0.1;
    ball.y = y;
    ball.z = Math.min(z, 2.3);
    deflect(match, 0.5, goal === 0 ? 1 : -1);
    return false;
  }
  const back = Math.sign(length / 2 - goal);
  if (ball.lastSide === defending) {
    stop(
      match,
      "corner",
      other(defending),
      goal + back * 0.3,
      y < width / 2 ? 0.3 : width - 0.3,
      34,
    );
  } else {
    stop(match, "goalKick", defending, goal + back * 5.5, width / 2 + (y < width / 2 ? -5 : 5), 28);
  }
  return true;
}

function goalScored(match: Match, side: Side) {
  const { state, input } = match;
  const { ball } = state;
  // A shot that somebody only touched still belongs to who took it.
  const shooter = findAgent(match, ball.shooterId);
  const scorer =
    (shooter?.side === side ? shooter : findAgent(match, ball.lastId)) ??
    (state.agents.find((agent) => agent.side === side) as Agent);
  state.score[side]++;
  emit(match, {
    type: "goal",
    ...actor(scorer),
    side,
    ownGoal: scorer.side !== side,
    ...(ball.passerId && ball.passerId !== scorer.playerId && scorer.side === side
      ? { assistId: ball.passerId }
      : {}),
  });
  state.lostSeconds += 35;
  stop(match, "kickOff", other(side), input.pitch.length / 2, input.pitch.width / 2, 60);
}
