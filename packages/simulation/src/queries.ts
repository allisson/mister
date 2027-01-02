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
  type Edition,
  type EditionMatch,
  engineVersion,
  type Instant,
  type Message,
  type Person,
  type Player,
  type Position,
  type SeasonPlayer,
  type StandingsRow,
  type World,
} from "@mister/core";
import { stageOf, standingsOf } from "./editions";
import { endingContracts, gameEvents, yearOf } from "./events";
import { careerStart } from "./new-career";
import { familiarity } from "./plan";
import { managerClubId, nextManagerMatch, pendingMatch, suspendedIn } from "./season-match";
import { seniorTeam } from "./teams";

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
  /** Misses the next match of the league. */
  isSuspended: boolean;
  /** Null for a free player. */
  contract: Pick<Contract, "end" | "monthlyWage"> | null;
}

export interface CareerView extends CareerTitle {
  id: string;
  clock: Instant;
  revision: number;
  /** When Continue will stop, as far as the queue knows. */
  nextStop: Instant | null;
  /** A match that has to be played before anything else: not started, or left halfway. */
  match: "ready" | "open" | null;
}

export interface MatchView {
  competitionId: string;
  season: number;
  matchday: number;
  kickoff: Instant;
  home: ClubCard;
  away: ClubCard;
  /** Null until the match ends. */
  score: { home: number; away: number } | null;
  /** Only the matches of the manager have one, and not in the oldest seasons. */
  hasReport: boolean;
}

/** How the club of the manager is doing. */
export type ClubStanding = { position: number } & Pick<StandingsRow, "points" | "played">;

/** The competition of the open season, as Home shows it. */
export interface LeagueSummary {
  id: string;
  name: string;
  season: number;
  /** Without an edition: it could not be held, or the career arrived after its first match. */
  state: "held" | "notHeld" | "nextSeason";
  /** Null when the club is not in it, like the matches. */
  standing: ClubStanding | null;
  next: MatchView | null;
  last: MatchView | null;
}

export interface CompetitionView {
  id: string;
  name: string;
  /** Seasons with an edition, newest first. */
  seasons: number[];
  /** Null before the first edition. */
  edition: {
    season: number;
    standings: (StandingsRow & { club: ClubCard })[];
    matchdays: number;
    /** The last one with a score, or the first. */
    matchday: number;
    champion: ClubCard | null;
  } | null;
}

/** What a message about the end of an edition says. */
export interface EditionResult {
  id: string;
  name: string;
  season: number;
  champion: ClubCard;
  championPoints: number;
  clubs: number;
  /** Month and day from which the next edition may start, such as 03-08. */
  nextFrom: string;
  standing: ClubStanding | null;
}

type MessageHeader = Omit<Message, "personIds" | "editionId"> & { result: EditionResult | null };
export type MessageItem = MessageHeader & { count: number };
export type MessageView = MessageHeader & { players: PlayerRow[] };

/** One line of the calendar. `count` is how many players of the squad it is about. */
export interface CalendarItem {
  at: Instant;
  type: string;
  count: number;
  /** Only for the type "match". */
  match?: MatchView;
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
  /** Newest first. */
  seasons: (Omit<SeasonPlayer, "clubId" | "cautions" | "ban"> & {
    season: number;
    club: ClubCard;
  })[];
  /** What the cards of the open season cost. Null before the first one. */
  discipline: { name: string; season: number; ban: number; cautions: number; limit: number } | null;
}

const scale = (rating: number) => Math.round(rating / 100);

export function careerView(career: Career): CareerView {
  const { id, clock, revision } = career;
  const stops = career.queue.filter(isStop).map(({ at }) => at);
  const nextStop = stops.sort((a, b) => a - b)[0] ?? null;
  const isPending = pendingMatch(career) !== undefined;
  const match = !isPending
    ? null
    : career.match?.engineVersion === engineVersion
      ? "open"
      : "ready";
  return { id, clock, revision, nextStop, match, ...careerTitle(career) };
}

const isStop = ({ type }: { type: string }) => gameEvents.get(type)?.stop !== undefined;

/** The names of a club and its marks. Whoever creates an edition checks that its clubs exist. */
export const cardOf = (world: World, id: Club["id"]) => clubCard(world, world.clubs[id] as Club);

