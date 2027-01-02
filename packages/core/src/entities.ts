import { z } from "zod";
import { calendarDateSchema, timeZoneSchema } from "./dates";
import { type AssetId, assetIdSchema, entityIdSchemas as ids } from "./ids";
import { currencySchema, moneySchema } from "./money";

const name = z.string().trim().min(1).max(100);
const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

/** Shown as 1 to 20, stored as 100 to 2000. */
export const ratingSchema = z.int().min(100).max(2000);

/** Hundredths of a percent, from 0 to 10000. */
const level = z.int().min(0).max(10_000);

export const countrySchema = z.strictObject({
  id: ids.country,
  name,
  confederation: name,
  association: name,
  currency: currencySchema,
  timeZone: timeZoneSchema,
});
export type Country = z.infer<typeof countrySchema>;

export const regionSchema = z.strictObject({ id: ids.region, countryId: ids.country, name });
export type Region = z.infer<typeof regionSchema>;

export const citySchema = z.strictObject({
  id: ids.city,
  regionId: ids.region,
  name,
  timeZone: timeZoneSchema,
});
export type City = z.infer<typeof citySchema>;

export const stadiumSchema = z.strictObject({
  id: ids.stadium,
  cityId: ids.city,
  name,
  capacity: z.int().nonnegative(),
});
export type Stadium = z.infer<typeof stadiumSchema>;

export const clubSchema = z.strictObject({
  id: ids.club,
  cityId: ids.city,
  stadiumId: ids.stadium,
  name,
  primaryColor: color,
  secondaryColor: color,
  badge: assetIdSchema.optional(),
  rivalIds: z.array(ids.club),
  supporters: z.int().nonnegative(),
  reputation: ratingSchema,
  cash: moneySchema,
  debt: moneySchema,
  facilities: z.strictObject({
    training: ratingSchema,
    academy: ratingSchema,
    medical: ratingSchema,
    scouting: ratingSchema,
  }),
});
export type Club = z.infer<typeof clubSchema>;

export const teamSchema = z.strictObject({
  id: ids.team,
  clubId: ids.club,
  category: z.enum(["senior", "reserve", "under20"]),
  squad: z
    .array(ids.person)
    .refine((squad) => new Set(squad).size === squad.length, "Repeated player"),
});
export type Team = z.infer<typeof teamSchema>;

export const personSchema = z.strictObject({
  id: ids.person,
  name,
  birthDate: calendarDateSchema,
  nationalities: z.array(ids.country).min(1),
  photo: assetIdSchema.optional(),
});
export type Person = z.infer<typeof personSchema>;

export const positionSchema = z.enum([
  "goalkeeper",
  "rightBack",
  "centerBack",
  "leftBack",
  "defensiveMidfield",
  "rightMidfield",
  "centralMidfield",
  "leftMidfield",
  "attackingMidfield",
  "rightWing",
  "leftWing",
  "striker",
]);
export type Position = z.infer<typeof positionSchema>;

export const attributeGroups = {
  technical: [
    "passing",
    "finishing",
    "crossing",
    "dribbling",
    "firstTouch",
    "heading",
    "marking",
    "tackling",
    "technique",
    "longShots",
    "freeKicks",
    "corners",
    "penalties",
    "longPassing",
  ],
  mental: [
    "decisions",
    "anticipation",
    "vision",
    "concentration",
    "positioning",
    "offTheBall",
    "teamwork",
    "determination",
    "leadership",
    "courage",
    "composure",
    "creativity",
    "aggression",
    "discipline",
  ],
  physical: [
    "acceleration",
    "pace",
    "stamina",
    "strength",
    "agility",
    "balance",
    "jumping",
    "recovery",
  ],
  goalkeeping: [
    "reflexes",
    "handling",
    "rushingOut",
    "oneOnOnes",
    "aerialAbility",
    "communication",
    "distribution",
    "goalkeeperPositioning",
  ],
} as const;

export const visibleAttributes = [
  ...attributeGroups.technical,
  ...attributeGroups.mental,
  ...attributeGroups.physical,
  ...attributeGroups.goalkeeping,
] as const;

export const hiddenAttributes = [
  "potential",
  "professionalism",
  "ambition",
  "consistency",
  "adaptability",
  "loyalty",
  "injuryProneness",
  "pressureHandling",
  "temperament",
  "learningAbility",
] as const;

/** The football side of a person. It shares the person's ID. */
export const playerSchema = z.strictObject({
  personId: ids.person,
  positions: z
    .partialRecord(positionSchema, ratingSchema)
    .refine((positions) => Object.keys(positions).length > 0, "No position"),
  leftFoot: ratingSchema,
  rightFoot: ratingSchema,
  heightCm: z.int().min(120).max(230),
  weightKg: z.int().min(35).max(150),
  attributes: z.record(z.enum(visibleAttributes), ratingSchema),
  // Kept apart so that projections for the interface can leave the whole group out.
  hidden: z.record(z.enum(hiddenAttributes), ratingSchema),
  morale: level,
  fitness: level,
});
export type Player = z.infer<typeof playerSchema>;

/** What a club promises a player about the place in the squad, from the least to the most. */
export const squadRoleSchema = z.enum(["reserve", "prospect", "rotation", "starter"]);
export type SquadRole = z.infer<typeof squadRoleSchema>;

export const contractSchema = z
  .strictObject({
    id: ids.contract,
    personId: ids.person,
    clubId: ids.club,
    start: calendarDateSchema,
    end: calendarDateSchema,
    monthlyWage: moneySchema,
    /** Absent in the contracts that the career started with, like the clause. */
    role: squadRoleSchema.optional(),
    /** Whoever pays it does not need the club to agree. */
    releaseClause: moneySchema.optional(),
  })
  .refine(({ start, end }) => start <= end, { path: ["end"], error: "Ends before it starts" });
export type Contract = z.infer<typeof contractSchema>;

export const worldSchema = z.strictObject({
  countries: z.record(ids.country, countrySchema),
  regions: z.record(ids.region, regionSchema),
  cities: z.record(ids.city, citySchema),
  stadiums: z.record(ids.stadium, stadiumSchema),
  clubs: z.record(ids.club, clubSchema),
  teams: z.record(ids.team, teamSchema),
  people: z.record(ids.person, personSchema),
  players: z.record(ids.person, playerSchema),
  contracts: z.record(ids.contract, contractSchema),
});
export type World = z.infer<typeof worldSchema>;

/** IDs of every image the world shows, without repetition. */
export function worldAssets(world: World): AssetId[] {
  const assets = new Set<AssetId>();
  for (const { badge } of Object.values(world.clubs)) if (badge) assets.add(badge);
  for (const { photo } of Object.values(world.people)) if (photo) assets.add(photo);
  return [...assets];
}
