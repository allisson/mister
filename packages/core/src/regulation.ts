import { z } from "zod";
import { calendarDateSchema, timeZoneSchema } from "./dates";
import { entityIdSchemas as ids } from "./ids";

const stageIdSchema = z
  .string()
  .max(32)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/** Month and day, such as 03-13. February 29 does not exist every year, so it is refused. */
const monthDaySchema = z
  .string()
  .refine(
    (value) => calendarDateSchema.safeParse(`2027-${value}`).success,
    "Invalid month and day",
  );

const maxClubs = 128;

const place = z.int().min(1).max(maxClubs);
/**
 * Places in standings, both included. The first place is 1. In a stage with groups they count in
 * each group. In a knockout stage the winners come first, in the order of the ties.
 */
const places = { first: place, last: place };
const inOrder = ({ first, last }: { first: number; last: number }) => first <= last;
const notInOrder = { path: ["last"], error: "Comes before the first" };

/** Where the clubs of a stage come from. */
const berthSchema = z.discriminatedUnion("from", [
  z.strictObject({ from: z.literal("list"), clubIds: z.array(ids.club).min(1) }),
  /** The final standings of the season before. */
  z
    .strictObject({
      from: z.literal("priorStandings"),
      competitionId: ids.competition,
      stageId: stageIdSchema,
      ...places,
      /** Who left for another division: these places in other stages of the same edition. */
      except: z.array(z.strictObject({ stageId: stageIdSchema, ...places })).optional(),
      /** When a club already has a berth in the stage, the next one in the standings takes it. */
      replace: z.boolean(),
    })
    .refine(inOrder, notInOrder),
  /** Another stage of the same edition. */
  z
    .strictObject({
      from: z.literal("stage"),
      stageId: stageIdSchema,
      ...places,
      replace: z.boolean(),
    })
    .refine(inOrder, notInOrder),
]);
export type Berth = z.infer<typeof berthSchema>;

export const weekdays = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const slotSchema = z.strictObject({
  weekday: z.enum(weekdays),
  /** Kickoff in the time zone of the competition. */
  time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
});
export type Slot = z.infer<typeof slotSchema>;

const stageCalendarSchema = z.strictObject({
  /** The first matchday is in the first week on or after this day. Then there is one a week. */
  from: monthDaySchema,
  /** No match is later than this day. */
  until: monthDaySchema,
  /** No match from one day to the other, both included. */
  breaks: z.array(z.strictObject({ from: monthDaySchema, until: monthDaySchema })).optional(),
  /** When there are more matchdays than weeks, some weeks also have one here, evenly spread. */
  midweek: z.array(slotSchema).min(1).optional(),
  /** When there are fewer, the free weeks are evenly spread too, instead of all at the end. */
  spread: z.literal(true).optional(),
  /** The matches of a matchday are spread evenly over these. A week starts on the first one. */
  slots: z.array(slotSchema).min(1),
  /** When every match of the last matchday kicks off. */
  lastMatchday: slotSchema,
  /** Extra moments of every week, only for matches that do not fit in their matchday. */
  spareSlots: z.array(slotSchema),
  /** From the planned end of a match to the next kickoff of the same club. */
  minRestHours: z.int().nonnegative(),
  /** How many moments to try for one match before giving up. */
  attempts: z.int().positive(),
});
export type StageCalendar = z.infer<typeof stageCalendarSchema>;

const tieBreakers = [
  "wins",
  "goalDifference",
  "goalsScored",
  "headToHead",
  /** The same, but skipped when more than two clubs are tied. */
  "headToHeadOfTwo",
  "fewerReds",
  "fewerYellows",
  "drawLots",
] as const;
export type TieBreaker = (typeof tieBreakers)[number];

const stageBase = {
  id: stageIdSchema,
  clubs: z.int().min(2).max(maxClubs),
  /** In order of priority: a club with two berths keeps the first. */
  berths: z.array(berthSchema).min(1),
  calendar: stageCalendarSchema,
  /** Yellow cards from before the stage no longer count towards a suspension. */
  clearsCautions: z.literal(true).optional(),
};

