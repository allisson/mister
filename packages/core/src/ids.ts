import { z } from "zod";

// Uppercase only, so an ID can never be a property every object has, such as "constructor".
// "career:" marks entities created during a career. Packs must use databaseIdSchema.
const entityId = z
  .string()
  .max(64)
  .regex(/^(career:)?[A-Z0-9]+(-[A-Z0-9]+)*$/);

export const databaseIdSchema = z
  .string()
  .max(64)
  .regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/);

export const entityIdSchemas = {
  country: entityId.brand<"CountryId">(),
  region: entityId.brand<"RegionId">(),
  city: entityId.brand<"CityId">(),
  stadium: entityId.brand<"StadiumId">(),
  club: entityId.brand<"ClubId">(),
  team: entityId.brand<"TeamId">(),
  person: entityId.brand<"PersonId">(),
  contract: entityId.brand<"ContractId">(),
  registration: entityId.brand<"RegistrationId">(),
  competition: entityId.brand<"CompetitionId">(),
  edition: entityId.brand<"EditionId">(),
  match: entityId.brand<"MatchId">(),
};

export type EntityKind = keyof typeof entityIdSchemas;
export type EntityId<K extends EntityKind> = z.infer<(typeof entityIdSchemas)[K]>;

export const careerIdSchema = z.uuid().brand<"CareerId">();
export type CareerId = z.infer<typeof careerIdSchema>;

export const commandIdSchema = z.uuid().brand<"CommandId">();
export type CommandId = z.infer<typeof commandIdSchema>;

/** ID for an entity created during a career, from the career's own counter. */
export function careerEntityId<K extends EntityKind>(kind: K, counter: number): EntityId<K> {
  return entityIdSchemas[kind].parse(`career:${kind.toUpperCase()}-${counter}`) as EntityId<K>;
}

/** SHA-256 of an image's bytes, in hexadecimal. The same image always has the same ID. */
export const assetIdSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .brand<"AssetId">();
export type AssetId = z.infer<typeof assetIdSchema>;
