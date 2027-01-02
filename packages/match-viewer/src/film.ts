import {
  advanceMatch,
  type Match,
  type MatchEvent,
  type MatchState,
  type Period,
  type PersonId,
  type Side,
  stepMs,
} from "@mister/match-engine";

export interface Actor {
  id: PersonId;
  side: Side;
  isKeeper: boolean;
}

/** Consecutive steps of a period with the same players on the pitch. */
export interface Reel {
  period: Period;
  /** Milliseconds since the start of the period, and between two samples. */
  start: number;
  step: number;
  actors: Actor[];
  /**
   * For each sample, the ball (x, y, z), the index of its owner or -1, whether it is in the hands of
   * the goalkeeper, and the x, y and direction of each actor. Centimeters and hundredths of radian.
   */
  data: Int16Array;
}

export interface Film {
  events: MatchEvent[];
  reels: Reel[];
  isFinished: boolean;
}

const cm = (value: number) => Math.round(value * 100);

/**
 * Plays some steps, or until a moment, and records what a camera needs. Recording only reads the
 * match.
 */
export function filmMatch(
  match: Match,
  steps: number,
  isThere: (state: MatchState) => boolean = () => false,
): Film {
  const { state } = match;
  const events: MatchEvent[] = [];
  const takes: (Omit<Reel, "data"> & { key: string; data: number[] })[] = [];
  for (let done = 0; done < steps && state.phase !== "finished" && !isThere(state); done++) {
    events.push(...advanceMatch(match, 1));
    // The pitch already waits for the next period.
    if (state.phase === "interval" || (state.phase as string) === "finished") continue;
    const { agents, ball, period, clock } = state;
    const key = [period, ...agents.map(({ playerId }) => playerId)].join();
    let take = takes.at(-1);
    if (take?.key !== key) {
      const actors = agents.map(({ playerId, side, place }) => ({
        id: playerId,
        side,
        isKeeper: place.position === "goalkeeper",
      }));
      take = { key, period, start: clock * stepMs, step: stepMs, actors, data: [] };
      takes.push(take);
    }
    take.data.push(cm(ball.x), cm(ball.y), cm(ball.z));
    take.data.push(
      agents.findIndex(({ playerId }) => playerId === ball.ownerId),
      Number(ball.held),
    );
    for (const { x, y, faceX, faceY } of agents) {
      take.data.push(cm(x), cm(y), cm(Math.atan2(faceY, faceX)));
    }
  }
  return {
    events,
    reels: takes.map(({ key: _, data, ...reel }) => ({ ...reel, data: Int16Array.from(data) })),
    isFinished: state.phase === "finished",
  };
}
