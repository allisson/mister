import { z } from "zod";

/** A moment in the game world, in UTC milliseconds. */
export const instantSchema = z.int().brand<"Instant">();
export type Instant = z.infer<typeof instantSchema>;

/** A date without time or time zone, such as a birth date: 2027-01-31. Sorts as text. */
export const calendarDateSchema = z.iso.date().brand<"CalendarDate">();
export type CalendarDate = z.infer<typeof calendarDateSchema>;

/** IANA name, such as America/Sao_Paulo. */
export const timeZoneSchema = z.string().regex(/^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+)*$/);
