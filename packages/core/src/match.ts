import { z } from "zod";
import { entityIdSchemas } from "./ids";
import { planSchema, tacticSchema } from "./plan";

// What a career keeps about a match. How one is played belongs to the match engine.

const person = entityIdSchemas.person;
const count = z.int().nonnegative();

export const sideSchema = z.enum(["home", "away"]);
export type Side = z.infer<typeof sideSchema>;

export const periodSchema = z.enum([
  "firstHalf",
  "secondHalf",
  "extraFirstHalf",
  "extraSecondHalf",
  "shootout",
]);
export type Period = z.infer<typeof periodSchema>;

/** A moment that the manager is watching, or the interval after a period. */
export const momentSchema = z.strictObject({
  period: periodSchema,
  /** Milliseconds since the start of the period. */
  time: z.number().nonnegative(),
  isBreak: z.boolean(),
});
export type Moment = z.infer<typeof momentSchema>;

const starters = planSchema.shape.lineup.shape.starters;
export const liveChangeSchema = z.strictObject({
  tactic: tacticSchema,
  /** Who plays in each slot, among the players on the pitch. */
  starters,
  /** Every substitution that waits for a stoppage. The ones left out are canceled. */
  substitutions: z.array(z.strictObject({ offId: person, onId: person })).max(11),
  assistantSubstitutes: z.boolean(),
});
export type LiveChange = z.infer<typeof liveChangeSchema>;

/** What the manager changed during a match, in order. */
export const matchChangesSchema = z
  .array(z.strictObject({ moment: momentSchema, change: liveChangeSchema }))
  .max(500);
export type MatchChanges = z.infer<typeof matchChangesSchema>;

/**
 * A match of the manager that is being watched. It is played again from its kickoff to go on, so
 * nothing else has to be kept.
 */
export const openMatchSchema = z.strictObject({
  /** Another version of the game could tell another story, so the match would start over. */
  engineVersion: z.int().positive(),
  /** As it was at kickoff. */
  plan: planSchema,
  changes: matchChangesSchema,
  /** Where the manager is. Null at kickoff. */
  watched: momentSchema.nullable(),
  /** At that moment. */
  score: z.strictObject({ home: count, away: count }),
});
export type OpenMatch = z.infer<typeof openMatchSchema>;

const when = {
  period: periodSchema,
  /** Minute of the period, from 1. Goes past its end in added time. */
  minute: z.int().positive(),
  side: sideSchema,
};
export const incidentSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...when,
    type: z.literal("goal"),
    playerId: person,
    assistId: person.optional(),
    /** The side is always the one that gets the goal. */
    ownGoal: z.literal(true).optional(),
  }),
  z.strictObject({
    ...when,
    type: z.literal("card"),
    playerId: person,
    card: z.enum(["yellow", "secondYellow", "red"]),
  }),
  z.strictObject({
    ...when,
    type: z.literal("injury"),
    playerId: person,
    severity: z.enum(["minor", "serious"]),
  }),
  z.strictObject({ ...when, type: z.literal("substitution"), offId: person, onId: person }),
]);
export type Incident = z.infer<typeof incidentSchema>;

const statNames = [
  /** How long each side had the ball. Only the proportion matters. */
  "possession",
  "shots",
  "onTarget",
  /** Hundredths of a goal. */
  "expectedGoals",
  "corners",
  "passes",
  "offsides",
  "fouls",
  "yellowCards",
] as const;
export type MatchStat = (typeof statNames)[number];
export const matchStatsSchema = z.record(
  z.enum(statNames),
  z.strictObject({ home: count, away: count }),
);
export type MatchStats = z.infer<typeof matchStatsSchema>;

const teamSheetSchema = z.strictObject({
  lineup: z.array(person).max(11),
  bench: z.array(person),
});
/** What is kept only about the matches of the manager. */
export const matchReportSchema = z.strictObject({
  home: teamSheetSchema,
  away: teamSheetSchema,
  stats: matchStatsSchema,
  /** Fitness of the manager's players right after the match, for the ones who played. */
  fitness: z.array(z.strictObject({ id: person, fitness: z.int().min(0).max(10_000) })),
  /** The manager's players that this match suspended. */
  suspended: z.array(person),
  /** Every kick of a shootout, in order. */
  kicks: z
    .array(z.strictObject({ side: sideSchema, playerId: person, scored: z.boolean() }))
    .optional(),
});
export type MatchReport = z.infer<typeof matchReportSchema>;
