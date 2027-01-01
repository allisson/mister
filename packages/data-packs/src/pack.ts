import {
  citySchema,
  clubSchema,
  contractSchema,
  countrySchema,
  databaseIdSchema,
  personSchema,
  playerSchema,
  regionSchema,
  stadiumSchema,
  teamSchema,
} from "@mister/core";
import { z } from "zod";

const packIdSchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+([.-][a-z0-9]+)*$/);
const versionSchema = z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/);

const manifestSchema = z.strictObject({
  id: packIdSchema,
  version: versionSchema,
  /** Shown to the user instead of the ID. */
  name: z.string().trim().min(1).max(60).optional(),
  schemaVersion: z.literal(1),
  baseId: z.string().min(1).max(64),
  /** `version` is the lowest one accepted. */
  dependencies: z.array(z.strictObject({ id: packIdSchema, version: versionSchema })),
});

/** An entity where only the ID is required. Composition checks that new entities are complete. */
function patch<Shape extends z.core.$ZodShape>(shape: Shape) {
  return z.array(z.strictObject(shape).partial().extend({ id: databaseIdSchema }));
}

const image = z.string().startsWith("assets/");
const { personId: _, attributes, hidden, ...playerShape } = playerSchema.shape;

export const collectionSchemas = {
  countries: patch(countrySchema.shape),
  regions: patch(regionSchema.shape),
  cities: patch(citySchema.shape),
  stadiums: patch(stadiumSchema.shape),
  clubs: patch({
    ...clubSchema.shape,
    badge: image,
    facilities: clubSchema.shape.facilities.partial(),
  }),
  teams: patch(teamSchema.shape),
  /** A person and the player's football side in one record. */
  players: patch({
    ...personSchema.shape,
    ...playerShape,
    photo: image,
    attributes: z.partialRecord(attributes.keyType, attributes.valueType),
    hidden: z.partialRecord(hidden.keyType, hidden.valueType),
  }),
  contracts: patch(contractSchema.shape),
};
export type PackCollection = keyof typeof collectionSchemas;
export const packCollections = Object.keys(collectionSchemas) as PackCollection[];

export const packSchema = z.strictObject({
  manifest: manifestSchema,
  ...z.strictObject(collectionSchemas).partial().shape,
  /** Gives a team its whole squad, and settles the contracts of whoever leaves. */
  replaceRoster: z
    .array(z.strictObject({ teamId: databaseIdSchema, squad: teamSchema.shape.squad }))
    .optional(),
});
/** Once read, `badge` and `photo` hold asset IDs instead of paths. */
export type Pack = z.infer<typeof packSchema>;

/** Collections planned for packs whose entities do not exist in the game yet. */
export const futureCollections = [
  "staff",
  "competitions",
  "rules",
  "history",
  "rivalries",
  "finances",
  "namePools",
];

/** `reason` is a code that the interface translates. */
export interface PackProblem {
  reason: string;
  packId?: string | undefined;
  file?: string | undefined;
  collection?: string | undefined;
  id?: string | undefined;
  /** A path such as "facilities.training". */
  field?: string | undefined;
  value?: string | undefined;
  otherId?: string | undefined;
}
