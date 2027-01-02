import { z } from "zod";
import { competitionSchema, editionSchema } from "./competition";
import { instantSchema, isKnownTimeZone } from "./dates";
import { type Club, type World, worldSchema } from "./entities";
import { careerIdSchema, entityIdSchemas } from "./ids";
import { marketSchema } from "./market";
import { openMatchSchema } from "./match";
import { planSchema } from "./plan";
import { receiptSchema } from "./protocol";
import { randomStateSchema } from "./random";
import { messageSchema, scheduledEventSchema } from "./schedule";

const versionedSourceSchema = z.strictObject({ id: z.string().min(1), version: z.string().min(1) });

/** Raise when the same commands would give a different career. */
export const engineVersion = 5;

/** Plain data only, so a career can be cloned, stored and compared as JSON. */
export const careerSchema = z.strictObject({
  schemaVersion: z.literal(7),
  engineVersion: z.int().positive(),
  id: careerIdSchema,
  // Normalized so that the same accented text gives the same world on every keyboard.
  seed: z.string().normalize().trim().min(1).max(64),
  database: versionedSourceSchema,
  packs: z.array(versionedSourceSchema),
  managerId: entityIdSchemas.person,
  /** The team the manager is in charge of. Null while unemployed. */
  teamId: entityIdSchemas.team.nullable(),
  /** How that team plays. */
  plan: planSchema,
  /** Only while the manager watches one. */
  match: openMatchSchema.nullable(),
  market: marketSchema,
  clock: instantSchema,
  revision: z.int().nonnegative(),
  nextEntityNumber: z.int().positive(),
  nextEventSequence: z.int().positive(),
  /** What the world will do, in no particular order. */
  queue: z.array(scheduledEventSchema),
  /** Oldest first, up to `messageLimit`. */
  messages: z.array(messageSchema),
  /** State of each random stream already used, by name. */
  random: z.record(z.string(), randomStateSchema),
  /** Most recent accepted commands, oldest first. */
  receipts: z.array(receiptSchema),
  /** The ones the career started with. */
  competitions: z.array(competitionSchema),
  /** Oldest first. */
  editions: z.array(editionSchema),
  world: worldSchema,
});
export type Career = z.infer<typeof careerSchema>;

/** What identifies a club in a list. */
export type ClubCard = Pick<Club, "id" | "name" | "primaryColor" | "secondaryColor" | "badge"> & {
  city: string;
};

export function clubCard(world: World, { id, cityId, ...club }: Club): ClubCard {
  const { name, primaryColor, secondaryColor, badge } = club;
  const city = world.cities[cityId]?.name ?? "";
  return { id, name, primaryColor, secondaryColor, city, ...(badge && { badge }) };
}

/** What identifies a career in a list, without opening it. */
export interface CareerTitle {
  manager: string;
  club: ClubCard | null;
  /** Where the manager is. It decides when a day starts and the local date of the clock. */
  timeZone: string;
}

export function careerTitle({ world, managerId, teamId }: Career): CareerTitle {
  const team = teamId && world.teams[teamId];
  const club = team ? world.clubs[team.clubId] : undefined;
  const timeZone = club && world.cities[club.cityId]?.timeZone;
  return {
    manager: world.people[managerId]?.name ?? "",
    club: club ? clubCard(world, club) : null,
    // Careers from before phase 5 may hold a zone that the simulation does not know.
    timeZone: timeZone && isKnownTimeZone(timeZone) ? timeZone : "America/Sao_Paulo",
  };
}
