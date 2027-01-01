import {
  type Attribute,
  attributeGroups,
  type Career,
  type CareerTitle,
  type Club,
  type ClubCard,
  type Contract,
  careerTitle,
  clubCard,
  type Instant,
  type Message,
  type Person,
  type Player,
  type Position,
  type World,
} from "@mister/core";
import { endingContracts, gameEvents, yearOf } from "./events";
import { careerStart, seniorTeam } from "./new-career";

// What the interface may see. Ability, potential and hidden attributes never leave here, and
// ratings leave only on the 1 to 20 scale.

export type PositionLevel = "natural" | "adapted" | "makeshift";

export interface PlayerRow {
  id: string;
  name: string;
  birthDate: string;
  /** Best first. */
  positions: { position: Position; level: PositionLevel }[];
  /** From 0 to 100. */
  fitness: number;
  morale: "low" | "fair" | "good" | "excellent";
  /** Null for a free player. */
  contract: Pick<Contract, "end" | "monthlyWage"> | null;
}

export interface CareerView extends CareerTitle {
  id: string;
  clock: Instant;
  revision: number;
  /** When Continue will stop, as far as the queue knows. */
  nextStop: Instant | null;
}

export type MessageItem = Omit<Message, "personIds"> & { count: number };
export type MessageView = Omit<Message, "personIds"> & { players: PlayerRow[] };

/** One line of the calendar. `count` is how many players of the squad it is about. */
export interface CalendarItem {
  at: Instant;
  type: string;
  count: number;
}

export interface ClubView {
  club: ClubCard;
  stadium: { name: string; capacity: number };
  supporters: number;
  reputation: number;
  facilities: Club["facilities"];
  rivals: ClubCard[];
  squad: PlayerRow[];
}

export interface PlayerView extends PlayerRow {
  photo?: Person["photo"];
  club: ClubCard | null;
  nationalities: string[];
  heightCm: number;
  weightKg: number;
  leftFoot: number;
  rightFoot: number;
  attributes: { group: keyof typeof attributeGroups; values: [Attribute, number][] }[];
}

const scale = (rating: number) => Math.round(rating / 100);

export function careerView(career: Career): CareerView {
  const { id, clock, revision } = career;
  const stops = career.queue.filter(({ type }) => gameEvents.get(type)?.stop).map(({ at }) => at);
  const nextStop = stops.sort((a, b) => a - b)[0] ?? null;
  return { id, clock, revision, nextStop, ...careerTitle(career) };
}

/** Newest first. */
export function messageList({ messages }: Career): MessageItem[] {
  return messages
    .map(({ personIds, ...message }) => ({ ...message, count: personIds.length }))
    .reverse();
}

export function messageView({ messages, world }: Career, id: number): MessageView | null {
  const found = messages.find((message) => message.id === id);
  if (!found) return null;
  const { personIds, ...message } = found;
  return { ...message, players: playerRows(world, personIds) };
}

/** What happened and what is scheduled, in order. */
export function calendarView(career: Career): CalendarItem[] {
  const { timeZone } = careerTitle(career);
  const past = career.messages.map(({ at, type, personIds }) => ({
    at,
    type,
    count: personIds.length,
  }));
  const future = career.queue.map(({ at, type }) => ({
    at,
    type,
    count:
      type === "contractsEnding" ? endingContracts(career, yearOf({ at }, timeZone)).length : 0,
  }));
  return [{ at: careerStart, type: "careerStart", count: 0 }, ...past, ...future].sort(
    (a, b) => a.at - b.at,
  );
}

export type ClubListItem = ClubCard & {
  capacity: number;
  /** Whether a career can start here. */
  playable: boolean;
};

/** Every club, in no particular order. */
export function clubList(world: World): ClubListItem[] {
  return Object.values(world.clubs).map((club) => ({
    ...clubCard(world, club),
    capacity: world.stadiums[club.stadiumId]?.capacity ?? 0,
    playable: seniorTeam(world, club.id) !== undefined,
  }));
}

export function clubView(world: World, clubId: string): ClubView | null {
  const club = Object.values(world.clubs).find(({ id }) => id === clubId);
  const stadium = club && world.stadiums[club.stadiumId];
  if (!club || !stadium) return null;
  const { training, academy, medical, scouting } = club.facilities;
  return {
    club: clubCard(world, club),
    stadium: { name: stadium.name, capacity: stadium.capacity },
    supporters: club.supporters,
    reputation: scale(club.reputation),
    facilities: {
      training: scale(training),
      academy: scale(academy),
      medical: scale(medical),
      scouting: scale(scouting),
    },
    rivals: club.rivalIds.flatMap((id) => {
      const rival = world.clubs[id];
      return rival ? [clubCard(world, rival)] : [];
    }),
    squad: playerRows(world, seniorTeam(world, clubId)?.squad ?? []),
  };
}

function playerRows(world: World, ids: readonly Person["id"][]): PlayerRow[] {
  const contracts = contractsByPerson(world);
  return ids.flatMap((id) => {
    const [person, player] = [world.people[id], world.players[id]];
    return person && player ? [playerRow(person, player, contracts.get(id))] : [];
  });
}

export function playerView(world: World, playerId: string): PlayerView | null {
  const player = Object.values(world.players).find(({ personId }) => personId === playerId);
  const person = player && world.people[player.personId];
  if (!player || !person) return null;
  const contract = contractsByPerson(world).get(playerId);
  const club = contract && world.clubs[contract.clubId];
  const row = playerRow(person, player, contract);
  const isGoalkeeper = player.positions.goalkeeper !== undefined;
  const groups = Object.entries(attributeGroups) as [
    keyof typeof attributeGroups,
    readonly Attribute[],
  ][];
  return {
    ...row,
    ...(person.photo && { photo: person.photo }),
    club: club ? clubCard(world, club) : null,
    nationalities: person.nationalities.map((id) => world.countries[id]?.name ?? id),
    heightCm: player.heightCm,
    weightKg: player.weightKg,
    leftFoot: scale(player.leftFoot),
    rightFoot: scale(player.rightFoot),
    attributes: groups
      .filter(([group]) => group !== "goalkeeping" || isGoalkeeper)
      // What matters most for a goalkeeper comes first.
      .sort(([a], [b]) => Number(b === "goalkeeping") - Number(a === "goalkeeping"))
      .map(([group, keys]) => ({
        group,
        values: keys.map((key) => [key, scale(player.attributes[key])]),
      })),
  };
}

function contractsByPerson(world: World): Map<string, Contract> {
  return new Map(Object.values(world.contracts).map((contract) => [contract.personId, contract]));
}

function playerRow(person: Person, player: Player, contract: Contract | undefined): PlayerRow {
  const { morale } = player;
  return {
    id: person.id,
    name: person.name,
    birthDate: person.birthDate,
    positions: (Object.entries(player.positions) as [Position, number][])
      .sort(([, a], [, b]) => b - a)
      .map(([position, rating]) => ({
        position,
        level: rating >= 1700 ? "natural" : rating >= 1300 ? "adapted" : "makeshift",
      })),
    fitness: Math.round(player.fitness / 100),
    morale:
      morale >= 7500 ? "excellent" : morale >= 6500 ? "good" : morale >= 4000 ? "fair" : "low",
    contract: contract ? { end: contract.end, monthlyWage: contract.monthlyWage } : null,
  };
}
