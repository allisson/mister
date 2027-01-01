import {
  createRandomState,
  type Edition,
  type EditionMatch,
  nextFraction,
  type Position,
  playerAbility,
  type RandomState,
  type World,
} from "@mister/core";
import { seniorTeam } from "./teams";

/**
 * Average ability of the best goalkeeper and the ten best outfield players, each in the best
 * position. A place that nobody can fill counts as zero, so a short squad plays weaker.
 */
function teamStrength(world: World, clubId: string): number {
  const goalkeepers: number[] = [];
  const outfield: number[] = [];
  for (const id of seniorTeam(world, clubId)?.squad ?? []) {
    const player = world.players[id];
    if (!player) continue;
    let best = 0;
    for (const [name, rating] of Object.entries(player.positions)) {
      const position = name as Position;
      const ability = (playerAbility(player.attributes, position) * rating) / 2000;
      if (position === "goalkeeper") goalkeepers.push(ability);
      else best = Math.max(best, ability);
    }
    outfield.push(best);
  }
  const eleven = [Math.max(0, ...goalkeepers), ...outfield.sort((a, b) => b - a).slice(0, 10)];
  return eleven.reduce((total, ability) => total + ability, 0) / 11;
}

/** One chance a minute. `average` is the expected number of goals. */
function drawGoals(random: RandomState, average: number): number {
  let goals = 0;
  for (let minute = 0; minute < 90; minute++) if (nextFraction(random) * 90 < average) goals++;
  return goals;
}

/**
 * The score of a match, from its own random stream, so that no other match can change it.
 * shortcut: only goals, drawn from the strength of the squads, until the engine of phase 12.
 */
export function provisionalScore(
  world: World,
  seed: string,
  { id }: Pick<Edition, "id">,
  { matchday, homeId, awayId }: EditionMatch,
) {
  const random = createRandomState(seed, `match:${id}:${matchday}:${homeId}`);
  // Chosen for about 2.5 goals a match, with the home club winning a little under half.
  const advantage = (teamStrength(world, homeId) - teamStrength(world, awayId)) / 500;
  return {
    home: drawGoals(random, Math.max(0.25, 1.45 + advantage)),
    away: drawGoals(random, Math.max(0.25, 1.05 - advantage)),
  };
}
