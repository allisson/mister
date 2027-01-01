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
  type World,
} from "@mister/core";
import { z } from "zod";

/** January 1, 2027, at 9:00 in Brasília. */
export const careerStart = instantSchema.parse(1_798_804_800_000);

/** What the user chooses. Dates are limited to adults at the start. */
export const newCareerSchema = z.strictObject({
  manager: personSchema.shape.name,
  birthDate: calendarDateSchema.refine((date) => date >= "1927-01-01" && date <= "2009-01-01"),
  clubId: entityIdSchemas.club,
  seed: careerSchema.shape.seed,
});
export type NewCareer = z.input<typeof newCareerSchema>;

/** Clubs that can be managed are the ones with a senior team. */
export function seniorTeam(world: World, clubId: string) {
  return Object.values(world.teams).find(
    (team) => team.clubId === clubId && team.category === "senior",
  );
}

/** The world and packs come from composing the installed packs. Throws if the choice is invalid. */
export function startCareer(
  choice: unknown,
  { id, database, packs, world }: Pick<Career, "id" | "database" | "packs" | "world">,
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
    schemaVersion: 2,
    engineVersion,
    id,
    seed,
    database,
    packs,
    managerId,
    teamId: team.id,
    clock: careerStart,
    revision: 0,
    nextEntityNumber: 2,
    nextEventSequence: 1,
    queue: [],
    messages: [],
    random: {},
    receipts: [],
    world: { ...world, people: { ...world.people, [managerId]: person } },
  };
  const queue = firstEvents(career.clock, careerTitle(career).timeZone, career.nextEntityNumber);
  return { ...career, queue, nextEntityNumber: career.nextEntityNumber + queue.length };
}
