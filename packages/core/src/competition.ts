import { z } from "zod";
import { instantSchema } from "./dates";
import { entityIdSchemas as ids } from "./ids";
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
});
export type EditionMatch = z.infer<typeof editionMatchSchema>;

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
  /** Written once, after the last match. */
  final: z
    .strictObject({ championId: ids.club, standings: z.array(standingsRowSchema).min(1) })
    .optional(),
});
export type Edition = z.infer<typeof editionSchema>;
