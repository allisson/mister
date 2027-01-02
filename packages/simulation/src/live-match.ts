import {
  type LiveChange,
  type MatchChanges,
  type Moment,
  periodSchema,
  type Tactic,
} from "@mister/core";
import {
  advanceMatch,
  askSubstitution,
  changeTactics,
  createMatch,
  type Match,
  type MatchEvent,
  type MatchInput,
  type MatchState,
  type Period,
  type PersonId,
  resumeMatch,
  type Side,
  type SubstitutionProblem,
  stepMs,
} from "@mister/match-engine";
import { placeOf } from "./plan";

export interface LivePlayer {
  id: PersonId;
  /** From 0 to 100. */
  energy: number;
  isBooked: boolean;
  isInjured: boolean;
}

/** The team of the manager at a moment of a match. */
export interface LiveTeam extends LiveChange {
  onPitch: LivePlayer[];
  bench: PersonId[];
  /** Who already left, and cannot come back. */
  gone: PersonId[];
  left: number;
  limit: number;
  windowsLeft: number;
  windows: number;
  /** Intervals do not use a window. */
  isBreak: boolean;
}

export type LiveResult = { ok: true } | { ok: false; reason: SubstitutionProblem | "invalid" };

const order = (period: Period) => periodSchema.options.indexOf(period);

/** Whether the match already got to a moment. */
export function hasReached({ period, phase, clock }: MatchState, moment: Moment): boolean {
  if (moment.isBreak) return order(period) > order(moment.period);
  return (
    period === moment.period && phase !== "interval" && clock >= Math.floor(moment.time / stepMs)
  );
}

/** Changes the team of a side. After a refusal the match may be half changed, and must be dropped. */
function changeTeam(
  match: Match,
  side: Side,
  { tactic, starters, substitutions, assistantSubstitutes }: LiveChange,
): LiveResult {
  const { state } = match;
  const team = state.agents.filter((agent) => agent.side === side);
  const named = starters.filter((id) => id !== null);
  const keeper = team.find(({ place }) => place.position === "goalkeeper");
  const isSame =
    named.length === team.length &&
    team.every(({ playerId }) => named.includes(playerId)) &&
    (!keeper || starters[0] === keeper.playerId);
  if (!isSame) return { ok: false, reason: "invalid" };
  state.substitutions.asked = state.substitutions.asked.filter((found) => found.side !== side);
  for (const substitution of substitutions) {
    const reason = askSubstitution(match, { side, ...substitution });
    if (reason) return { ok: false, reason };
  }
  changeTactics(match, {
    side,
    instructions: tactic.instructions,
    automaticSubstitutions: assistantSubstitutes,
    places: tactic.slots.flatMap((slot, index) => {
      const playerId = starters[index];
      return playerId ? [{ playerId, place: placeOf(slot, index) }] : [];
    }),
  });
  return { ok: true };
}

export interface WholeMatch {
  match: Match;
  events: MatchEvent[];
  /** Steps with the ball of each side. */
  possession: Record<Side, number>;
  /** The last energy of everyone who played, from 0 to 1. */
  energy: Map<PersonId, number>;
}

/**
 * Plays from the kickoff to the end, with the changes at their moments. It is what `LiveMatch` gives
 * to who watches, so the result is the same. Undefined when a change is not possible.
 */
export function playWhole(
  input: MatchInput,
  side: Side,
  changes: MatchChanges,
): WholeMatch | undefined {
  const match = createMatch(input);
  const { state } = match;
  const events: MatchEvent[] = [];
  const possession = { home: 0, away: 0 };
  const energy = new Map<PersonId, number>();
  const look = () => {
    for (const agent of state.agents) energy.set(agent.playerId, agent.energy);
  };
  const playUntil = (isThere: () => boolean) => {
    while (state.phase !== "finished" && !isThere()) {
      // Who leaves takes the energy of the last second.
      if (state.clock % 20 === 0) look();
      events.push(...advanceMatch(match, 1));
      if (state.phase === "interval" || (state.phase as string) === "finished") continue;
      const { ownerId } = state.ball;
      const owner = ownerId && state.agents.find(({ playerId }) => playerId === ownerId);
      if (owner) possession[owner.side]++;
    }
  };
  for (const { moment, change } of changes) {
    playUntil(() => hasReached(state, moment));
    if (!changeTeam(match, side, change).ok) return undefined;
  }
  playUntil(() => false);
  look();
  return { match, events, possession, energy };
}

