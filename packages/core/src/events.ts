import { z } from "zod";
import { instantSchema } from "./dates";

/** Something that happened in the game world. Match events are a separate stream. */
export const worldEventSchema = z.strictObject({
  sequence: z.int().positive(),
  at: instantSchema,
  type: z.string().min(1),
  payload: z.json(),
});
export type WorldEvent = z.infer<typeof worldEventSchema>;
