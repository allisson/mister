import { benchLimit, type FormationName, type Player, positionOf, slotsOf } from "@mister/core";
import type { MatchTeam, Place } from "./model";
import { readiness, suitability } from "./substitutions";

/** The places of a formation as they come, before the manager moves them. */
export const placesOf = (formation: FormationName): Place[] =>
  slotsOf(formation).map(({ x, y }, slot) => ({ position: positionOf({ x, y }, slot), x, y }));
const defaultFormation = placesOf("4-4-2");

/**
 * Picks who plays in each place, and the bench. The best pair of player and place goes first, so a
 * player who does well in two places takes the one where he is ahead of the others.
 */
export function pickPlayers(squad: readonly Player[], formation: readonly Place[]) {
  const starters: (Player | undefined)[] = formation.map(() => undefined);
  const open = formation.map(({ position }, slot) => ({ position, slot }));
  const players = [...squad];
  while (open.length > 0 && players.length > 0) {
    let best = { value: -1, place: 0, player: 0 };
    open.forEach(({ position }, place) => {
      players.forEach((found, player) => {
        // The goalkeeper is chosen before anyone else can take a goalkeeper out of goal.
        const value =
          suitability(found, position) * readiness(found) +
          (position === "goalkeeper" ? 10_000 : 0);
        if (value > best.value) best = { value, place, player };
      });
    });
    const [place] = open.splice(best.place, 1);
    const [player] = players.splice(best.player, 1);
    if (place) starters[place.slot] = player;
  }
  const strength = (player: Player) =>
    Math.max(
      ...formation
        .filter(({ position }) => position !== "goalkeeper")
        .map(({ position }) => suitability(player, position) * readiness(player)),
    );
  const keepers = players
    .filter((player) => player.positions.goalkeeper)
    .sort((a, b) => suitability(b, "goalkeeper") - suitability(a, "goalkeeper"));
  const outfield = players
    .filter((player) => !player.positions.goalkeeper)
    .sort((a, b) => strength(b) - strength(a));
  return { starters, bench: [...keepers.slice(0, 1), ...outfield].slice(0, benchLimit) };
}

/** The order of a lineup decides the order of the draws of a match. */
export const sortLineup = (lineup: MatchTeam["lineup"]) =>
  lineup.sort((a, b) => a.x - b.x || a.y - b.y);

/** The best team of a squad. */
export function chooseTeam(
  squad: readonly Player[],
  automaticSubstitutions = true,
  formation: readonly Place[] = defaultFormation,
): MatchTeam {
  const { starters, bench } = pickPlayers(squad, formation);
  const lineup = formation.flatMap((place, slot) => {
    const player = starters[slot];
    return player ? [{ ...place, playerId: player.personId }] : [];
  });
  return {
    players: [...squad],
    lineup: sortLineup(lineup),
    bench: bench.map((player) => player.personId),
    automaticSubstitutions,
  };
}
