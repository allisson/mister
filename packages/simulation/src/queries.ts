import {
  type Attribute,
  attributeGroups,
  type Career,
  type CareerTitle,
  type Club,
  type ClubCard,
  type Competition,
  type Contract,
  calendarDateSchema,
  careerTitle,
  clubCard,
  dayNumber,
  type Edition,
  type EditionMatch,
  engineVersion,
  type Instant,
  type Message,
  type Money,
  morning,
  type Person,
  type Player,
  type Position,
  type Region,
  type Score,
  type SeasonPlayer,
  type Stage,
  type StandingsRow,
  type World,
} from "@mister/core";
import { contractsByPerson } from "./contracts";
import { endingContracts, gameEvents, yearOf } from "./events";
import { windowDays } from "./market-queries";
import { careerStart } from "./new-career";
import { familiarity } from "./plan";
import { managerClubId, nextManagerMatch, pendingMatch, suspendedIn } from "./season-match";
import { groupIndex, groupStandings, lastStageOf, rulesOf } from "./stages";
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
  /** Where the match is in the competition. */
  stage: {
    id: string;
    type: Stage["type"];
    isFirst: boolean;
    /** Counted from the start of the stage, so in a tie it is the leg. */
    matchday: number;
  };
  kickoff: Instant;
  home: ClubCard;
  away: ClubCard;
  /** Null until the match ends. */
  score: Score | null;
  /** Only when it went to kicks. */
  shootout: Score | null;
  /** Only the matches of the manager have one, and not in the oldest seasons. */
  hasReport: boolean;
}

/** How the club of the manager is doing. */
export type ClubStanding = { position: number } & Pick<StandingsRow, "points" | "played">;

/** How far a club got in an edition. */
export interface ClubRun {
  /** The last stage that it got to. */
  stageId: string;
  stageType: Stage["type"];
  /** The group of its last table, when there are several. */
  group: GroupName | null;
  /** In that table. */
  standing: ClubStanding | null;
  /** "over" is for a club without another match that stays in the division. */
  status: "open" | "promoted" | "relegated" | "over";
  /** The division where it plays next. */
  to: string | null;
}
/** A letter from 0, and a name when the regulation has one. */
export interface GroupName {
  index: number;
  name: string | null;
}

/** The competition of the open season, as Home shows it. */
export interface LeagueSummary {
  id: string;
  name: string;
  /** For places without room for the name. */
  shortName: string;
  season: number;
  /** Without an edition: it could not be held, or the career arrived after its first match. */
  state: "held" | "notHeld" | "nextSeason";
  /** Null when the club is not in it, like the matches. */
  standing: ClubStanding | null;
  run: ClubRun | null;
  next: MatchView | null;
  last: MatchView | null;
  /** How many divisions the career has. */
  divisions: number;
}

/** A stage of an edition, started or not. */
export interface StageSummary {
  id: string;
  type: Stage["type"];
  isStarted: boolean;
  /** Empty when everybody is in the same table. */
  groups: GroupName[];
  /** Where the club of the manager is. */
  ownGroup: number | null;
  /** The first and the last matchday, as the matches count them. Null before it starts. */
  matchdays: { first: number; last: number } | null;
  /** The last matchday with a score, or the first. */
  matchday: number;
}

export interface CompetitionView {
  id: string;
  name: string;
  shortName: string;
  /** Seasons with an edition, newest first. */
  seasons: number[];
  /** Null before the first edition. */
  edition: {
    season: number;
    stages: StageSummary[];
    /** Whether it ended, with the champion and who changes division. */
    isClosed: boolean;
    /**
     * The stage that matters now: the last one with the club of the manager. Without it, the last of
     * all, or the first once the edition ended.
     */
    stageId: string;
    champion: ClubCard | null;
    /** Null when a final decided it. */
    championPoints: number | null;
  } | null;
}

/** What a message about the end of an edition says. */
export interface EditionResult {
  id: string;
  name: string;
  season: number;
  champion: ClubCard | null;
  /** Null when a final decided it. */
  championPoints: number | null;
  clubs: number;
  /** Month and day from which the next edition may start, such as 03-08. */
  nextFrom: string;
  /** Whether clubs go from it to other divisions. */
  hasMoves: boolean;
  standing: ClubStanding | null;
  run: ClubRun | null;
}

