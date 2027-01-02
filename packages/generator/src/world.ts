import {
  createRandomState,
  nextInteger,
  type Position,
  playerAbility,
  type RandomState,
  squadPlan,
  usualWage,
  type World,
  worldSchema,
} from "@mister/core";
import { clubs, regions, rivalries } from "./clubs";
import { drawName } from "./names";
import { createPlayer, drawAge } from "./players";

/**
 * The database that ships with the game. Every career starts from this same world, so that packs
 * can refer to its IDs. Raise the version whenever generateWorld gives a different world.
 */
export const demoDatabase = { id: "mister-br-2027", version: "1.2.0", seed: "mister-br-2027" };

const startYear = 2027;
const countryId = "BRA";
const daysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** The ID of an entity of the demo database. */
export function id(kind: string, number: number, digits = 4): string {
  return `${countryId}-${kind}-${String(number).padStart(digits, "0")}`;
}

function brl(reais: number) {
  return { amount: reais * 100, currency: "BRL" };
}

/** Who starts without a club: how many, at the level of which clubs, by their place in the list. */
const freePlayers = [
  { clubs: [20, 39], players: 10 },
  { clubs: [40, 63], players: 40 },
  { clubs: [64, 159], players: 90 },
  { clubs: [160, 195], players: 60 },
] as const;

const squadPositions = (Object.entries(squadPlan) as [Position, number][]).flatMap(
  ([position, count]) => Array<Position>(count).fill(position),
);
const pickPosition = (random: RandomState) =>
  squadPositions[nextInteger(random, 0, squadPositions.length - 1)] as Position;

/** Draws a birth date that gives `age` on January 1 of the start year. */
function drawBirthDate(random: RandomState, age: number): string {
  const month = nextInteger(random, 1, 12);
  // Someone born on January 1 would already be a year older.
  const day = nextInteger(random, month === 1 ? 2 : 1, daysInMonth[month - 1] as number);
  const text = (value: number) => String(value).padStart(2, "0");
  return `${startYear - 1 - age}-${text(month)}-${text(day)}`;
}

/** Creates the clubs, squads and contracts of the demo database. */
export function generateWorld(seed: string): World {
  const regionId = (code: string) => `${countryId}-REGION-${code}`;
  const world = {
    countries: {
      [countryId]: {
        id: countryId,
        name: "Brasil",
        confederation: "Futebol da América do Sul",
        association: "Futebol do Brasil",
        currency: "BRL",
        timeZone: "America/Sao_Paulo",
      },
    },
    regions: Object.fromEntries(
      Object.entries(regions).map(([code, { name }]) => [
        regionId(code),
        { id: regionId(code), countryId, name },
      ]),
    ),
    cities: {} as Record<string, unknown>,
    stadiums: {} as Record<string, unknown>,
    clubs: {} as Record<string, unknown>,
    teams: {} as Record<string, unknown>,
    people: {} as Record<string, unknown>,
    players: {} as Record<string, unknown>,
    contracts: {} as Record<string, unknown>,
  };

  const names = createRandomState(seed, "generator:names");
  const takenNames = new Set<string>();
  let personNumber = 0;

  clubs.forEach((club, index) => {
    const number = index + 1;
    const clubId = id("CLUB", number);
    const cityId = id("CITY", number);
    const stadiumId = id("STADIUM", number);
    const teamId = id("TEAM", number);
    const random = createRandomState(seed, `generator:${clubId}`);
    // Spreads clubs wider than their squads: 10 for the weakest and 16 or more for the strongest.
    const reputation = Math.max(100, club.strength * 2 - 1200);

    const squad: string[] = [];
    let wages = 0;
    for (const [position, count] of Object.entries(squadPlan) as [Position, number][]) {
      for (let depth = 0; depth < count; depth++) {
        personNumber++;
        const personId = id("PERSON", personNumber, 5);
        const age = drawAge(random);
        const inexperience = Math.max(0, 22 - age) * 50;
        const target =
          club.strength + 70 - depth * 70 - inexperience + nextInteger(random, -80, 80);
        const player = createPlayer(random, position, age, target);
        const wage = usualWage(playerAbility(player.attributes, position), reputation);
        wages += wage;
        squad.push(personId);
        world.people[personId] = {
          id: personId,
          name: drawName(names, takenNames),
          birthDate: drawBirthDate(random, age),
          nationalities: [countryId],
        };
        world.players[personId] = { personId, ...player };
        const contractId = id("CONTRACT", personNumber, 5);
        world.contracts[contractId] = {
          id: contractId,
          personId,
          clubId,
          start: `${nextInteger(random, startYear - 1, startYear)}-01-01`,
          end: `${nextInteger(random, startYear, startYear + 4)}-12-31`,
          monthlyWage: brl(wage),
        };
      }
    }

    const facility = () => Math.max(100, reputation + nextInteger(random, -150, 150));
    world.cities[cityId] = {
      id: cityId,
      regionId: regionId(club.region),
      name: club.city,
      timeZone: regions[club.region].timeZone,
    };
    world.stadiums[stadiumId] = {
      id: stadiumId,
      cityId,
      name: club.stadium,
      capacity: club.capacity,
    };
    world.clubs[clubId] = {
      id: clubId,
      cityId,
      stadiumId,
      name: club.name,
      primaryColor: club.colors[0],
      secondaryColor: club.colors[1],
      rivalIds: rivalries
        .filter((pair) => pair.includes(number))
        .map(([a, b]) => id("CLUB", a === number ? b : a)),
      supporters: club.supporters,
      reputation,
      cash: brl(wages * nextInteger(random, 3, 6)),
      debt: brl(wages * nextInteger(random, 2, 12)),
      facilities: {
        training: facility(),
        academy: facility(),
        medical: facility(),
        scouting: facility(),
      },
    };
    world.teams[teamId] = { id: teamId, clubId, category: "senior", squad };
  });

  const random = createRandomState(seed, "generator:free");
  for (const { clubs: from, players } of freePlayers) {
    for (let count = 0; count < players; count++) {
      personNumber++;
      const personId = id("PERSON", personNumber, 5);
      const position = pickPosition(random);
      const age = drawAge(random);
      const club = clubs[nextInteger(random, from[0], from[1])] as (typeof clubs)[number];
      const target = club.strength - Math.max(0, 22 - age) * 50 + nextInteger(random, -120, 40);
      world.people[personId] = {
        id: personId,
        name: drawName(names, takenNames),
        birthDate: drawBirthDate(random, age),
        nationalities: [countryId],
      };
      world.players[personId] = { personId, ...createPlayer(random, position, age, target) };
    }
  }

  return worldSchema.parse(world);
}
