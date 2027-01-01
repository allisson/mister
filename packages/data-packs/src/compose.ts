import { checkWorld, isKnownTimeZone, type World, worldSchema } from "@mister/core";
import { type Pack, type PackCollection, type PackProblem, packCollections } from "./pack";

export interface BaseDatabase {
  id: string;
  version: string;
  world: World;
}

export interface PackConflict {
  collection: PackCollection;
  id: string;
  field: string;
  /** What the earlier pack wanted. */
  lost: { packId: string; value: unknown };
  won: { packId: string; value: unknown };
}

export interface WorldChange {
  collection: keyof World;
  id: string;
  kind: "added" | "updated" | "removed";
  /** The fields that differ, for an updated entity. */
  fields: string[];
}

export type Composition =
  | {
      ok: true;
      world: World;
      /** In the order applied: dependencies first, then the order chosen by the user. */
      packs: { id: string; version: string }[];
      conflicts: PackConflict[];
      changes: WorldChange[];
    }
  | { ok: false; problems: PackProblem[] };

type Entity = Record<string, unknown>;
type Draft = Record<keyof World, Record<string, Entity>>;

/** Fields merged key by key. Any other value, arrays included, is replaced whole. */
const mergedFields = new Set(["facilities", "attributes", "hidden"]);
const personFields = new Set(["name", "birthDate", "nationalities", "photo"]);

/** Applies packs to a copy of the base. `packs` is in the user's order, and the last one wins. */
export function composeWorld(base: BaseDatabase, packs: readonly Pack[]): Composition {
  const ordered = orderPacks(base, packs);
  if (ordered.problems) return { ok: false, problems: ordered.problems };

  const draft = structuredClone(base.world) as unknown as Draft;
  const problems: PackProblem[] = [];
  const conflicts: PackConflict[] = [];
  const writers = new Map<string, { packId: string; value: unknown }>();
  const lastPack = new Map<string, string>();
  const rosterPacks = new Map<string, string>();

  function record(
    packId: string,
    collection: PackCollection,
    id: string,
    field: string,
    value: unknown,
  ) {
    const key = `${collection}/${id}/${field}`;
    const earlier = writers.get(key);
    if (earlier && JSON.stringify(earlier.value) !== JSON.stringify(value)) {
      conflicts.push({ collection, id, field, lost: earlier, won: { packId, value } });
    }
    writers.set(key, { packId, value });
    lastPack.set(`${collection}/${id}`, packId);
  }

  for (const pack of ordered.packs) {
    const packId = pack.manifest.id;
    for (const collection of packCollections) {
      for (const { id, ...fields } of pack[collection] ?? []) {
        lastPack.set(`${collection}/${id}`, packId);
        if (collection === "teams" && "squad" in fields && draft.teams[id]) {
          problems.push({ reason: "useReplaceRoster", packId, collection, id, field: "squad" });
          continue;
        }
        draft[collection][id] ??= collection === "players" ? { personId: id } : { id };
        if (collection === "players") draft.people[id] ??= { id };
        for (const [field, value] of Object.entries(fields)) {
          const isPersonal = collection === "players" && personFields.has(field);
          const entity = draft[isPersonal ? "people" : collection][id] as Entity;
          if (mergedFields.has(field)) {
            entity[field] = { ...(entity[field] as Entity | undefined), ...(value as Entity) };
            for (const [key, part] of Object.entries(value as Entity)) {
              record(packId, collection, id, `${field}.${key}`, part);
            }
          } else {
            entity[field] = value;
            record(packId, collection, id, field, value);
          }
        }
      }
    }
    for (const { teamId, squad } of pack.replaceRoster ?? []) {
      const team = draft.teams[teamId];
      if (!team) {
        problems.push({
          reason: "missingReference",
          packId,
          collection: "replaceRoster",
          id: teamId,
          field: "teamId",
          value: teamId,
        });
        continue;
      }
      team.squad = squad;
      record(packId, "teams", teamId, "squad", squad);
      rosterPacks.set(teamId, packId);
    }
  }
  if (problems.length > 0) return { ok: false, problems };

  const blame = (collection: string, id: string) => {
    // Packs describe a person and a player as one record.
    const place = collection === "people" ? "players" : collection;
    return { packId: lastPack.get(`${place}/${id}`), collection: place, id };
  };

  const parsed = worldSchema.safeParse(draft);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map(({ path }) => {
        const [collection, id, ...field] = path.map(String);
        const value = path.reduce<unknown>(
          (entity, key) => (entity as Entity)?.[String(key)],
          draft,
        );
        return {
          reason: value === undefined ? "missingField" : "invalidValue",
          ...blame(collection ?? "", id ?? ""),
          field: field.join("."),
        };
      }),
    };
  }
  const world = parsed.data;
  const broken = checkWorld(world);
  if (broken.length > 0) {
    return {
      ok: false,
      problems: broken.map(({ collection, id, ...problem }) => ({
        ...blame(collection, id),
        // The pack may have changed only the other team.
        ...(problem.otherId && !lastPack.has(`${collection}/${id}`)
          ? { packId: lastPack.get(`${collection}/${problem.otherId}`) }
          : {}),
        ...problem,
      })),
    };
  }

  const unknownZones = (["countries", "cities"] as const).flatMap((collection) =>
    Object.values(world[collection])
      .filter(({ timeZone }) => !isKnownTimeZone(timeZone))
      .map(({ id, timeZone }) => ({
        reason: "unknownTimeZone",
        ...blame(collection, id),
        field: "timeZone",
        value: timeZone,
      })),
  );
  if (unknownZones.length > 0) return { ok: false, problems: unknownZones };

  settleContracts(world, rosterPacks, (contractId) =>
    ["personId", "clubId"].map((field) => writers.get(`contracts/${contractId}/${field}`)?.packId),
  );
  const unsettled = checkContracts(world).map(({ collection, id, ...problem }) => ({
    ...blame(collection, id),
    ...problem,
  }));
  if (unsettled.length > 0) return { ok: false, problems: unsettled };

  return {
    ok: true,
    world,
    packs: ordered.packs.map(({ manifest: { id, version } }) => ({ id, version })),
    conflicts,
    changes: compareWorlds(base.world, world),
  };
}

