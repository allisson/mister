import type { World } from "@mister/core";

/** Clubs that can be managed are the ones with a senior team. */
export function seniorTeam(world: World, clubId: string) {
  return Object.values(world.teams).find(
    (team) => team.clubId === clubId && team.category === "senior",
  );
}