export function matchView(world: World, edition: Edition, match: EditionMatch): MatchView {
  const { competitionId, season } = edition;
  const { matchday, kickoff, homeId, awayId, score, report } = match;
  return {
    competitionId,
    season,
    matchday,
    kickoff,
    home: cardOf(world, homeId),
    away: cardOf(world, awayId),
    score: score ?? null,
    hasReport: report !== undefined,
  };
}

/** Every match of the manager's club, in order. */
function managerMatches(career: Career): MatchView[] {
  const clubId = managerClubId(career);
  return career.editions.flatMap((edition) =>
    edition.matches
      .filter(({ homeId, awayId }) => homeId === clubId || awayId === clubId)
      .map((match) => matchView(career.world, edition, match)),
  );
}

export function clubStanding(standings: StandingsRow[], clubId: string | null | undefined) {
  const index = standings.findIndex((row) => row.clubId === clubId);
  const row = standings[index];
  return row ? { position: index + 1, points: row.points, played: row.played } : null;
}

export function leagueSummary(career: Career): LeagueSummary | null {
  const [competition] = career.competitions;
  if (!competition) return null;
  const { id, name } = competition;
  const { timeZone } = careerTitle(career);
  const year = yearOf({ at: career.clock }, timeZone);
  const season = Number(year);
  const edition = career.editions.find(
    (edition) => edition.competitionId === id && edition.season === season,
  );
  if (!edition) {
    const isNotHeld = career.messages.some(
      (message) => message.type === "leagueNotHeld" && yearOf(message, timeZone) === year,
    );
    const state = isNotHeld ? "notHeld" : "nextSeason";
    return { id, name, season, state, standing: null, next: null, last: null };
  }
  const matches = managerMatches({ ...career, editions: [edition] });
  return {
    id,
    name,
    season,
    state: "held",
    standing: clubStanding(standingsOf(edition), managerClubId(career)),
    next: matches.find(({ score }) => !score) ?? null,
    last: matches.findLast(({ score }) => score) ?? null,
  };
}

/** One edition of a competition. Without a season, the newest. */
export function competitionView(
  career: Career,
  competitionId: string,
  season?: number,
): CompetitionView | null {
  const competition = career.competitions.find(({ id }) => id === competitionId);
  if (!competition) return null;
  const { id, name } = competition;
  const editions = career.editions.filter((edition) => edition.competitionId === id).reverse();
  const seasons = editions.map(({ season }) => season);
  const edition = editions.find((edition) => edition.season === season) ?? editions[0];
  if (!edition) return { id, name, seasons, edition: null };
  const standings = standingsOf(edition).map((row) => ({
    ...row,
    club: clubCard(career.world, career.world.clubs[row.clubId] as Club),
  }));
  const matchdays = edition.matches.map(({ matchday }) => matchday);
  const played = edition.matches.flatMap(({ matchday, score }) => (score ? [matchday] : []));
  const champion = standings.find(({ clubId }) => clubId === edition.final?.championId);
  return {
    id,
    name,
    seasons,
    edition: {
      season: edition.season,
      standings,
      matchdays: Math.max(...matchdays),
      matchday: Math.max(1, ...played),
      champion: champion?.club ?? null,
    },
  };
}

/** The matches of one matchday, in order of kickoff. */
export function matchdayView(
  { editions, world }: Career,
  competitionId: string,
  season: number,
  matchday: number,
): MatchView[] {
  const edition = editions.find(
    (edition) => edition.competitionId === competitionId && edition.season === season,
  );
  if (!edition) return [];
  return edition.matches
    .filter((match) => match.matchday === matchday)
    .map((match) => matchView(world, edition, match));
}

function editionResult(career: Career, editionId: Message["editionId"]): EditionResult | null {
  const edition = career.editions.find(({ id }) => id === editionId);
  const competition = career.competitions.find(({ id }) => id === edition?.competitionId);
  if (!edition?.final || !competition) return null;
  const { championId, standings } = edition.final;
  return {
    id: competition.id,
    name: competition.name,
    season: edition.season,
    champion: clubCard(career.world, career.world.clubs[championId] as Club),
    championPoints: standings.find(({ clubId }) => clubId === championId)?.points ?? 0,
    clubs: standings.length,
    nextFrom: stageOf(edition.regulation).calendar.from,
    standing: clubStanding(standings, managerClubId(career)),
  };
}

