import { carryBall, deflect, moveBall, reach, rollOut, takeBall } from "./ball";
import { headBall } from "./decisions";
import {
  actor,
  clamp,
  distance,
  emit,
  findAgent,
  forward,
  goalX,
  inBox,
  isKeeper,
  type Match,
  noise,
  random,
  skill,
} from "./match";
import { type Agent, type MatchEvent, type Side, stepsPerSecond } from "./model";
import { announceAddedTime, checkTime, endKick, startPeriod } from "./periods";
import { move, think, thinkEvery } from "./positioning";
import { checkAdvantage, checkOut, hurt, offside, stop } from "./referee";
import { waitForRestart } from "./restarts";

/**
 * Plays up to `steps` steps and returns what happened. It always returns at an interval, and the
 * next call starts the next period. Between calls, `match.state` shows the pitch and can be saved.
 */
export function advanceMatch(match: Match, steps = Number.POSITIVE_INFINITY): MatchEvent[] {
  const { state } = match;
  for (let done = 0; done < steps && state.phase !== "finished"; done++) {
    if (state.phase === "interval") startPeriod(match);
    else playStep(match);
    // Read again, because the step changed it.
    if ((state.phase as string) === "interval") break;
  }
  const { events } = match;
  match.events = [];
  return events;
}

function playStep(match: Match) {
  const { state } = match;
  state.clock++;
  if (state.period === "shootout") {
    playShootout(match);
    return;
  }
  if (state.phase === "stopped") {
    announceAddedTime(match);
    rollOut(match);
    for (const agent of state.agents) move(match, agent);
    waitForRestart(match);
    return;
  }
  if (state.clock % thinkEvery === 0) think(match);
  if (state.phase !== "live") return;
  for (const agent of state.agents) move(match, agent);
  const owner = findAgent(match, state.ball.ownerId);
  const before = { x: state.ball.x, y: state.ball.y, z: state.ball.z };
  if (owner) carryBall(match, owner);
  else {
    moveBall(state.ball);
    if (state.ball.kick) state.ball.kick.age++;
  }
  if (!owner) playContacts(match, before);
  if (state.phase !== "live") return;
  const { x, y, z, vx, vy, vz } = state.ball;
  if (checkOut(match, before)) {
    // The stoppage put it where play goes on, but it is still flying.
    Object.assign(state.ball, { x, y, z, vx, vy, vz });
    return;
  }
  checkAdvantage(match);
  if (state.phase !== "live") return;
  if (state.clock % stepsPerSecond === 0) strain(match);
  if (state.phase === "live") checkTime(match);
}

interface Contact {
  agent: Agent;
  /** How far along the step, and how far from the player, the ball is at its closest. */
  at: number;
  away: number;
  height: number;
}

/** Finds who can play a free ball in this step. The first one wins, and close calls are contests. */
function playContacts(match: Match, before: { x: number; y: number; z: number }) {
  const { ball, agents } = match.state;
  const { kick } = ball;
  const dx = ball.x - before.x;
  const dy = ball.y - before.y;
  const size = dx * dx + dy * dy;
  const contacts: Contact[] = [];
  for (const agent of agents) {
    if (kick?.tried.includes(agent.playerId)) continue;
    if (kick?.playerId === agent.playerId && (kick.restart || kick.age < 8)) continue;
    if (kick?.kind === "shot" && kick.side === agent.side) continue;
    if (!kick && agent.wait > 0) continue;
    const at =
      size > 0 ? clamp(((agent.x - before.x) * dx + (agent.y - before.y) * dy) / size, 0, 1) : 0;
    const away = distance(agent.x, agent.y, before.x + dx * at, before.y + dy * at);
    if (away > 4) continue;
    const limit = reach(match, agent, kick);
    const height = before.z + (ball.z - before.z) * at;
    if (away <= limit.radius && height <= limit.height) contacts.push({ agent, at, away, height });
  }
  if (contacts.length === 0) return;
  const value = ({ agent, at, away, height }: Contact) =>
    at * 2 +
    away * 0.6 -
    (height > 1.1
      ? 0.8 * skill(match, agent, "heading") +
        0.9 * skill(match, agent, "jumping") +
        0.4 * skill(match, agent, "strength")
      : 0.5 * skill(match, agent, "anticipation")) -
    (isKeeper(agent) && inBox(match, agent.side, ball.x, ball.y) ? 0.8 : 0) +
    (contacts.length > 1 ? 0.35 * noise(match) : 0);
  const [first] = contacts
    .map((contact) => ({ contact, value: value(contact) }))
    .sort((a, b) => a.value - b.value);
  if (first) touch(match, first.contact, { dx, dy, before });
}

