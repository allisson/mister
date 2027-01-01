import type { World } from "./entities";

export type WorldProblem = {
  collection: keyof World;
  id: string;
  field: string;
  reason: "missingReference" | "keyMismatch" | "repeatedPlayer";
  /** The ID that is missing, different from its key or repeated. */
  value: string;
  /** For a repeated player, the other team that has the player. */
  otherId?: string;
};

/** Finds what worldSchema cannot see: IDs that do not match each other across collections. */
export function checkWorld(world: World): WorldProblem[] {
  const problems: WorldProblem[] = [];

  function check<K extends keyof World>(
    collection: K,
    idField: string & keyof World[K][keyof World[K]],
    references: (entity: World[K][keyof World[K]]) => [string, keyof World, string][],
  ) {
    for (const [id, entity] of Object.entries(world[collection])) {
      const ownId = String(entity[idField]);
      if (ownId !== id) {
        problems.push({ collection, id, field: idField, reason: "keyMismatch", value: ownId });
      }
      for (const [field, target, value] of references(entity)) {
        if (!Object.hasOwn(world[target], value)) {
          problems.push({ collection, id, field, reason: "missingReference", value });
        }
      }
    }
  }

  check("countries", "id", () => []);
  check("regions", "id", (region) => [["countryId", "countries", region.countryId]]);
  check("cities", "id", (city) => [["regionId", "regions", city.regionId]]);
  check("stadiums", "id", (stadium) => [["cityId", "cities", stadium.cityId]]);
  check("clubs", "id", (club) => [
    ["cityId", "cities", club.cityId],
    ["stadiumId", "stadiums", club.stadiumId],
    ...club.rivalIds.map((id): [string, keyof World, string] => ["rivalIds", "clubs", id]),
  ]);
  check("teams", "id", (team) => [
    ["clubId", "clubs", team.clubId],
    ...team.squad.map((id): [string, keyof World, string] => ["squad", "players", id]),
  ]);
  check("people", "id", (person) =>
    person.nationalities.map((id) => ["nationalities", "countries", id]),
  );
  check("players", "personId", (player) => [["personId", "people", player.personId]]);
  check("contracts", "id", (contract) => [
    ["personId", "people", contract.personId],
    ["clubId", "clubs", contract.clubId],
  ]);

  const seen = new Map<string, string>();
  for (const [id, team] of Object.entries(world.teams)) {
    for (const player of team.squad) {
      const otherId = seen.get(player);
      if (otherId !== undefined) {
        problems.push({
          collection: "teams",
          id,
          field: "squad",
          reason: "repeatedPlayer",
          value: player,
          otherId,
        });
      }
      seen.set(player, id);
    }
  }
  return problems;
}
