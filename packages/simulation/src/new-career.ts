import {
  type Career,
  calendarDateSchema,
  careerEntityId,
  careerSchema,
  careerTitle,
  engineVersion,
  entityIdSchemas,
  firstEvents,
  instantSchema,
  personSchema,
} from "@mister/core";
import { z } from "zod";
import { firstMarket } from "./contracts";
import { withEditions } from "./editions";
import { firstPlan } from "./plan";
import { seniorTeam } from "./teams";

/** January 1, 2027, at 9:00 in Brasília. */
export const careerStart = instantSchema.parse(1_798_804_800_000);

/** The name of the tactic that a career starts with. The manager can change it. */
export const firstTactic = "Padrão";

/** What the user chooses. Dates are limited to adults at the start. */
export const newCareerSchema = z.strictObject({
  manager: personSchema.shape.name,
  birthDate: calendarDateSchema.refine((date) => date >= "1927-01-01" && date <= "2009-01-01"),
  clubId: entityIdSchemas.club,
  seed: careerSchema.shape.seed,
});
export type NewCareer = z.input<typeof newCareerSchema>;

/** The world and packs come from composing the installed packs. Throws if the choice is invalid. */
export function startCareer(
  choice: unknown,
  {
    id,
    database,
    packs,
    competitions,
    world,
  }: Pick<Career, "id" | "database" | "packs" | "competitions" | "world">,
): Career {
  const { manager, birthDate, clubId, seed } = newCareerSchema.parse(choice);
  const team = seniorTeam(world, clubId);
  const club = world.clubs[clubId];
  const city = club && world.cities[club.cityId];
  const region = city && world.regions[city.regionId];
  if (!team || !region) throw new RangeError(`No senior team in ${clubId}`);
  const managerId = careerEntityId("person", 1);
  const person = { id: managerId, name: manager, birthDate, nationalities: [region.countryId] };
  const career: Career = {
    schemaVersion: 7,
    engineVersion,
    id,
    seed,
    database,
    packs,
    managerId,
    teamId: team.id,
    plan: firstPlan({ world, teamId: team.id }, firstTactic),
    match: null,
    market: firstMarket(world),
    clock: careerStart,
    revision: 0,
    nextEntityNumber: 2,
    nextEventSequence: 1,
    queue: [],
    messages: [],
    random: {},
    receipts: [],
    competitions,
    editions: [],
    world: { ...world, people: { ...world.people, [managerId]: person } },
  };
  const { timeZone } = careerTitle(career);
  const queue = firstEvents(career.clock, timeZone, career.nextEntityNumber);
  const nextEntityNumber = career.nextEntityNumber + queue.length;
  return withEditions({ ...career, queue, nextEntityNumber });
}
