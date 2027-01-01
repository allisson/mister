import type { Player } from "@mister/core";
import type { MatchTeam, Place } from "./model";
import { suitability } from "./substitutions";

const goalkeeper: Place = { position: "goalkeeper", x: 0, y: 0.5 };
const fourFourTwo: readonly Place[] = [
  goalkeeper,
  { position: "leftBack", x: 0.24, y: 0.1 },
  { position: "centerBack", x: 0.2, y: 0.36 },
  { position: "centerBack", x: 0.2, y: 0.64 },
  { position: "rightBack", x: 0.24, y: 0.9 },
  { position: "leftMidfield", x: 0.54, y: 0.1 },
  { position: "centralMidfield", x: 0.46, y: 0.37 },
  { position: "centralMidfield", x: 0.46, y: 0.63 },
  { position: "rightMidfield", x: 0.54, y: 0.9 },
  { position: "striker", x: 0.8, y: 0.38 },
  { position: "striker", x: 0.8, y: 0.62 },
];
export const formations = {
  "4-4-2": fourFourTwo,
  "4-3-3": [
    goalkeeper,
    { position: "leftBack", x: 0.24, y: 0.1 },
    { position: "centerBack", x: 0.2, y: 0.36 },
    { position: "centerBack", x: 0.2, y: 0.64 },
    { position: "rightBack", x: 0.24, y: 0.9 },
    { position: "defensiveMidfield", x: 0.38, y: 0.5 },
    { position: "centralMidfield", x: 0.5, y: 0.3 },
    { position: "centralMidfield", x: 0.5, y: 0.7 },
    { position: "leftWing", x: 0.74, y: 0.12 },
    { position: "striker", x: 0.82, y: 0.5 },
    { position: "rightWing", x: 0.74, y: 0.88 },
  ],
  "5-3-2": [
    goalkeeper,
    { position: "leftBack", x: 0.4, y: 0.08 },
    { position: "centerBack", x: 0.2, y: 0.28 },
    { position: "centerBack", x: 0.18, y: 0.5 },
    { position: "centerBack", x: 0.2, y: 0.72 },
    { position: "rightBack", x: 0.4, y: 0.92 },
    { position: "centralMidfield", x: 0.54, y: 0.28 },
    { position: "centralMidfield", x: 0.44, y: 0.5 },
    { position: "centralMidfield", x: 0.54, y: 0.72 },
    { position: "striker", x: 0.8, y: 0.38 },
    { position: "striker", x: 0.8, y: 0.62 },
  ],
} satisfies Record<string, readonly Place[]>;
/** Until the user can choose a formation. */
export const defaultFormation = formations["4-4-2"];
const benchSize = 12;

/**
 * Picks the eleven and the bench of a squad. The best pair of player and place goes first, so a
 * player who does well in two places takes the one where he is ahead of the others.
 */
export function chooseTeam(
  squad: readonly Player[],
  automaticSubstitutions = true,
  formation = defaultFormation,
): MatchTeam {
  const places = [...formation];
  const players = [...squad];
  const lineup: MatchTeam["lineup"] = [];
  while (places.length > 0 && players.length > 0) {
    let best = { value: -1, place: 0, player: 0 };
    places.forEach(({ position }, place) => {
      players.forEach((found, player) => {
        // The goalkeeper is chosen before anyone else can take a goalkeeper out of goal.
        const value = suitability(found, position) + (position === "goalkeeper" ? 10_000 : 0);
        if (value > best.value) best = { value, place, player };
      });
    });
    const [place] = places.splice(best.place, 1);
    const [player] = players.splice(best.player, 1);
    if (place && player) lineup.push({ ...place, playerId: player.personId });
  }
  lineup.sort((a, b) => a.x - b.x || a.y - b.y);
  const strength = (player: Player) =>
    Math.max(
      ...formation
        .filter(({ position }) => position !== "goalkeeper")
        .map(({ position }) => suitability(player, position)),
    );
  const keepers = players
    .filter((player) => player.positions.goalkeeper)
    .sort((a, b) => suitability(b, "goalkeeper") - suitability(a, "goalkeeper"));
  const outfield = players
    .filter((player) => !player.positions.goalkeeper)
    .sort((a, b) => strength(b) - strength(a));
  const bench = [...keepers.slice(0, 1), ...outfield].slice(0, benchSize);
  return {
    players: [...squad],
    lineup,
    bench: bench.map((player) => player.personId),
    automaticSubstitutions,
  };
}
