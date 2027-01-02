import {
  clamp,
  direction,
  emit,
  forward,
  hidden,
  isKeeper,
  type Match,
  other,
  random,
  sides,
  skill,
} from "./match";
import { type Agent, type Period, type Side, stepsPerSecond } from "./model";
import { prepare, putInPlace } from "./positioning";
import { isShort, showCards, stop } from "./referee";
import { applySubstitutions } from "./substitutions";

const extra = (period: Period) => period === "extraFirstHalf" || period === "extraSecondHalf";

const regular = ({ state, input }: Match) =>
  (extra(state.period) ? input.rules.extraHalfMinutes : input.rules.halfMinutes) *
  60 *
  stepsPerSecond;

export function startPeriod(match: Match) {
  const { state, input } = match;
  const { length, width } = input.pitch;
  if (state.period !== "firstHalf") {
    applySubstitutions(match, "interval");
    if (isShort(match)) {
      finish(match, "abandoned");
      return;
    }
    state.homeDirection = state.homeDirection === 1 ? -1 : 1;
  }
  state.clock = 0;
  state.won = null;
  state.lostSeconds = 0;
  state.addedMinutes = null;
  emit(match, { type: "periodStarted" });
  if (state.period === "shootout") {
    startShootout(match);
    return;
  }
  const second = state.period === "secondHalf" || state.period === "extraSecondHalf";
  const side = second ? other(state.firstKickOff) : state.firstKickOff;
  stop(match, "kickOff", side, length / 2, width / 2, 0);
  if (state.restart) {
    prepare(match, state.restart);
    putInPlace(match);
  }
}

/** Shows the added time at the end of the regular one. */
export function announceAddedTime(match: Match) {
  const { state } = match;
  if (state.addedMinutes !== null || state.clock < regular(match)) return;
  state.addedMinutes = Math.min(12, Math.round(state.lostSeconds / 60 + random(match) * 0.8 + 0.3));
  emit(match, { type: "addedTime", minutes: state.addedMinutes });
}

const end = (match: Match) =>
  regular(match) + (match.state.addedMinutes ?? 0) * 60 * stepsPerSecond;

/** The period can end now: its time passed and it was announced. */
export const isOver = (match: Match) =>
  match.state.period !== "shootout" &&
  match.state.addedMinutes !== null &&
  match.state.clock >= end(match);

/** The referee lets an attack finish, for up to half a minute. */
export function checkTime(match: Match) {
  const { state } = match;
  announceAddedTime(match);
  if (!isOver(match)) return;
  const { ball } = state;
  const attack = forward(match, ball.lastSide, ball.x) > match.input.pitch.length * 0.68;
  if (!attack || state.clock >= end(match) + 30 * stepsPerSecond) endPeriod(match);
}

export function endPeriod(match: Match) {
  const { state, input } = match;
  const { rules } = input;
  showCards(match);
  emit(match, { type: "periodEnded" });
  Object.assign(state.ball, {
    ownerId: null,
    held: false,
    passerId: null,
    shooterId: null,
    kick: null,
  });
  Object.assign(state, { restart: null, advantage: null });
  const { home = 0, away = 0 } = input.carried ?? {};
  const drawn = state.score.home + home === state.score.away + away;
  let next: Period | undefined;
  if (state.period === "firstHalf") next = "secondHalf";
  else if (state.period === "extraFirstHalf") next = "extraSecondHalf";
  else if (state.period === "secondHalf" && drawn && rules.extraTime) next = "extraFirstHalf";
  else if (state.period !== "shootout" && drawn && rules.shootout) next = "shootout";
  if (!next) {
    finish(match, "played");
    return;
  }
  const rest = next === "secondHalf" ? 0.06 : next === "extraFirstHalf" ? 0.03 : 0.01;
  for (const agent of state.agents) {
    agent.energy = clamp(agent.energy + rest * (0.5 + skill(match, agent, "recovery")), 0, 1);
    agent.wait = 0;
    agent.run = 0;
  }
  state.phase = "interval";
  state.period = next;
}

export function finish(match: Match, reason: "played" | "abandoned") {
  match.state.phase = "finished";
  match.state.restart = null;
  emit(match, { type: "finished", reason });
}

function startShootout(match: Match) {
  const { state } = match;
  const order = (side: Side) => {
    const value = (agent: Agent) =>
      skill(match, agent, "penalties") + 0.3 * hidden(match, agent, "pressureHandling");
    return state.agents
      .filter((agent) => agent.side === side)
      .sort((a, b) => Number(isKeeper(a)) - Number(isKeeper(b)) || value(b) - value(a));
  };
  const home = order("home");
  const away = order("away");
  // The team with more players leaves some out, so that both go round at the same pace.
  const size = Math.min(home.length, away.length);
  state.shootout = {
    first: random(match) < 0.5 ? "home" : "away",
    order: {
      home: home.slice(0, size).map((agent) => agent.playerId),
      away: away.slice(0, size).map((agent) => agent.playerId),
    },
    kicks: { home: 0, away: 0 },
    goals: { home: 0, away: 0 },
  };
  nextKick(match);
}

/** All kicks are taken at the goal the home team attacks, turning the pitch for the away team. */
function nextKick(match: Match) {
  const { state, input } = match;
  const shootout = state.shootout as NonNullable<typeof state.shootout>;
  const { kicks, order, first } = shootout;
  const side = kicks[first] <= kicks[other(first)] ? first : other(first);
  const goal = direction(match, side) > 0 ? input.pitch.length : 0;
  const spot = goal + Math.sign(input.pitch.length / 2 - goal) * 11;
  stop(match, "penalty", side, spot, input.pitch.width / 2, 20);
  const takerId = order[side][kicks[side] % order[side].length];
  if (state.restart && takerId) state.restart.takerId = takerId;
}

export function endKick(match: Match, side: Side, scored: boolean) {
  const { state } = match;
  const shootout = state.shootout as NonNullable<typeof state.shootout>;
  const { kicks, goals, order } = shootout;
  const playerId = order[side][kicks[side] % order[side].length] as Agent["playerId"];
  kicks[side]++;
  if (scored) goals[side]++;
  emit(match, { type: "shootoutKick", side, playerId, scored });
  // Five kicks each, then one more each until only one of them scores.
  const planned = Math.max(5, kicks.home, kicks.away);
  const decided = sides.some(
    (winner) => goals[winner] - goals[other(winner)] > planned - kicks[other(winner)],
  );
  if (decided) endPeriod(match);
  else nextKick(match);
}
