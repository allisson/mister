import { z } from "zod";
import { instantSchema } from "./dates";
import { entityIdSchemas as ids } from "./ids";
import { incidentSchema, matchReportSchema, sideSchema } from "./match";
import { regulationSchema } from "./regulation";

/** A tournament that is played repeatedly, with every version of its rules. */
export const competitionSchema = z.strictObject({
  id: ids.competition,
  name: z.string().trim().min(1).max(100),
  regulations: z.array(regulationSchema).min(1),
});
export type Competition = z.infer<typeof competitionSchema>;

const count = z.int().nonnegative();

export const standingsRowSchema = z.strictObject({
  clubId: ids.club,
  points: count,
  played: count,
  wins: count,
  draws: count,
  losses: count,
  goalsFor: count,
  goalsAgainst: count,
});
export type StandingsRow = z.infer<typeof standingsRowSchema>;

const editionMatchSchema = z.strictObject({
  matchday: z.int().positive(),
  homeId: ids.club,
  awayId: ids.club,
  stadiumId: ids.stadium,
  kickoff: instantSchema,
  /** Absent until the match ends. It never changes after that. */
  score: z.strictObject({ home: count, away: count }).optional(),
  /** Goals and cards, and everything in a match of the manager. Older careers have none. */
  incidents: z.array(incidentSchema).optional(),
  /** Who had too few players to go on. The regulation decides the score then. */
  forfeit: z.enum([...sideSchema.options, "both"]).optional(),
  report: matchReportSchema.optional(),
});
export type EditionMatch = z.infer<typeof editionMatchSchema>;

/** What a player did in an edition, and what the cards cost. */
export const seasonPlayerSchema = z.strictObject({
  clubId: ids.club,
  played: count,
  goals: count,
  assists: count,
  /** Cards, without the yellow ones that became an expulsion. */
  yellows: count,
  reds: count,
  /** Yellow cards since the last suspension for them. */
  cautions: count,
  /** Matches still to be missed. */
  ban: count,
});
export type SeasonPlayer = z.infer<typeof seasonPlayerSchema>;

/** One season of a competition. shortcut: a single stage, until phase 13 needs more. */
export const editionSchema = z.strictObject({
  id: ids.edition,
  competitionId: ids.competition,
  /** The year the season starts. */
  season: z.int(),
  /** A copy, so that later versions never change this edition. */
  regulation: regulationSchema,
  /** Every club, in the order drawn to settle the last tie. */
  lots: z.array(ids.club),
  /** In order of kickoff. */
  matches: z.array(editionMatchSchema).min(1),
  /** Only who played or was suspended. */
  players: z.record(ids.person, seasonPlayerSchema),
  /** Written once, after the last match. */
  final: z
    .strictObject({ championId: ids.club, standings: z.array(standingsRowSchema).min(1) })
    .optional(),
});
export type Edition = z.infer<typeof editionSchema>;
