import type { Player } from "@mister/core";
import { clamp } from "./match";
import type { MatchTeam, PersonId, Place } from "./model";
import { suitability } from "./substitutions";

/** How good a team is going forward and holding back, from 0 to 2000. */
export interface TeamStrength {
  attack: number;
  defense: number;
}

/** What each place counts for, from the strikers to the goalkeeper. */
const attackWeight = ({ x }: Place) => x;
const defenseWeight = ({ x, position }: Place) => (position === "goalkeeper" ? 1.6 : 1 - x);

type Placed = Place & { playerId: PersonId };

/** `full` is the team with its eleven players, so that one with fewer is weaker. */
export function lineupStrength(
  lineup: readonly Placed[],
  players: ReadonlyMap<PersonId, Player>,
  full: readonly Place[] = lineup,
): TeamStrength {
  const average = (weight: (place: Place) => number) => {
    const total = full.reduce((sum, place) => sum + weight(place), 0);
    const reached = lineup.reduce((sum, place) => {
      const player = players.get(place.playerId);
      if (!player) return sum;
      // As in the full engine, where tired legs cost more than a tired head.
      const freshness = 0.84 + (0.16 * player.fitness) / 10_000;
      return sum + suitability(player, place.position) * freshness * weight(place);
    }, 0);
    return reached / total;
  };
  return { attack: average(attackWeight), defense: average(defenseWeight) };
}

export const teamStrength = ({ lineup, players }: MatchTeam): TeamStrength =>
  lineupStrength(lineup, new Map(players.map((player) => [player.personId, player])));

/**
 * The average goals of a side in 90 minutes, as measured in the full engine by the match lab. `home`
 * is the home advantage of the match for the home side, its opposite for the away side.
 */
export function goalRate({ attack }: TeamStrength, { defense }: TeamStrength, home: number) {
  const ratio = attack / Math.max(1, defense);
  return clamp(1.26 * ratio * ratio * ratio * (1 + 0.17 * home), 0.1, 7);
}
