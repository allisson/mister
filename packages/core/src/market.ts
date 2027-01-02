import { z } from "zod";
import { playerAbility } from "./ability";
import { type CalendarDate, calendarDateSchema, dateOfDay, instantSchema } from "./dates";
import { type Player, type Position, squadRoleSchema } from "./entities";
import { entityIdSchemas as ids } from "./ids";
import { currencySchema, moneySchema } from "./money";

/** In minor units of the currency of the deal. */
const amount = z.int().nonnegative();

export const longestContract = 5;

/** What a club offers a player. */
export const termsSchema = z.strictObject({
  monthlyWage: z.int().positive(),
  years: z.int().min(1).max(longestContract),
  /** Paid once, when the contract is signed. */
  signingFee: amount,
  role: squadRoleSchema,
  /** Whoever pays it does not need the club to agree. */
  releaseClause: z.int().positive(),
});
export type Terms = z.infer<typeof termsSchema>;

/**
 * The last day of a contract signed on a date. A renewal counts from the end of the contract that it
 * extends, and one signed in the last three months of a year from the next. No contract goes beyond
 * the longest one from now.
 */
export function contractEnd(date: CalendarDate, years: number, extended?: string): CalendarDate {
  const year = Number(date.slice(0, 4));
  const first = extended
    ? Number(extended.slice(0, 4)) + 1
    : date.slice(5) < "10"
      ? year
      : year + 1;
  const last = first + years - 1;
  return calendarDateSchema.parse(`${Math.min(last, year + longestContract - 1)}-12-31`);
}

const openStates = [
  /** The buyer made an offer, and the seller has to answer. */
  "offered",
  /** The seller asked for more, and the buyer has to answer. */
  "countered",
  /** The clubs agree, and the buyer has to send the terms to the player. */
  "agreed",
  /** The player has to answer. */
  "terms",
  /** The player asked for more, and the club has to answer. */
  "termsCountered",
  /** Everything is settled, and the player moves when the window opens. */
  "window",
] as const;
const closedStates = ["completed", "rejected", "expired", "canceled"] as const;

/** One negotiation, from the first offer to its end. */
export const dealSchema = z.strictObject({
  id: z.int().positive(),
  kind: z.enum(["transfer", "free", "renewal"]),
  state: z.enum([...openStates, ...closedStates]),
  personId: ids.person,
  /** Null for a free player. */
  fromId: ids.club.nullable(),
  toId: ids.club,
  currency: currencySchema,
  /** The last offer of the buyer. */
  fee: amount,
  /** The last price of the seller. */
  ask: amount.nullable(),
  terms: termsSchema.nullable(),
  /** The wage that the player asked for. */
  wantedWage: amount.nullable(),
  /** How many times the other side asked for more in the talk under way. */
  rounds: z.int().nonnegative(),
  /** What the club that the game runs really accepts. Never leaves the simulation. */
  limit: amount,
  /** How demanding the player is today, in hundredths. Never leaves the simulation. */
  mood: z.int(),
  /** When the other side answers or, when it waits for the manager, when it expires. */
  due: instantSchema,
  /** What was said, oldest first. */
  talk: z.array(
    z.strictObject({
      at: instantSchema,
      by: z.enum(["buyer", "seller", "player"]),
      about: z.enum(["fee", "wage"]),
      amount,
    }),
  ),
});
export type Deal = z.infer<typeof dealSchema>;

export const isOpenDeal = ({ state }: Pick<Deal, "state">) =>
  (openStates as readonly string[]).includes(state);

export const marketSchema = z.strictObject({
  /** Oldest first. The ones that ended leave after a while. */
  deals: z.array(dealSchema),
  /** The players that the manager follows, in the order they were added. */
  watched: z.array(ids.person),
  /** What the manager told the other clubs about the squad. */
  marks: z.record(ids.person, z.enum(["forSale", "untouchable"])),
  /** Whether the assistant renews the contracts that reach their end. */
  assistantRenews: z.boolean(),
  /** The most each club can pay in wages per month. Changes once a year. */
  wageCeilings: z.record(ids.club, moneySchema),
});
export type Market = z.infer<typeof marketSchema>;

/** When players can change clubs, by month and day, the last day included. */
export const transferWindows = [
  { from: "01-04", until: "03-02" },
  { from: "07-19", until: "09-10" },
] as const;

export function isWindowOpen(date: CalendarDate): boolean {
  const day = date.slice(5);
  return transferWindows.some(({ from, until }) => from <= day && day <= until);
}

/** The first day from `day` on with an open window. */
export function nextWindow(day: number): number {
  let next = day;
  while (!isWindowOpen(dateOfDay(next))) next++;
  return next;
}

/** Limits of a squad with market, whatever the club. */
export const squadLimits = { min: 18, max: 50, goalkeepers: 2 };

/** Where a player is best, and how good there. */
export function bestPosition(player: Pick<Player, "positions" | "attributes">): {
  position: Position;
  ability: number;
} {
  let best: [Position, number] | undefined;
  for (const entry of Object.entries(player.positions) as [Position, number][]) {
    if (!best || entry[1] > best[1]) best = entry;
  }
  const [position] = best as [Position, number];
  return { position, ability: playerAbility(player.attributes, position) };
}

/** Usual monthly wage in units of the currency. Grows much faster than ability, and bigger clubs pay more. */
export function usualWage(ability: number, reputation: number): number {
  const level = Math.max(0, ability - 700) / 100;
  return 3000 + Math.round((level * level * level * 500 * reputation) / 1_300_000) * 1000;
}

/** The reputation of the clubs where players of this level usually are. */
export const usualReputation = (ability: number) =>
  Math.min(2000, Math.max(100, ability * 2 - 1200));
