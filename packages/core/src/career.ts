import { z } from "zod";
import { instantSchema } from "./dates";
import { type Club, type World, worldSchema } from "./entities";
import { careerIdSchema, entityIdSchemas } from "./ids";
import { receiptSchema } from "./protocol";
import { randomStateSchema } from "./random";

const versionedSourceSchema = z.strictObject({ id: z.string().min(1), version: z.string().min(1) });

/** Raise when the same commands would give a different career. */
export const engineVersion = 1;

/** Plain data only, so a career can be cloned, stored and compared as JSON. */
export const careerSchema = z.strictObject({
  schemaVersion: z.literal(1),
  engineVersion: z.int().positive(),
  id: careerIdSchema,
  // Normalized so that the same accented text gives the same world on every keyboard.
  seed: z.string().normalize().trim().min(1).max(64),
  database: versionedSourceSchema,
  packs: z.array(versionedSourceSchema),
  managerId: entityIdSchemas.person,
  /** The team the manager is in charge of. Null while unemployed. */
  teamId: entityIdSchemas.team.nullable(),
  clock: instantSchema,
  revision: z.int().nonnegative(),
  nextEntityNumber: z.int().positive(),
  nextEventSequence: z.int().positive(),
  /** State of each random stream already used, by name. */
  random: z.record(z.string(), randomStateSchema),
  /** Most recent accepted commands, oldest first. */
  receipts: z.array(receiptSchema),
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
  /** Where the manager is, so that the clock can be shown as a local date. */
  timeZone: string;
}

export function careerTitle({ world, managerId, teamId }: Career): CareerTitle {
  const team = teamId && world.teams[teamId];
  const club = team ? world.clubs[team.clubId] : undefined;
  return {
    manager: world.people[managerId]?.name ?? "",
    club: club ? clubCard(world, club) : null,
    timeZone: (club && world.cities[club.cityId]?.timeZone) ?? "America/Sao_Paulo",
  };
}