/** Newest first. */
export function messageList(career: Career): MessageItem[] {
  return career.messages
    .map(({ personIds, editionId, ...message }) => ({
      ...message,
      count: personIds.length,
      result: editionResult(career, editionId),
    }))
    .reverse();
}

export function messageView(career: Career, id: number): MessageView | null {
  const found = career.messages.find((message) => message.id === id);
  if (!found) return null;
  const { personIds, editionId, ...message } = found;
  const players = playerRows(career.world, personIds, suspendedNow(career));
  return { ...message, players, result: editionResult(career, editionId) };
}

/** What happened and what is scheduled, in order. */
export function calendarView(career: Career): CalendarItem[] {
  const { timeZone } = careerTitle(career);
  const past = career.messages.map(({ at, type, personIds }) => ({
    at,
    type,
    count: personIds.length,
  }));
  const matches = managerMatches(career).map((match) => ({
    at: match.kickoff,
    type: "match",
    count: 0,
    match,
  }));
  // The next match is already in the list.
  const isShown = (event: { type: string }) => isStop(event) && event.type !== "kickoff";
  const future = career.queue.filter(isShown).map(({ at, type }) => ({
    at,
    type,
    count:
      type === "contractsEnding" ? endingContracts(career, yearOf({ at }, timeZone)).length : 0,
  }));
  const start = { at: careerStart, type: "careerStart", count: 0 };
  return [start, ...past, ...matches, ...future].sort((a, b) => a.at - b.at);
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

/** Who misses the next match of the manager's league. */
const suspendedNow = (career: Career) => suspendedIn(nextManagerMatch(career)?.edition);

export function clubView(career: Career, clubId: string): ClubView | null {
  const { world } = career;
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
    squad: playerRows(world, seniorTeam(world, clubId)?.squad ?? [], suspendedNow(career)),
  };
}

function playerRows(
  world: World,
  ids: readonly Person["id"][],
  suspended: ReadonlySet<string>,
): PlayerRow[] {
  const contracts = contractsByPerson(world);
  return ids.flatMap((id) => {
    const [person, player] = [world.people[id], world.players[id]];
    return person && player
      ? [playerRow(person, player, contracts.get(id), suspended.has(id))]
      : [];
  });
}

export function playerView(career: Career, playerId: string): PlayerView | null {
  const { world } = career;
  const player = Object.values(world.players).find(({ personId }) => personId === playerId);
  const person = player && world.people[player.personId];
  if (!player || !person) return null;
  const contract = contractsByPerson(world).get(playerId);
  const club = contract && world.clubs[contract.clubId];
  const row = playerRow(person, player, contract, suspendedNow(career).has(playerId));
  const editions = career.editions
    .flatMap((edition) => {
      const found = edition.players[person.id];
      return found ? [{ edition, found }] : [];
    })
    .reverse();
  const open = editions.find(({ edition }) => !edition.final);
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
    seasons: editions.map(({ edition, found: { clubId, cautions: _, ban: __, ...numbers } }) => ({
      ...numbers,
      season: edition.season,
      club: cardOf(world, clubId),
    })),
    discipline: open
      ? {
          name: career.competitions.find(({ id }) => id === open.edition.competitionId)?.name ?? "",
          season: open.edition.season,
          ban: open.found.ban,
          cautions: open.found.cautions,
          limit: open.edition.regulation.cautionLimit,
        }
      : null,
  };
}

function contractsByPerson(world: World): Map<string, Contract> {
  return new Map(Object.values(world.contracts).map((contract) => [contract.personId, contract]));
}

function playerRow(
  person: Person,
  player: Player,
  contract: Contract | undefined,
  isSuspended: boolean,
): PlayerRow {
  const { morale } = player;
  return {
    id: person.id,
    name: person.name,
    birthDate: person.birthDate,
    positions: (Object.entries(player.positions) as [Position, number][])
      .sort(([, a], [, b]) => b - a)
      .map(([position, rating]) => ({
        position,
        level: familiarity(rating),
      })),
    fitness: Math.round(player.fitness / 100),
    morale:
      morale >= 7500 ? "excellent" : morale >= 6500 ? "good" : morale >= 4000 ? "fair" : "low",
    isSuspended,
    contract: contract ? { end: contract.end, monthlyWage: contract.monthlyWage } : null,
  };
}
