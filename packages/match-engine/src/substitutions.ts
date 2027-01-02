import { type Player, type Position, playerAbility } from "@mister/core";
import { createAgent, emit, findAgent, isKeeper, type Match, sides } from "./match";
import {
  type Agent,
  type Period,
  type PersonId,
  type Place,
  type Side,
  type Substitution,
  stepsPerSecond,
} from "./model";

export type SubstitutionProblem =
  "finished" | "notOnPitch" | "notOnBench" | "alreadyAsked" | "noneLeft" | "noWindowLeft";

const isExtra = (period: Period) => period === "extraFirstHalf" || period === "extraSecondHalf";

/** How many a team can still make. An extra one comes with extra time. */
function left({ state, input }: Match, side: Side): number {
  const { substitutions, extraTimeSubstitutions } = input.rules;
  const most = substitutions + (isExtra(state.period) ? extraTimeSubstitutions : 0);
  return most - state.substitutions.used[side];
}
function windowsLeft({ state, input }: Match, side: Side): number {
  const most = input.rules.substitutionWindows + (isExtra(state.period) ? 1 : 0);
  return most - state.substitutions.windows[side];
}

/**
 * Asks for a substitution, which happens at the next stoppage. Returns why it cannot, if so. It is
 * checked again then, and dropped when it is no longer possible.
 */
export function askSubstitution(
  match: Match,
  { side, offId, onId }: Substitution,
): SubstitutionProblem | undefined {
  const { state } = match;
  const { asked } = state.substitutions;
  if (state.phase === "finished" || state.period === "shootout") return "finished";
  if (findAgent(match, offId)?.side !== side) return "notOnPitch";
  if (!state.bench[side].includes(onId)) return "notOnBench";
  if (asked.some((found) => found.offId === offId || found.onId === onId)) return "alreadyAsked";
  if (asked.filter((found) => found.side === side).length >= left(match, side)) return "noneLeft";
  const isOpen =
    state.phase === "interval" ||
    (state.phase === "stopped" && state.substitutions.opened[side]) ||
    windowsLeft(match, side) > 0;
  if (!isOpen) return "noWindowLeft";
  asked.push({ side, offId, onId });
}

/**
 * Makes the substitutions that are due, and takes off the injured players who stay without one. A
 * team without automatic substitutions has until the restart to replace them.
 */
export function applySubstitutions(match: Match, moment: "stop" | "restart" | "interval") {
  const interval = moment === "interval";
  const { state } = match;
  const { opened } = state.substitutions;
  for (const side of sides) {
    const changes = state.substitutions.asked.filter((found) => found.side === side);
    if (state.automatic[side] && moment !== "restart")
      changes.push(...chooseChanges(match, side, interval));
    let made = 0;
    for (const { offId, onId } of changes) {
      const agent = findAgent(match, offId);
      const allowed =
        left(match, side) > 0 &&
        (interval || opened[side] || made > 0 || windowsLeft(match, side) > 0);
      if (!agent || !allowed || !state.bench[side].includes(onId)) continue;
      replace(match, agent, onId);
      made++;
    }
    if (made > 0 && !interval && !opened[side]) {
      opened[side] = true;
      state.substitutions.windows[side]++;
      state.lostSeconds += 25;
    }
    const canWait = moment === "stop" && !state.automatic[side];
    const leaving = canWait ? [] : state.agents.filter((a) => a.side === side && a.injured);
    for (const agent of leaving) {
      state.agents.splice(state.agents.indexOf(agent), 1);
    }
    ensureKeeper(match, side);
  }
  state.substitutions.asked = [];
}

/** Whether somebody has to come on or leave before the ball is back in play. */
export const isWaitingForChanges = ({ state }: Match) =>
  state.period !== "shootout" &&
  (state.substitutions.asked.length > 0 ||
    state.agents.some((agent) => agent.injured && !state.automatic[agent.side]));

function replace(match: Match, agent: Agent, onId: PersonId) {
  const { state } = match;
  const { side, playerId } = agent;
  const fresh = createAgent(match, side, onId, agent.place);
  // Comes on at the halfway line.
  fresh.targetX = fresh.x;
  state.agents[state.agents.indexOf(agent)] = fresh;
  state.bench[side].splice(state.bench[side].indexOf(onId), 1);
  state.substitutions.used[side]++;
  emit(match, { type: "substitution", side, offId: playerId, onId });
}

/** Someone has to go in goal, even if nobody from the bench can. */
function ensureKeeper(match: Match, side: Side) {
  const team = match.state.agents.filter((agent) => agent.side === side);
  if (team.length === 0 || team.some(isKeeper)) return;
  const best = team.reduce((a, b) =>
    fit(match, b.playerId, "goalkeeper") > fit(match, a.playerId, "goalkeeper") ? b : a,
  );
  best.place = keeperPlace;
}
const keeperPlace: Place = { position: "goalkeeper", x: 0, y: 0.5 };

/** How well a player does in a position, including one he does not know. */
export function suitability(player: Player, position: Position): number {
  return (playerAbility(player.attributes, position) * (player.positions[position] ?? 400)) / 2000;
}

/** How much a tired player loses a place to one of a similar level. */
export const readiness = ({ fitness }: Player) => 0.6 + (0.4 * fitness) / 10_000;
const fit = (match: Match, id: PersonId, position: Position) =>
  suitability(match.players.get(id) as Player, position);

/** What a team does without orders: replace who cannot go on, then who is tired. */
function chooseChanges(match: Match, side: Side, interval: boolean): Substitution[] {
  const { state, input } = match;
  const team = state.agents.filter((agent) => agent.side === side);
  const taken = new Set(
    state.substitutions.asked.flatMap(({ offId, onId }) => [offId, onId] as PersonId[]),
  );
  const changes: Substitution[] = [];
  const change = (agent: Agent, position: Position) => {
    const options = state.bench[side].filter(
      (id) =>
        !taken.has(id) &&
        // The goalkeeper of the bench waits for a goalkeeper to leave.
        (position === "goalkeeper") === Boolean(match.players.get(id)?.positions.goalkeeper),
    );
    const onId = options.reduce<PersonId | undefined>(
      (best, id) => (best && fit(match, best, position) >= fit(match, id, position) ? best : id),
      undefined,
    );
    if (!onId) return;
    taken.add(onId).add(agent.playerId);
    changes.push({ side, offId: agent.playerId, onId });
  };
  for (const agent of team) if (agent.injured) change(agent, agent.place.position);
  const possible = left(match, side) > 0 && (interval || windowsLeft(match, side) > 0);
  if (possible && !team.some(isKeeper)) {
    const outfield = team.filter((agent) => !agent.injured);
    const [spare] = outfield.sort((a, b) => b.place.x - a.place.x || a.energy - b.energy);
    if (spare) {
      change(spare, "goalkeeper");
      if (changes.at(-1)?.offId === spare.playerId) spare.place = keeperPlace;
    }
  }
  const minutes = state.clock / stepsPerSecond / 60;
  const late = state.period === "secondHalf" ? minutes - (input.rules.halfMinutes - 32) : 0;
  const windows = isExtra(state.period) ? 9 : late > 0 ? 1 + Math.floor(late / 10) : 0;
  const due = !interval && state.substitutions.windows[side] < windows;
  if (due) {
    const tired = team
      .filter((agent) => !isKeeper(agent) && !taken.has(agent.playerId) && agent.energy < 0.78)
      .sort((a, b) => a.energy - b.energy);
    for (const agent of tired.slice(0, 2)) {
      if (changes.length < left(match, side)) change(agent, agent.place.position);
    }
  }
  return changes;
}