/** How the clubs of a stage are divided, all groups with the same size. */
const groupingSchema = z.discriminatedUnion("by", [
  /** Neighbors together: clubs follow the order of these regions, and each group takes the next. */
  z.strictObject({
    by: z.literal("region"),
    count: z
      .int()
      .min(2)
      .max(maxClubs / 2),
    regionIds: z.array(ids.region).min(1),
    /** What each group is called, when it is not only a letter. The interface has the text. */
    names: z.array(z.string().regex(/^[a-zA-Z]+$/)).optional(),
  }),
  /** By position among the clubs of the stage, from 1. */
  z.strictObject({ by: z.literal("seed"), seeds: z.array(z.array(place).min(2)).min(2) }),
]);

const roundRobinSchema = z.strictObject({
  ...stageBase,
  type: z.literal("roundRobin"),
  /** Without it, every club meets every other. */
  groups: groupingSchema.optional(),
  legs: z.int().min(1).max(8),
  points: z.strictObject({
    win: z.int().nonnegative(),
    draw: z.int().nonnegative(),
    loss: z.int().nonnegative(),
  }),
  tieBreakers: z
    .array(z.enum(tieBreakers))
    .refine((list) => new Set(list).size === list.length, "Repeated tie-breaker")
    // Without it two clubs could end in the same place.
    .refine((list) => list.at(-1) === "drawLots", "The last tie-breaker must be drawLots"),
});
export type RoundRobinStage = z.infer<typeof roundRobinSchema>;

/** Ties of two legs. The club with more goals in both goes on. */
const knockoutSchema = z.strictObject({
  ...stageBase,
  type: z.literal("knockout"),
  /** What gives each club its number: the order of the berths, or all it did in the edition. */
  seeds: z.enum(["berths", "campaign"]),
  /** Who meets whom, by number from 1. */
  ties: z.array(z.tuple([place, place])).min(1),
  /** Who plays the second leg at home: the first of the pair, or the one with the best campaign. */
  host: z.enum(["first", "campaign"]),
  /** What settles a tie with the same goals. `host` gives it to who plays the second leg at home. */
  level: z.enum(["shootout", "host"]),
});
export type KnockoutStage = z.infer<typeof knockoutSchema>;

const stageSchema = z.discriminatedUnion("type", [roundRobinSchema, knockoutSchema]);
export type Stage = z.infer<typeof stageSchema>;

/** How sure the game is about a rule, and where it comes from. */
const ruleSourceSchema = z.strictObject({
  /** What it is about. The interface has the text. */
  topic: z.string().regex(/^[a-zA-Z0-9]+$/),
  status: z.enum(["official", "announced", "approximation"]),
  url: z.url().optional(),
  checkedOn: calendarDateSchema.optional(),
});
export type RuleSource = z.infer<typeof ruleSourceSchema>;

/** The rules of a competition. An edition keeps the version it started with. */
export const regulationSchema = z.strictObject({
  competitionId: ids.competition,
  version: z.int().positive(),
  /** The first season it applies to, by the year the season starts. */
  fromSeason: z.int().min(1900).max(9999),
  /** A month and day before this one belongs to the next year, as in an August to May season. */
  seasonStart: monthDaySchema,
  timeZone: timeZoneSchema,
  stages: z.array(stageSchema).min(1),
  /** Yellow cards that suspend a player for one match. An expulsion always does. */
  cautionLimit: z.int().positive(),
  /** Goals of the winner when the other club has too few players to go on. */
  forfeitGoals: z.int().positive(),
  outputs: z.array(
    z
      .strictObject({
        stageId: stageIdSchema,
        ...places,
        award: z.enum(["champion", "promotion", "relegation"]),
        /** The division of the next season. The berths there are what moves the club. */
        to: ids.competition.optional(),
      })
      .refine(inOrder, notInOrder),
  ),
  sources: z.array(ruleSourceSchema).optional(),
});
export type Regulation = z.infer<typeof regulationSchema>;
/** Before its IDs are checked. */
export type RegulationDraft = z.input<typeof regulationSchema>;
