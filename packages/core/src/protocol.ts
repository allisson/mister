import { z } from "zod";
import { worldEventSchema } from "./events";
import { careerIdSchema, commandIdSchema } from "./ids";

/** Message from the interface. Each command type validates its own payload. */
export const commandSchema = z.strictObject({
  commandId: commandIdSchema,
  careerId: careerIdSchema,
  expectedRevision: z.int().nonnegative(),
  type: z.string().min(1).max(64),
  payload: z.json(),
});
export type Command = z.infer<typeof commandSchema>;

/** Tells the interface which entity to query again. */
export const changeSchema = z.strictObject({ entity: z.string().min(1), id: z.string().min(1) });
export type Change = z.infer<typeof changeSchema>;

export const acceptedSchema = z.strictObject({
  status: z.literal("accepted"),
  commandId: commandIdSchema,
  revision: z.int().positive(),
  events: z.array(worldEventSchema),
  changes: z.array(changeSchema),
});
export type Accepted = z.infer<typeof acceptedSchema>;

/** Kept by the career so that a retry gets the original response. */
export const receiptSchema = z.strictObject({
  /** JSON of the accepted command, after validation. */
  command: z.string(),
  response: acceptedSchema,
});
export type Receipt = z.infer<typeof receiptSchema>;

/** `reason` is a code that the interface translates. `field` is a path such as "payload.days". */
export const commandErrorSchema = z.strictObject({
  reason: z.string().min(1),
  field: z.string().optional(),
});
export type CommandError = z.infer<typeof commandErrorSchema>;

export const rejectedSchema = z.strictObject({
  status: z.literal("rejected"),
  /** Null when the message was too malformed to carry one. */
  commandId: commandIdSchema.nullable(),
  /** The career's current revision, which a stale interface needs in order to recover. */
  revision: z.int().nonnegative(),
  error: commandErrorSchema,
});
export type Rejected = z.infer<typeof rejectedSchema>;

export type CommandResponse = Accepted | Rejected;
