import { planSchema, type Tactic, tacticSchema } from "@mister/core";
import {
  advanceMatch,
  askSubstitution,
  changeTactics,
  createMatch,
  type Match,
  type MatchInput,
  type MatchState,
  type Period,
  type PersonId,
  periodSchema,
  resumeMatch,
  type Side,
  type SubstitutionProblem,
  stepMs,
} from "@mister/match-engine";
import { z } from "zod";
import { placeOf } from "./plan";

/** A moment that the manager is watching, or the interval after a period. */
export const momentSchema = z.strictObject({
  period: periodSchema,
  /** Milliseconds since the start of the period. */
  time: z.number().nonnegative(),
  isBreak: z.boolean(),
});
export type Moment = z.infer<typeof momentSchema>;

const starters = planSchema.shape.lineup.shape.starters;
const person = starters.element.unwrap();
export const liveChangeSchema = z.strictObject({
  tactic: tacticSchema,
  /** Who plays in each slot, among the players on the pitch. */
  starters,
  /** Every substitution that waits for a stoppage. The ones left out are canceled. */
  substitutions: z.array(z.strictObject({ offId: person, onId: person })).max(11),
  assistantSubstitutes: z.boolean(),
});
export type LiveChange = z.infer<typeof liveChangeSchema>;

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
  change(moment: Moment, { tactic, starters, substitutions, assistantSubstitutes }: LiveChange) {
    const { match, index } = this.replay(moment);
    const { state } = match;
    const { side } = this;
    const team = state.agents.filter((agent) => agent.side === side);
    const named = starters.filter((id) => id !== null);
    const keeper = team.find(({ place }) => place.position === "goalkeeper");
    const isSame =
      named.length === team.length &&
      team.every(({ playerId }) => named.includes(playerId)) &&
      (!keeper || starters[0] === keeper.playerId);
    if (!isSame) return { ok: false, reason: "invalid" } satisfies LiveResult;
    state.substitutions.asked = state.substitutions.asked.filter((found) => found.side !== side);
    for (const substitution of substitutions) {
      const reason = askSubstitution(match, { side, ...substitution });
      if (reason) return { ok: false, reason } satisfies LiveResult;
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
    this.tactic = tactic;
    this.match = match;
    this.saved.splice(index + 1);
    this.keep();
    return { ok: true } satisfies LiveResult;
  }

  /** The match as it was at a moment, without touching the one that goes on. */
  private replay(moment: Moment): { match: Match; index: number } {
    const step = Math.floor(moment.time / stepMs);
    const order = (period: Period) => periodSchema.options.indexOf(period);
    const target = order(moment.period);
    const index = this.saved.findLastIndex(({ period, clock, phase }) => {
      const isBefore = order(period) < target;
      if (isBefore || order(period) > target) return isBefore;
      return phase === "interval" || moment.isBreak || clock <= step;
    });
    const { json } = this.saved[Math.max(0, index)] as (typeof this.saved)[number];
    const match = resumeMatch(this.match.input, JSON.parse(json));
    const { state } = match;
    const isThere = () =>
      moment.isBreak
        ? order(state.period) > target
        : state.period === moment.period && state.phase !== "interval" && state.clock >= step;
    while (state.phase !== "finished" && !isThere()) advanceMatch(match, 1);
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
