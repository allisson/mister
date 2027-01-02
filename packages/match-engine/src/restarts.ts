import { takeBall } from "./ball";
import { bestPass, clear, pass, shoot } from "./decisions";
import {
  across,
  actor,
  distance,
  emit,
  findAgent,
  forward,
  goalX,
  isKeeper,
  type Match,
  random,
  skill,
} from "./match";
import { type Agent, stepsPerSecond } from "./model";
import { finish } from "./periods";
import { isReady, prepare, putInPlace, thinkEvery } from "./positioning";
import { chooseTaker, isShort } from "./referee";
import { applySubstitutions, isWaitingForChanges } from "./substitutions";
import { ordersOf } from "./tactics";

/** One step of a stoppage: everyone goes to their places, and then the taker plays the ball. */
export function waitForRestart(match: Match) {
  const { state } = match;
  const { restart } = state;
  if (!restart) return;
  if (state.clock % thinkEvery === 0) prepare(match, restart);
  if (state.clock < restart.ready) return;
  if (!isReady(match, restart)) {
    if (state.clock < restart.ready + 12 * stepsPerSecond) return;
    prepare(match, restart);
    putInPlace(match);
  }
  if (isWaitingForChanges(match)) {
    applySubstitutions(match, "restart");
    if (isShort(match)) {
      finish(match, "abandoned");
      return;
    }
    // Whoever came on needs a moment to get there.
    restart.takerId = chooseTaker(match, restart.kind, restart.side).playerId;
    restart.ready = state.clock + 8 * stepsPerSecond;
    return;
  }
  const taker = findAgent(match, restart.takerId) as Agent;
  takeRestart(match, taker);
}

function takeRestart(match: Match, taker: Agent) {
  const { state, input } = match;
  const { kind, side, x, y } = state.restart as NonNullable<typeof state.restart>;
  const { length, width } = input.pitch;
  taker.x = x;
  taker.y = y;
  taker.vx = taker.vy = 0;
  Object.assign(state.ball, { x, y, z: 0, lastId: taker.playerId, lastSide: side });
  state.phase = "live";
  emit(match, { type: "restart", kind, ...actor(taker) });
  // `isTense` looks at the restart, so a penalty is taken before it ends.
  if (kind === "penalty") shoot(match, taker, "penalty", true);
  state.restart = null;
  if (kind === "penalty") return;
  if (kind === "dropBall") {
    takeBall(match, taker);
    return;
  }
  const ahead = forward(match, side, x);
  const away = distance(x, y, goalX(match, side), width / 2);
  const free = kind === "throwIn" || kind === "goalKick" || kind === "corner";
  if (kind === "freeKick" && away < 29 && Math.abs(y - width / 2) < 17 && random(match) < 0.55) {
    shoot(match, taker, "freeKick", true);
    return;
  }
  if (kind === "corner" || (kind === "freeKick" && ahead > length - 32)) {
    const target = boxTarget(match, taker);
    if (target) {
      const plan = { targetId: target.playerId, x: target.x, y: target.y, lofted: true };
      const attribute = kind === "corner" ? "corners" : "freeKicks";
      pass(match, taker, plan, { free, restart: true, attribute });
      return;
    }
  }
  const limits = kind === "throwIn" ? { reach: 24 } : kind === "kickOff" ? { reach: 30 } : {};
  const { buildup } = ordersOf(match, side);
  const asked =
    kind === "goalKick" && buildup !== 0
      ? bestPass(match, taker, { free, lofted: buildup < 0 })
      : undefined;
  const plan = asked ?? bestPass(match, taker, { ...limits, free }) ?? nearest(match, taker);
  if (plan) pass(match, taker, plan, { free, restart: true });
  else clear(match, taker);
}

/** A team-mate in the box, more often a good header. */
function boxTarget(match: Match, taker: Agent): Agent | undefined {
  const { length, width } = match.input.pitch;
  let best: Agent | undefined;
  let most = 0;
  for (const agent of match.state.agents) {
    if (agent.side !== taker.side || agent === taker || isKeeper(agent)) continue;
    if (forward(match, agent.side, agent.x) < length - 15) continue;
    if (Math.abs(across(match, agent.side, agent.y) - width / 2) > 12) continue;
    const value = skill(match, agent, "heading") + random(match) * 0.8;
    if (value > most) {
      most = value;
      best = agent;
    }
  }
  return best;
}

function nearest(match: Match, taker: Agent) {
  const mates = match.state.agents.filter((a) => a.side === taker.side && a !== taker);
  if (mates.length === 0) return;
  const away = (agent: Agent) => distance(agent.x, agent.y, taker.x, taker.y);
  const { playerId, x, y } = mates.reduce((a, b) => (away(b) < away(a) ? b : a));
  return { targetId: playerId, x, y, lofted: false };
}
