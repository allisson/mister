import type { EntityId, Player, World } from "@mister/core";

type PersonId = EntityId<"person">;

/** 10,000 is a whole player. */
export const fullFitness = 10_000;

/** An injury leaves a player no fitter than this. How long one lasts comes in phase 16. */
export const injuredFitness = { minor: 6000, serious: 2500 };

/** What a night gives back: a week is enough for most after a whole match, and three days are not. */
const recoveryOf = ({ attributes }: Player) => 250 + Math.floor((attributes.recovery * 3) / 20);

export const fitnessAfter = (player: Player, fitness: number, days: number) =>
  Math.min(fullFitness, fitness + days * recoveryOf(player));

/** What some minutes cost, close to what the full engine takes in a whole match. */
export const effortOf = ({ attributes }: Player, minutes: number) =>
  Math.floor(((4000 - 1.2 * attributes.stamina) * Math.min(95, minutes)) / 95);

/** Everyone after one more night. */
export function recover(world: World): World {
  let isSame = true;
  const players = Object.fromEntries(
    Object.entries(world.players).map(([id, player]) => {
      if (player.fitness === fullFitness) return [id, player];
      isSame = false;
      return [id, { ...player, fitness: fitnessAfter(player, player.fitness, 1) }];
    }),
  );
  return isSame ? world : { ...world, players };
}

export function withFitness(world: World, changes: ReadonlyMap<PersonId, number>): World {
  if (changes.size === 0) return world;
  const players = { ...world.players };
  for (const [id, value] of changes) {
    const player = players[id];
    const fitness = Math.max(0, Math.min(fullFitness, Math.round(value)));
    if (player) players[id] = { ...player, fitness };
  }
  return { ...world, players };
}