function touch(
  match: Match,
  { agent, at, away, height }: Contact,
  { dx, dy, before }: { dx: number; dy: number; before: { x: number; y: number; z: number } },
) {
  const { ball } = match.state;
  const { kick } = ball;
  const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
  if (kick?.offside.includes(agent.playerId)) {
    offside(match, agent);
    return;
  }
  const meetBall = () => {
    ball.x = before.x + dx * at;
    ball.y = before.y + dy * at;
    ball.z = height;
    if (ball.lastSide !== agent.side && kick?.kind !== "shot") ball.passerId = null;
    ball.lastId = agent.playerId;
    ball.lastSide = agent.side;
  };
  const upfield = Math.sign(forward(match, agent.side, 1) - forward(match, agent.side, 0));
  const keeper = isKeeper(agent) && inBox(match, agent.side, agent.x, agent.y);

  if (kick?.kind === "shot") {
    if (!keeper) {
      if (random(match) > 0.8) {
        kick.tried.push(agent.playerId);
        return;
      }
      meetBall();
      emit(match, { type: "block", ...actor(agent) });
      const part = 0.4 + 0.4 * random(match);
      // Some blocks only change the path, and the shot goes on.
      if (random(match) < 0.25) {
        ball.vy += noise(match) * 3;
        ball.vx *= 0.8;
        kick.tried.push(agent.playerId);
        return;
      }
      ball.kick = null;
      deflect(match, part, random(match) < 0.75 ? -upfield : upfield);
      agent.wait = 10;
      return;
    }
    const limit = reach(match, agent, kick).radius;
    const stretch = away / limit;
    const handling = skill(match, agent, "handling");
    const sure =
      1.06 -
      0.4 * stretch * stretch * stretch -
      Math.max(0, speed - 20) * 0.02 +
      0.1 * (handling - 0.5);
    if (random(match) > sure) {
      kick.tried.push(agent.playerId);
      return;
    }
    const onTarget = isOnTarget(match, agent.side);
    meetBall();
    const held =
      random(match) < 0.75 * handling + 0.2 - stretch * 0.55 - Math.max(0, speed - 15) * 0.015;
    // Collecting a ball that was going wide is not a save.
    if (onTarget) emit(match, { type: "save", ...actor(agent), held });
    if (held) {
      if (!onTarget) emit(match, { type: "control", ...actor(agent), from: "loose" });
      takeBall(match, agent, true);
      return;
    }
    ball.kick = null;
    const middle = match.input.pitch.width / 2;
    deflect(match, 0.35, upfield * (random(match) < 0.7 ? -0.6 : 0.8));
    ball.vy = (Math.sign(ball.y - middle) || 1) * (3 + 5 * random(match));
    agent.wait = 14;
    return;
  }

  const friendly = kick === null || kick.side === agent.side;
  const own = ball.lastSide === agent.side;
  if (height > 1.1 && !(keeper && !own)) {
    // Alone, a player brings the ball down. Otherwise he heads it.
    const rival = match.state.agents.some(
      (found) => found.side !== agent.side && distance(found.x, found.y, agent.x, agent.y) < 2.5,
    );
    meetBall();
    if (rival || height > 1.9 || random(match) < 0.2) {
      if (!friendly) ball.kick = null;
      headBall(match, agent);
      agent.wait = Math.max(agent.wait, 12);
      return;
    }
  } else {
    const fast = Math.max(0, speed - 9);
    const chance = keeper
      ? 0.97 - 0.3 * (1 - skill(match, agent, "aerialAbility")) * (height > 1.1 ? 1 : 0.2)
      : friendly
        ? 1 - fast * 0.035 * (1.3 - skill(match, agent, "firstTouch"))
        : 0.22 + 0.34 * skill(match, agent, "anticipation") - fast * 0.028;
    if (random(match) > chance) {
      if (!keeper && !friendly && random(match) < 0.5) {
        kick?.tried.push(agent.playerId);
        return;
      }
      meetBall();
      ball.kick = null;
      // A goalkeeper who drops the ball still stops it.
      deflect(match, 0.42, keeper ? upfield : Math.sign(ball.vx) || 1);
      ball.vz = 0;
      agent.wait = 7;
      return;
    }
    meetBall();
  }
  const from = kick?.kind === "pass" ? (friendly ? "pass" : "interception") : "loose";
  takeBall(match, agent, keeper && !own && !(kick && friendly));
  emit(match, { type: "control", ...actor(agent), from });
}

/** Whether a shot would have gone in without the goalkeeper. */
function isOnTarget(match: Match, defending: Side): boolean {
  const { ball } = match.state;
  const goal = goalX(match, defending === "home" ? "away" : "home");
  const time = (goal - ball.x) / (ball.vx || 1);
  if (time < 0) return true;
  const y = ball.y + ball.vy * time;
  const z = ball.z + ball.vz * time - 4.9 * time * time;
  return Math.abs(y - match.input.pitch.width / 2) < 3.66 && z < 2.44;
}

/** Once a second, running hard can injure a player. */
function strain(match: Match) {
  const { agents, ball, clock } = match.state;
  const agent = agents[(clock / stepsPerSecond) % agents.length] as Agent;
  const speed = Math.sqrt(agent.vx * agent.vx + agent.vy * agent.vy);
  if (speed < 6) return;
  hurt(match, agent, 0.0006);
  if (agent.injured) stop(match, "dropBall", ball.lastSide, ball.x, ball.y, 60);
}

/** Only the taker and the goalkeeper play. The kick ends with a goal, a touch or five seconds. */
function playShootout(match: Match) {
  const { state } = match;
  const { ball } = state;
  if (state.phase === "stopped") {
    rollOut(match);
    for (const agent of state.agents) move(match, agent);
    waitForRestart(match);
    return;
  }
  const { kick } = ball;
  if (!kick) return;
  const before = { x: ball.x, y: ball.y, z: ball.z };
  moveBall(ball);
  kick.age++;
  playContacts(match, before);
  const { width } = match.input.pitch;
  const goal = goalX(match, kick.side);
  const passed = (ball.x - goal) * (before.x - goal) <= 0;
  const saved = ball.kick === null;
  if (!saved && !passed && kick.age < 5 * stepsPerSecond) return;
  const inside = passed && Math.abs(ball.y - width / 2) < 3.56 && ball.z < 2.34;
  const { x, y, z, vx, vy, vz } = ball;
  endKick(match, kick.side, inside && !saved);
  Object.assign(ball, { x, y, z, vx, vy, vz });
}
