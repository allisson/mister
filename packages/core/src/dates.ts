import { z } from "zod";

/** A moment in the game world, in UTC milliseconds. */
export const instantSchema = z.int().brand<"Instant">();
export type Instant = z.infer<typeof instantSchema>;

/** A date without time or time zone, such as a birth date: 2027-01-31. Sorts as text. */
export const calendarDateSchema = z.iso.date().brand<"CalendarDate">();
export type CalendarDate = z.infer<typeof calendarDateSchema>;

/** IANA name, such as America/Sao_Paulo. */
export const timeZoneSchema = z.string().regex(/^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+)*$/);

// The game's own calendar, because docs/adr/0001 keeps the one of the device out.

const hour = 3_600_000;
const day = 24 * hour;

/** Hours from UTC of every zone the simulation knows. Brazil has had no daylight saving since 2019. */
const offsets: Record<string, number> = {
  "America/Noronha": -2,
  "America/Araguaina": -3,
  "America/Bahia": -3,
  "America/Belem": -3,
  "America/Fortaleza": -3,
  "America/Maceio": -3,
  "America/Recife": -3,
  "America/Santarem": -3,
  "America/Sao_Paulo": -3,
  "America/Boa_Vista": -4,
  "America/Campo_Grande": -4,
  "America/Cuiaba": -4,
  "America/Manaus": -4,
  "America/Porto_Velho": -4,
  "America/Eirunepe": -5,
  "America/Rio_Branco": -5,
};

export function isKnownTimeZone(timeZone: string): boolean {
  return Object.hasOwn(offsets, timeZone);
}

function offset(timeZone: string): number {
  const hours = isKnownTimeZone(timeZone) ? offsets[timeZone] : undefined;
  if (hours === undefined) throw new RangeError(`Unknown time zone ${timeZone}`);
  return hours * hour;
}

/** Days since 1970-01-01 in the proleptic Gregorian calendar. */
export function dayNumber(date: CalendarDate): number {
  const [year = 0, month = 0, dayOfMonth = 0] = date.split("-").map(Number);
  // Counts years from March, so that the leap day is the last one.
  const y = month > 2 ? year : year - 1;
  const dayOfYear = Math.floor((153 * ((month + 9) % 12) + 2) / 5) + dayOfMonth - 1;
  return (
    y * 365 + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + dayOfYear - 719468
  );
}

/** The inverse of `dayNumber`. */
export function dateOfDay(number: number): CalendarDate {
  const days = number + 719468;
  const era = Math.floor(days / 146097);
  const dayOfEra = days - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365,
  );
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const fromMarch = Math.floor((5 * dayOfYear + 2) / 153);
  const month = fromMarch < 10 ? fromMarch + 3 : fromMarch - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  const text = (value: number, length: number) => String(value).padStart(length, "0");
  const dayOfMonth = dayOfYear - Math.floor((153 * fromMarch + 2) / 5) + 1;
  return calendarDateSchema.parse(`${text(year, 4)}-${text(month, 2)}-${text(dayOfMonth, 2)}`);
}

/** The local day of a moment, as in `dayNumber`. */
export function localDay(instant: Instant, timeZone: string): number {
  return Math.floor((instant + offset(timeZone)) / day);
}

/** A time such as 16:00 on a local day. */
export function localInstant(dayNumber: number, time: string, timeZone: string): Instant {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return instantSchema.parse(dayNumber * day + hours * hour + minutes * 60_000 - offset(timeZone));
}

/** 9:00 in the zone, when a day of the game starts. */
export function morning(dayNumber: number, timeZone: string): Instant {
  return localInstant(dayNumber, "09:00", timeZone);
}
