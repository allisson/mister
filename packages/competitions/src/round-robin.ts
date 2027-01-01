import type { EntityId, RandomState } from "@mister/core";
import { shuffled } from "./draw";

type ClubId = EntityId<"club">;

/** Who plays whom, before it has a date. */
export type Pairing = { matchday: number; homeId: ClubId; awayId: ClubId };

/**
 * Every club meets every other once in each leg. Each leg repeats the order of the first one, with
 * home and away exchanged in the even ones. With an odd number of clubs, each has one bye in a leg.
 *
 * No club has more than two matches in a row at home or away. The exception is four clubs in two or
 * more legs, where it can be three.
 */
export function roundRobin(random: RandomState, clubs: readonly ClubId[], legs: number): Pairing[] {
  const order: (ClubId | undefined)[] = shuffled(random, clubs);
  if (order.length % 2 === 1) order.push(undefined);
  const size = order.length;
  const turns = size - 1;
  const pairings: Pairing[] = [];

  for (let leg = 0; leg < legs; leg++) {
    for (let matchday = 0; matchday < turns; matchday++) {
      // The circle method: one club stays and the others turn around it. Starting at the fourth turn
      // is what keeps the end of a leg and the start of the next from making three in a row.
      const turn = (matchday + 3) % turns;
      for (let pair = 0; pair < size / 2; pair++) {
        const one = order[(turn + pair) % turns];
        const other = pair === 0 ? order[turns] : order[(turn - pair + turns) % turns];
        if (one === undefined || other === undefined) continue;
        const oneIsHome = (pair === 0 ? turn : pair) % 2 === 1;
        const [homeId, awayId] = oneIsHome === (leg % 2 === 0) ? [one, other] : [other, one];
        pairings.push({ matchday: leg * turns + matchday + 1, homeId, awayId });
      }
    }
  }
  return pairings;
}
