import { z } from "zod";
import { instantSchema } from "./dates";
import { worldSchema } from "./entities";
import { careerIdSchema, entityIdSchemas } from "./ids";
import { receiptSchema } from "./protocol";
import { randomStateSchema } from "./random";

const versionedSourceSchema = z.strictObject({ id: z.string().min(1), version: z.string().min(1) });

/** Raise when the same commands would give a different career. */
export const engineVersion = 1;

/** Plain data only, so a career can be cloned, stored and compared as JSON. */
export const careerSchema = z.strictObject({
  schemaVersion: z.literal(1),
  engineVersion: z.int().positive(),
  id: careerIdSchema,
  // Normalized so that the same accented text gives the same world on every keyboard.
  seed: z.string().normalize().trim().min(1).max(64),
  database: versionedSourceSchema,
  packs: z.array(versionedSourceSchema),
  managerId: entityIdSchemas.person,
  clock: instantSchema,
  revision: z.int().nonnegative(),
  nextEntityNumber: z.int().positive(),
  nextEventSequence: z.int().positive(),
  /** State of each random stream already used, by name. */
  random: z.record(z.string(), randomStateSchema),
  /** Most recent accepted commands, oldest first. */
  receipts: z.array(receiptSchema),
  world: worldSchema,
});
export type Career = z.infer<typeof careerSchema>;