/**
 * A match that was played ahead of who watches it. A change goes back to the moment being watched
 * and plays again from there, so what was seen stays and the rest was never seen.
 */
export class LiveMatch {
  match: Match;
  private readonly saved: (Pick<MatchState, "period" | "clock" | "phase"> & { json: string })[] =
    [];

  constructor(
    input: MatchInput,
    readonly side: Side,
    private tactic: Tactic,
  ) {
    this.match = createMatch(input);
    this.keep();
  }

  /** Call it now and then while the match is played. Going back starts from the closest one. */
  keep() {
    const { state } = this.match;
    const { period, clock, phase } = state;
    this.saved.push({ period, clock, phase, json: JSON.stringify(state) });
  }

  at(moment: Moment): LiveTeam {
    return this.view(this.replay(moment).match, moment.isBreak);
  }

  /** Leaves the match at the moment, with the change made. A refused one changes nothing. */
  change(moment: Moment, change: LiveChange): LiveResult {
    const { match, index } = this.replay(moment);
    const result = changeTeam(match, this.side, change);
    if (!result.ok) return result;
    this.tactic = change.tactic;
    this.match = match;
    this.saved.splice(index + 1);
    this.keep();
    return result;
  }

  /** The match as it was at a moment, without touching the one that goes on. */
  private replay(moment: Moment): { match: Match; index: number } {
    const step = Math.floor(moment.time / stepMs);
    const target = order(moment.period);
    const index = this.saved.findLastIndex(({ period, clock, phase }) => {
      const isBefore = order(period) < target;
      if (isBefore || order(period) > target) return isBefore;
      return phase === "interval" || moment.isBreak || clock <= step;
    });
    const { json } = this.saved[Math.max(0, index)] as (typeof this.saved)[number];
    const match = resumeMatch(this.match.input, JSON.parse(json));
    const { state } = match;
    while (state.phase !== "finished" && !hasReached(state, moment)) advanceMatch(match, 1);
    return { match, index };
  }

  private view(match: Match, isBreak: boolean): LiveTeam {
    const { state, input } = match;
    const { side, tactic } = this;
    const team = state.agents.filter((agent) => agent.side === side);
    const starters: (PersonId | null)[] = tactic.slots.map(() => null);
    for (const { playerId, place } of team) {
      const slot = place.position === "goalkeeper" ? 0 : place.slot;
      if (slot !== undefined) starters[slot] = playerId;
    }
    const isExtra = state.period === "extraFirstHalf" || state.period === "extraSecondHalf";
    const { used, windows, asked } = state.substitutions;
    const limit = input.rules.substitutions + (isExtra ? input.rules.extraTimeSubstitutions : 0);
    const most = input.rules.substitutionWindows + (isExtra ? 1 : 0);
    return {
      tactic,
      starters,
      substitutions: asked
        .filter((found) => found.side === side)
        .map(({ offId, onId }) => ({ offId, onId })),
      assistantSubstitutes: state.automatic[side],
      onPitch: team.map(({ playerId, energy, booked, injured }) => ({
        id: playerId,
        energy: Math.round(energy * 100),
        isBooked: booked,
        isInjured: injured,
      })),
      bench: [...state.bench[side]],
      gone: [...input[side].lineup.map(({ playerId }) => playerId), ...input[side].bench].filter(
        (id) => !state.bench[side].includes(id) && !team.some(({ playerId }) => playerId === id),
      ),
      left: limit - used[side],
      limit,
      windowsLeft: most - windows[side],
      windows: most,
      isBreak,
    };
  }
}
