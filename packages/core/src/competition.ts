import { z } from "zod";
import { instantSchema } from "./dates";
import { type EntityId, entityIdSchemas as ids } from "./ids";
import { incidentSchema, matchReportSchema, sideSchema } from "./match";
import { regulationSchema } from "./regulation";

/** A tournament that is played repeatedly, with every version of its rules. */
export const competitionSchema = z.strictObject({
  id: ids.competition,
  name: z.string().trim().min(1).max(100),
  /** For places without room for the name. */
  shortName: z.string().trim().min(1).max(20).optional(),
  regulations: z.array(regulationSchema).min(1),
});
export type Competition = z.infer<typeof competitionSchema>;

const count = z.int().nonnegative();

export interface StandingsRow {
  clubId: EntityId<"club">;
  points: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
}

const scoreSchema = z.strictObject({ home: count, away: count });
export type Score = z.infer<typeof scoreSchema>;

const editionMatchSchema = z.strictObject({
  stageId: z.string(),
  /** Goes on from one stage to the next, so a club never has two matches with the same one. */
  matchday: z.int().positive(),
  homeId: ids.club,
  awayId: ids.club,
  stadiumId: ids.stadium,
  kickoff: instantSchema,
  /** Absent until the match ends. It never changes after that. */
  score: scoreSchema.optional(),
  /** Only when a tie went to kicks. They are not goals. */
  shootout: scoreSchema.optional(),
  /**
   * Goals and cards, and everything in a match of the manager. Older careers have none, and a closed
   * edition without the club of the manager forgets them.
   */
  incidents: z.array(incidentSchema).optional(),
  /** Who had too few players to go on. The regulation decides the score then. */
  forfeit: z.enum([...sideSchema.options, "both"]).optional(),
  report: matchReportSchema.optional(),
});
export type EditionMatch = z.infer<typeof editionMatchSchema>;

/** What a player did in an edition, and what the cards cost. */
export const seasonPlayerSchema = z.strictObject({
  clubId: ids.club,
  /** Where the player played before, in the same edition. */
  formerClubId: ids.club.optional(),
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

/** A stage that already started. */
const editionStageSchema = z.strictObject({
  id: z.string(),
  firstMatchday: z.int().positive(),
  /** Who meets whom. A tie is a group of two, and the first one plays the second leg at home. */
  groups: z.array(z.array(ids.club).min(2)).min(1),
  /**
   * Written once, after the last match: each group from first to last. A knockout stage has a single
   * list, with the winners of the ties and then the losers.
   */
  order: z.array(z.array(ids.club)).optional(),
});
export type EditionStage = z.infer<typeof editionStageSchema>;

/** One season of a competition. */
export const editionSchema = z.strictObject({
  id: ids.edition,
  competitionId: ids.competition,
  /** The year the season starts. */
  season: z.int(),
  /** A copy, so that later versions never change this edition. */
  regulation: regulationSchema,
  /** Every club, in the order drawn to settle the last tie. */
  lots: z.array(ids.club),
  /** In the order they started. */
  stages: z.array(editionStageSchema).min(1),
  /** In order of kickoff. */
  matches: z.array(editionMatchSchema).min(1),
  /** Only who played or was suspended. */
  players: z.record(ids.person, seasonPlayerSchema),
  /** Written once, after the last match. */
  final: z.strictObject({ championId: ids.club.optional() }).optional(),
});
export type Edition = z.infer<typeof editionSchema>;