/** What a message about a negotiation says. */
export interface DealNews {
  id: number;
  name: string;
  club: string | null;
  amount: Money | null;
}

type MessageHeader = Omit<Message, "personIds" | "editionId" | "deal"> & {
  result: EditionResult | null;
  deal: DealNews | null;
};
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
  const { matchday, kickoff, homeId, awayId, score, shootout, report, stageId } = match;
  const index = edition.stages.findIndex(({ id }) => id === stageId);
  return {
    competitionId,
    season,
    matchday,
    stage: {
      id: stageId,
      type: rulesOf(edition, stageId).type,
      isFirst: index === 0,
      matchday: matchday - (edition.stages[index]?.firstMatchday ?? 1) + 1,
    },
    kickoff,
    home: cardOf(world, homeId),
    away: cardOf(world, awayId),
    score: score ?? null,
    shootout: shootout ?? null,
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

export const editionOf = ({ editions }: Career, competitionId: string, season: number) =>
  editions.find((edition) => edition.competitionId === competitionId && edition.season === season);

/** As short as it gets. */
export function competitionName({ competitions }: Pick<Career, "competitions">, id?: string) {
  const found = competitions.find((competition) => competition.id === id);
  return found?.shortName ?? found?.name ?? "";
}

/** The groups of a stage by name. Empty when there is only one. */
export function groupNames(stage: Stage, count: number): GroupName[] {
  if (stage.type === "knockout" || count < 2) return [];
  const names = stage.groups?.by === "region" ? stage.groups.names : undefined;
  return Array.from({ length: count }, (_, index) => ({ index, name: names?.[index] ?? null }));
}

/** Null when the club is not in the edition. */
export function clubRun(
  career: Pick<Career, "competitions">,
  edition: Edition,
  clubId: string | undefined,
): ClubRun | null {
  const last = lastStageOf(edition, clubId);
  if (!last) return null;
  const isTable = ({ id }: { id: string }) => rulesOf(edition, id).type === "roundRobin";
  const table = edition.stages.findLast(
    (stage) => isTable(stage) && groupIndex(stage, clubId) >= 0,
  );
  const index = table ? groupIndex(table, clubId) : -1;
  const output = edition.regulation.outputs.find(
    ({ stageId, first, last, award }) =>
      award !== "champion" &&
      edition.stages
        .find(({ id }) => id === stageId)
        ?.order?.some((group) => group.slice(first - 1, last).some((id) => id === clubId)),
  );
  return {
    stageId: last.id,
    stageType: rulesOf(edition, last.id).type,
    group: table
      ? (groupNames(rulesOf(edition, table.id), table.groups.length)[index] ?? null)
      : null,
    standing: table ? clubStanding(groupStandings(edition, table, index), clubId) : null,
    status:
      output?.award === "promotion"
        ? "promoted"
        : output
          ? "relegated"
          : last.order
            ? "over"
            : "open",
    to: output ? competitionName(career, output.to) : null,
  };
}

/** The division of the manager in a season: the one that was held with the club, or the first. */
function ownCompetition(career: Career, season: number) {
  const clubId = managerClubId(career);
  const own = career.editions.find(
    (edition) => edition.season === season && clubId && edition.lots.includes(clubId),
  );
  return career.competitions.find(({ id }) => id === own?.competitionId) ?? career.competitions[0];
}

export function leagueSummary(career: Career): LeagueSummary | null {
  const { timeZone } = careerTitle(career);
  const year = yearOf({ at: career.clock }, timeZone);
  const season = Number(year);
  const competition = ownCompetition(career, season);
  if (!competition) return null;
  const { id, name, shortName = name } = competition;
  const divisions = career.competitions.length;
  const edition = editionOf(career, id, season);
  if (!edition) {
    const isNotHeld = career.messages.some(
      (message) => message.type === "leagueNotHeld" && yearOf(message, timeZone) === year,
    );
    const state = isNotHeld ? "notHeld" : "nextSeason";
    const nothing = { standing: null, run: null, next: null, last: null };
    return { id, name, shortName, season, state, ...nothing, divisions };
  }
  const matches = managerMatches({ ...career, editions: [edition] });
  const run = clubRun(career, edition, managerClubId(career));
  return {
    id,
    name,
    shortName,
    season,
    state: "held",
    standing: run?.standing ?? null,
    run,
    next: matches.find(({ score }) => !score) ?? null,
    last: matches.findLast(({ score }) => score) ?? null,
    divisions,
  };
}

/** The champion, with its points when they are what decided it. */
export function championOf(
  { world }: Pick<Career, "world">,
  edition: Edition,
): { champion: ClubCard; points: number | null } | null {
  const { final, regulation, stages } = edition;
  if (!final?.championId) return null;
  const output = regulation.outputs.find(({ award }) => award === "champion");
  const stage = stages.find(({ id }) => id === output?.stageId);
  const rows = stage ? groupStandings(edition, stage, 0) : [];
  return {
    champion: cardOf(world, final.championId),
    points: rows.find(({ clubId }) => clubId === final.championId)?.points ?? null,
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
  const { id, name, shortName = name } = competition;
  const editions = career.editions.filter((edition) => edition.competitionId === id).reverse();
  const seasons = editions.map(({ season }) => season);
  const edition = editions.find((edition) => edition.season === season) ?? editions[0];
  if (!edition) return { id, name, shortName, seasons, edition: null };
  const clubId = managerClubId(career);
  const stages = edition.regulation.stages.map((rules): StageSummary => {
    const stage = edition.stages.find(({ id }) => id === rules.id);
    const matches = edition.matches.filter(({ stageId }) => stageId === rules.id);
    const days = matches.map(({ matchday }) => matchday);
    const played = matches.flatMap(({ matchday, score }) => (score ? [matchday] : []));
    const own = stage ? groupIndex(stage, clubId) : -1;
    const first = stage?.firstMatchday ?? 1;
    return {
      id: rules.id,
      type: rules.type,
      isStarted: stage !== undefined,
      groups: groupNames(rules, stage?.groups.length ?? 0),
      ownGroup: own < 0 ? null : own,
      matchdays: stage ? { first, last: Math.max(...days) } : null,
      matchday: Math.max(first, ...played),
    };
  });
  const last =
    lastStageOf(edition, clubId) ?? (edition.final ? edition.stages[0] : edition.stages.at(-1));
  const won = championOf(career, edition);
  return {
    id,
    name,
    shortName,
    seasons,
    edition: {
      season: edition.season,
      stages,
      isClosed: edition.final !== undefined,
      stageId: last?.id ?? "",
      champion: won?.champion ?? null,
      championPoints: won?.points ?? null,
    },
  };
}

/** The matches of one matchday, in order of kickoff. With a group, only the ones in it. */
export function matchdayView(
  career: Career,
  competitionId: string,
  season: number,
  matchday: number,
  group?: number,
): MatchView[] {
  const edition = editionOf(career, competitionId, season);
  if (!edition) return [];
  const isAsked = ({ stageId, homeId }: EditionMatch) => {
    const stage = edition.stages.find(({ id }) => id === stageId);
    return group === undefined || (stage && groupIndex(stage, homeId) === group);
  };
  return edition.matches
    .filter((match) => match.matchday === matchday && isAsked(match))
    .map((match) => matchView(career.world, edition, match));
}

function editionResult(career: Career, editionId: Message["editionId"]): EditionResult | null {
  const edition = career.editions.find(({ id }) => id === editionId);
  const competition = career.competitions.find(({ id }) => id === edition?.competitionId);
  if (!edition?.final || !competition) return null;
  const won = championOf(career, edition);
  const run = clubRun(career, edition, managerClubId(career));
  return {
    id: competition.id,
    name: competition.name,
    season: edition.season,
    champion: won?.champion ?? null,
    championPoints: won?.points ?? null,
    clubs: edition.lots.length,
    nextFrom: edition.regulation.stages[0]?.calendar.from ?? "",
    hasMoves: edition.regulation.outputs.some(({ to }) => to),
    standing: run?.standing ?? null,
    run,
  };
}

function dealNews({ world }: Career, { deal, personIds }: Message): DealNews | null {
  if (!deal) return null;
  const [personId] = personIds;
  return {
    id: deal.id,
    name: (personId && world.people[personId]?.name) ?? "",
    club: (deal.clubId && world.clubs[deal.clubId]?.name) ?? null,
    amount: deal.amount ?? null,
  };
}

/** Newest first. */
export function messageList(career: Career): MessageItem[] {
  return career.messages
    .map(({ personIds, editionId, deal, ...message }) => ({
      ...message,
      count: personIds.length,
      result: editionResult(career, editionId),
      deal: dealNews(career, { ...message, personIds, ...(deal && { deal }) }),
    }))
    .reverse();
}

export function messageView(career: Career, id: number): MessageView | null {
  const found = career.messages.find((message) => message.id === id);
  if (!found) return null;
  const { personIds, editionId, deal: _, ...message } = found;
  const players = playerRows(career.world, personIds, suspendedNow(career));
  return {
    ...message,
    players,
    result: editionResult(career, editionId),
    deal: dealNews(career, found),
  };
}

/** What happened and what is scheduled, in order. */
export function calendarView(career: Career): CalendarItem[] {
  const { timeZone } = careerTitle(career);
  // Negotiations have their own screen.
  const past = career.messages
    .filter(({ deal }) => !deal)
    .map(({ at, type, personIds }) => ({ at, type, count: personIds.length }));
  const matches = managerMatches(career).map((match) => ({
    at: match.kickoff,
    type: "match",
    count: 0,
    match,
  }));
  // The next match is already in the list.
  const isShown = (event: { type: string }) => isStop(event) && event.type !== "kickoff";
  const isNews = ({ type }: { type: string }) => type === "marketNews";
  const future = career.queue
    .filter((event) => isShown(event) && !isNews(event))
    .map(({ at, type }) => {
      // Both dates say the same.
      if (type !== "contractsEnding" && type !== "contractsHalfway") return { at, type, count: 0 };
      const count = endingContracts(career, yearOf({ at }, timeZone)).length;
      return { at, type: "contractsEnding", count };
    });
  const year = Number(yearOf({ at: career.clock }, timeZone));
  const windows = [year, year + 1]
    .flatMap(windowDays)
    .map(({ type, date }) => ({
      at: morning(dayNumber(calendarDateSchema.parse(date)), timeZone),
      type,
      count: 0,
    }))
    .filter(({ at }) => at > careerStart);
  const start = { at: careerStart, type: "careerStart", count: 0 };
  return [start, ...past, ...matches, ...windows, ...future].sort((a, b) => a.at - b.at);
}

export type ClubListItem = ClubCard & {
  capacity: number;
  /** Whether a career can start here. */
  playable: boolean;
  region: { id: string; name: string };
  /** The ID of the competition that it plays this season. Null when it is in none. */
  divisionId: string | null;
};
/** A division and who is in it. */
export type Division = { id: string; name: string; clubIds: readonly string[] };
export type DivisionName = Pick<Division, "id" | "name">;
export interface ClubList {
  /** From the first to the last. */
  divisions: DivisionName[];
  /** In no particular order. */
  clubs: ClubListItem[];
}

/** The divisions as they start, for a career that does not exist yet. */
export const firstDivisions = (competitions: readonly Competition[]): Division[] =>
  competitions.map(({ id, name, shortName, regulations }) => ({
    id,
    name: shortName ?? name,
    clubIds: (regulations[0]?.stages[0]?.berths ?? []).flatMap((berth) =>
      berth.from === "list" ? berth.clubIds : [],
    ),
  }));

/** The divisions of the newest season. */
export const openDivisions = ({ competitions, editions }: Career): Division[] =>
  competitions.flatMap(({ id, name, shortName = name }) => {
    const edition = editions.findLast(({ competitionId }) => competitionId === id);
    return edition ? [{ id, name: shortName, clubIds: edition.lots }] : [];
  });

export function clubList(world: World, divisions: readonly Division[]): ClubList {
  const divisionOf = new Map(
    divisions.flatMap(({ id, clubIds }) => clubIds.map((clubId) => [clubId, id] as const)),
  );
  return {
    divisions: divisions.map(({ id, name }) => ({ id, name })),
    clubs: Object.values(world.clubs).map((club) => {
      const region = world.regions[world.cities[club.cityId]?.regionId as Region["id"]];
      return {
        ...clubCard(world, club),
        capacity: world.stadiums[club.stadiumId]?.capacity ?? 0,
        playable: seniorTeam(world, club.id) !== undefined,
        region: { id: region?.id ?? "", name: region?.name ?? "" },
        divisionId: divisionOf.get(club.id) ?? null,
      };
    }),
  };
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
