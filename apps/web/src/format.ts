import type { useTranslation } from "@mister/ui";

type Translate = ReturnType<typeof useTranslation>["t"];

const locale = "pt-BR";

/** The local calendar date of a moment in the game world, such as 2027-01-31. */
export function localDate(clock: number, timeZone: string): string {
  // Swedish writes dates as ISO 8601 does.
  return new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format(clock);
}

/** 1 jan 2027 */
export function shortDate(clock: number, timeZone: string): string {
  const format = new Intl.DateTimeFormat(locale, {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const parts = format.formatToParts(clock);
  const part = (type: string) => parts.find((part) => part.type === type)?.value.replace(".", "");
  return [part("day"), part("month"), part("year")].join(" ");
}

/** sexta-feira, 1 de janeiro de 2027 */
export function longDate(clock: number, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, dateStyle: "full" }).format(clock);
}

/** Dezembro de 2027 */
export function monthName(clock: number, timeZone: string): string {
  const format = { timeZone, month: "long", year: "numeric" } as const;
  const name = new Intl.DateTimeFormat(locale, format).format(clock);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function dayOfMonth(clock: number, timeZone: string): number {
  return Number(localDate(clock, timeZone).slice(8));
}

/** sex */
export function weekday(clock: number, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: "short" })
    .format(clock)
    .replace(".", "");
}

/** 16:00 */
export function timeOfDay(clock: number, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, timeStyle: "short" }).format(clock);
}

/** 03-13 becomes 13 mar. */
export function monthDay(value: string): string {
  return shortDate(Date.parse(`2027-${value}T12:00Z`), "UTC").replace(/ \d+$/, "");
}

/** sáb, 13 mar */
export function matchDate(clock: number, timeZone: string): string {
  return `${weekday(clock, timeZone)}, ${shortDate(clock, timeZone).replace(/ \d+$/, "")}`;
}

/** Sábado, 13 mar */
export function matchDay(clock: number, timeZone: string): string {
  const day = new Intl.DateTimeFormat(locale, { timeZone, weekday: "long" }).format(clock);
  const name = day.charAt(0).toUpperCase() + day.slice(1).replace("-feira", "");
  return `${name}, ${shortDate(clock, timeZone).replace(/ \d+$/, "")}`;
}

/** The name of a club without what most names end with, for tables and scores. */
export function shortName(name: string): string {
  return name.replace(/ ((Futebol|Esporte|Atlético) Clube|Futebol|Esportes?)$/, "");
}

/** The calendar date some days after another. */
export function daysAfter(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}

/** 2029-12-31 becomes 31/12/2029. */
export function calendarDate(date: string): string {
  return date.split("-").reverse().join("/");
}

/** Full years on `today`. Both are calendar dates. */
export function ageOn(today: string, birthDate: string): number {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

/** Money of the game, without cents. */
export function money({ amount, currency }: { amount: number; currency: string }): string {
  const format = { style: "currency", currency, maximumFractionDigits: 0 } as const;
  return new Intl.NumberFormat(locale, format).format(amount / 100);
}

/** R$ 250 mil, or R$ 1,2 mi. Up to one decimal place. */
export function shortMoney({ amount, currency }: { amount: number; currency: string }): string {
  const value = Math.abs(amount) / 100;
  const [divided, unit] =
    value >= 999_950
      ? [value / 1e6, "\u00a0mi"]
      : value >= 1000
        ? [value / 1000, "\u00a0mil"]
        : [value, ""];
  const format = {
    style: "currency",
    currency,
    maximumFractionDigits: divided < 100 ? 1 : 0,
    minimumFractionDigits: 0,
  };
  const text = new Intl.NumberFormat(locale, format as Intl.NumberFormatOptions).format(divided);
  return `${amount < 0 ? "−\u00a0" : ""}${text}${unit}`;
}

export function number(value: number): string {
  return new Intl.NumberFormat(locale).format(value);
}

/** 5,2 milhões */
export function roundNumber(value: number): string {
  const format = { notation: "compact", compactDisplay: "long", maximumFractionDigits: 1 } as const;
  return new Intl.NumberFormat(locale, format).format(value);
}

export function fileSize(bytes: number): string {
  const [value, unit] =
    bytes >= 1e9 ? [bytes / 1e9, "GB"] : bytes >= 1e6 ? [bytes / 1e6, "MB"] : [bytes / 1e3, "KB"];
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}

/** When something was saved, by the clock of the device. */
export function savedTime(t: Translate, savedAt: number, now = Date.now()): string {
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(savedAt);
  const days = Math.round((day(now) - day(savedAt)) / 86_400_000);
  if (days === 0) return t("time.today", { time });
  if (days === 1) return t("time.yesterday", { time });
  return `${new Intl.DateTimeFormat(locale, { dateStyle: "short" }).format(savedAt)}, ${time}`;
}

/** Ignores case and accents, so that "joao" finds "João". */
export function matches(text: string, search: string): boolean {
  const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return plain(text).includes(plain(search.trim()));
}

export function download(file: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // The browser still needs the address for a moment after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