function orderPacks(base: BaseDatabase, packs: readonly Pack[]) {
  const problems: PackProblem[] = [];
  const byId = new Map<string, Pack>();
  for (const pack of packs) {
    const { id, baseId } = pack.manifest;
    if (byId.has(id)) problems.push({ reason: "repeatedPack", packId: id });
    if (baseId !== base.id) problems.push({ reason: "wrongBase", packId: id, value: baseId });
    byId.set(id, pack);
  }

  const ordered = new Set<Pack>();
  const open = new Set<string>();
  function visit(pack: Pack) {
    if (ordered.has(pack)) return;
    const packId = pack.manifest.id;
    if (open.has(packId)) {
      problems.push({ reason: "dependencyCycle", packId });
      return;
    }
    open.add(packId);
    for (const { id, version } of pack.manifest.dependencies) {
      const dependency = byId.get(id);
      if (!dependency) problems.push({ reason: "missingDependency", packId, value: id });
      else if (isOlder(dependency.manifest.version, version)) {
        problems.push({ reason: "oldDependency", packId, value: `${id} ${version}` });
      } else visit(dependency);
    }
    open.delete(packId);
    ordered.add(pack);
  }
  for (const pack of packs) visit(pack);
  return problems.length > 0 ? { problems } : { packs: [...ordered] };
}

function isOlder(version: string, minimum: string): boolean {
  const a = version.split(".").map(Number);
  const b = minimum.split(".").map(Number);
  const different = a.findIndex((part, index) => part !== b[index]);
  return different >= 0 && (a[different] as number) < (b[different] as number);
}

/**
 * Ends the contracts of players who left a club whose roster was replaced. A contract written by
 * the same pack as the roster stays, and checkContracts reports the contradiction.
 */
function settleContracts(
  world: World,
  rosterPacks: Map<string, string>,
  writersOf: (contractId: string) => (string | undefined)[],
) {
  const replaced = new Map<string, Set<string>>();
  for (const [teamId, packId] of rosterPacks) {
    const clubId = Object.entries(world.teams).find(([id]) => id === teamId)?.[1].clubId as string;
    replaced.set(clubId, (replaced.get(clubId) ?? new Set()).add(packId));
  }
  const employed = employedPlayers(world);
  for (const [id, { personId, clubId }] of Object.entries(world.contracts)) {
    const packIds = replaced.get(clubId);
    if (!packIds || !Object.hasOwn(world.players, personId)) continue;
    if (employed.has(`${clubId}/${personId}`)) continue;
    if (writersOf(id).some((packId) => packId && packIds.has(packId))) continue;
    Reflect.deleteProperty(world.contracts, id);
  }
}

/** Every "club/player" pair found in the squads. */
function employedPlayers(world: World): Set<string> {
  return new Set(
    Object.values(world.teams).flatMap(({ clubId, squad }) => squad.map((id) => `${clubId}/${id}`)),
  );
}

/** A player in a squad has exactly one contract, with that club. Anyone else has none. */
function checkContracts(world: World) {
  const problems: {
    reason: string;
    collection: "teams" | "contracts";
    id: string;
    field: string;
    value: string;
  }[] = [];
  const employed = employedPlayers(world);
  const contracted = new Set<string>();
  const people = new Set<string>();
  for (const [id, { personId, clubId }] of Object.entries(world.contracts)) {
    if (!Object.hasOwn(world.players, personId)) continue;
    const problem = { collection: "contracts", id, field: "personId", value: personId } as const;
    if (people.has(personId)) problems.push({ reason: "repeatedContract", ...problem });
    else if (!employed.has(`${clubId}/${personId}`)) {
      problems.push({ reason: "contractWithoutTeam", ...problem });
    }
    people.add(personId);
    contracted.add(`${clubId}/${personId}`);
  }
  for (const [id, { clubId, squad }] of Object.entries(world.teams)) {
    for (const value of squad) {
      if (!contracted.has(`${clubId}/${value}`)) {
        problems.push({
          reason: "missingContract",
          collection: "teams",
          id,
          field: "squad",
          value,
        });
      }
    }
  }
  return problems;
}

/** What a preview shows. */
export function compareWorlds(before: World, after: World): WorldChange[] {
  const changes: WorldChange[] = [];
  for (const collection of Object.keys(before) as (keyof World)[]) {
    const old = before[collection] as Record<string, Entity>;
    const now = after[collection] as Record<string, Entity>;
    for (const id of new Set([...Object.keys(old), ...Object.keys(now)])) {
      const [a, b] = [old[id], now[id]];
      if (!a || !b) {
        changes.push({ collection, id, kind: a ? "removed" : "added", fields: [] });
        continue;
      }
      const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
        (field) => JSON.stringify(a[field]) !== JSON.stringify(b[field]),
      );
      if (fields.length > 0) changes.push({ collection, id, kind: "updated", fields });
    }
  }
  return changes;
}
