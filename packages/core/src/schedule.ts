import { z } from "zod";
import {
  calendarDateSchema,
  dateOfDay,
  dayNumber,
  type Instant,
  instantSchema,
  localDay,
  morning,
} from "./dates";
import { entityIdSchemas } from "./ids";
import { moneySchema } from "./money";

/** Something the world will do at a moment. The type decides what, and who goes first in a tie. */
export const scheduledEventSchema = z.strictObject({
  /** Breaks ties, so the event created first goes first. */
  id: z.int().positive(),
  at: instantSchema,
  type: z.string().min(1),
});
export type ScheduledEvent = z.infer<typeof scheduledEventSchema>;

/** Older messages leave when there are more. */
export const messageLimit = 200;

/** A notice to the manager. The interface writes the text from the type. */
export const messageSchema = z.strictObject({
  id: z.int().positive(),
  at: instantSchema,
  type: z.string().min(1),
  /** The people it is about. */
  personIds: z.array(entityIdSchemas.person),
  /** The edition it is about. */
  editionId: entityIdSchemas.edition.optional(),
  /** The negotiation it is about, as it was then. */
  deal: z
    .strictObject({
      id: z.int().positive(),
      /** The other club, when there is one. */
      clubId: entityIdSchemas.club.optional(),
      amount: moneySchema.optional(),
    })
    .optional(),
  read: z.boolean(),
});
export type Message = z.infer<typeof messageSchema>;

/** Month and day of what happens every year. */
const yearly = {
  contractsEnding: "12-01",
  contractsRenewed: "12-31",
  newYear: "01-01",
  contractsHalfway: "07-01",
};
export type YearlyEvent = keyof typeof yearly;

/** The next time it happens, always on a later day than `clock`. */
export function nextYearly(type: YearlyEvent, clock: Instant, timeZone: string): Instant {
  const today = localDay(clock, timeZone);
  const year = Number(dateOfDay(today).slice(0, 4));
  const inYear = (year: number) => dayNumber(calendarDateSchema.parse(`${year}-${yearly[type]}`));
  const day = inYear(year);
  return morning(day > today ? day : inYear(year + 1), timeZone);
}

/** The queue of a career that has none yet. The IDs start at `firstId`. */
export function firstEvents(clock: Instant, timeZone: string, firstId: number): ScheduledEvent[] {
  const events = (Object.keys(yearly) as YearlyEvent[]).map((type) => ({
    at: nextYearly(type, clock, timeZone),
    type: type as string,
  }));
  events.push({ at: morning(localDay(clock, timeZone) + 1, timeZone), type: "market" });
  return events.map((event, index) => ({ id: firstId + index, ...event }));
}
