import { computeStandings, type Result } from "@mister/competitions";
import {
  type Career,
  type ClubCard,
  type Edition,
  type EditionMatch,
  type EntityId,
  type Incident,
  type Instant,
  type MatchStats,
  type Moment,
  type Position,
  periodSchema,
  positionOf,
  type RoundRobinStage,
  type Score,
  type Side,
  type StandingsRow,
} from "@mister/core";
import {
  type Moves,
  movesOf,
  type NextSeason,
  nextSeason,
  type Prize,
  prizeOf,
  type TieReport,
  tieReport,
} from "./competition-queries";
import { fitnessAfter } from "./condition";
import { matchEnd } from "./editions";
import { type LineupProblem, tacticInUse } from "./plan";
import {
  type ClubRun,
  type ClubStanding,
  cardOf,
  championOf,
  clubRun,
  clubStanding,
  competitionName,
  type DivisionName,
  editionOf,
  type GroupName,
  groupNames,
  type MatchView,
  matchView,
} from "./queries";
import {
  managerClubId,
  matchProblems,
  pendingMatch,
  playOther,
  suspendedIn,
  type TeamView,
  teamView,
} from "./season-match";
import { groupIndex, groupStandings, resultOf, rulesOf, type TieMatch, tieOf } from "./stages";

// What the interface may see about the matches and the seasons of the manager.

type PersonId = EntityId<"person">;
export type Outcome = "win" | "draw" | "loss";

/** The stage of a match and the table it counts for, or undefined in a tie. */
function tableOf(edition: Edition, { stageId, homeId }: EditionMatch) {
  const stage = edition.stages.find(({ id }) => id === stageId);
  const rules = rulesOf(edition, stageId);
  if (!stage || rules.type !== "roundRobin") return undefined;
  const index = groupIndex(stage, homeId);
  const group = stage.groups[index] ?? [];
  const lots = edition.lots.filter((clubId) => group.includes(clubId));
  /** The results of the group known at a moment. */
  const resultsAt = (clock: Instant) =>
    edition.matches.flatMap((match) =>
      match.stageId === stageId && group.includes(match.homeId) && matchEnd(match) <= clock
        ? resultOf(match)
        : [],
    );
  return { stage, rules, index, lots, resultsAt };
}

/** The matches that go together on a matchday: in groups, only the ones of the same group. */
function neighborsOf(edition: Edition, own: EditionMatch): EditionMatch[] {
  const table = tableOf(edition, own);
  return edition.matches.filter(
    ({ matchday, homeId }) => matchday === own.matchday && (!table || table.lots.includes(homeId)),
  );
}

/** The last five results of a club, oldest first. */
function formOf({ matches }: Edition, clubId: string): Outcome[] {
  return matches
    .flatMap(({ homeId, awayId, score }): Outcome[] => {
      if (!score || (homeId !== clubId && awayId !== clubId)) return [];
      const lead = homeId === clubId ? score.home - score.away : score.away - score.home;
      return [lead > 0 ? "win" : lead < 0 ? "loss" : "draw"];
    })
    .slice(-5);
}

export interface Scorer {
  id: PersonId;
  name: string;
  club: ClubCard;
  goals: number;
  assists: number;
  played: number;
}

/** Who scored or made the most, with whoever has neither left out. */
export function scorersOf(
  { world }: Career,
  { players }: Pick<Edition, "players">,
  by: "goals" | "assists",
): Scorer[] {
  const other = by === "goals" ? "assists" : "goals";
  return (Object.entries(players) as [PersonId, Edition["players"][PersonId]][])
    .filter(([, player]) => player[by] > 0)
    .sort(
      ([idA, a], [idB, b]) =>
        b[by] - a[by] || b[other] - a[other] || a.played - b.played || (idA < idB ? -1 : 1),
    )
    .map(([id, { clubId, goals, assists, played }]) => ({
      id,
      name: world.people[id]?.name ?? id,
      club: cardOf(world, clubId),
      goals,
      assists,
      played,
    }));
}

export const scorersLimit = 20;

export function scorersView(
  career: Career,
  competitionId: string,
  season: number,
  by: "goals" | "assists",
): Scorer[] {
  const edition = editionOf(career, competitionId, season);
  return edition ? scorersOf(career, edition, by).slice(0, scorersLimit) : [];
}

export interface MatchClub {
  club: ClubCard;
  /** In the last table it was in. Null before the first match of the season. */
  standing: (ClubStanding & StandingsRow) | null;
  form: Outcome[];
  topScorer: { name: string; goals: number } | null;
  suspended: string[];
}

/** What the manager sees before a match, or after leaving one halfway. */
export interface PreMatch {
  match: MatchView;
  competition: string;
  stadium: string;
  side: Side;
  /** Null in a match for points. */
  tie: (Pick<TieMatch, "leg" | "first" | "level"> & { prize: Prize | null }) | null;
  home: MatchClub;
  away: MatchClub;
  formation: string;
  starters: {
    /** Null in an empty place. */
    id: PersonId | null;
    name: string;
    position: Position;
    fitness: number;
    isSuspended: boolean;
  }[];
  problems: LineupProblem[];
  /** A name for each player in the problems. */
  names: Record<string, string>;
  /** Yellow cards that suspend. */
  cautionLimit: number;
  assistantSubstitutes: boolean;
  /** Where the manager left it. */
  open: { moment: Moment | null; score: { home: number; away: number } } | null;
  /** It was left in another version of the game, and has to start over. */
  isOutdated: boolean;
}

export function preMatchView(career: Career, engineVersion: number): PreMatch | null {
  const pending = pendingMatch(career);
  if (!pending) return null;
  const { edition, match, side } = pending;
  const { world, plan, teamId } = career;
  const suspended = suspendedIn(edition);
  const nameOf = (id: PersonId) => world.people[id]?.name ?? id;
  const clubOf = (clubId: EditionMatch["homeId"]): MatchClub => {
    const stage = edition.stages.findLast(
      (stage) => rulesOf(edition, stage.id).type === "roundRobin" && groupIndex(stage, clubId) >= 0,
    );
    const standings = stage ? groupStandings(edition, stage, groupIndex(stage, clubId)) : [];
    const standing = clubStanding(standings, clubId);
    const row = standings.find((row) => row.clubId === clubId);
    const scorer = scorersOf(career, edition, "goals").find(({ club }) => club.id === clubId);
    return {
      club: cardOf(world, clubId),
      standing: standing && row && row.played > 0 ? { ...row, ...standing } : null,
      form: formOf(edition, clubId),
      topScorer: scorer ? { name: scorer.name, goals: scorer.goals } : null,
      suspended: Object.entries(edition.players).flatMap(([id, player]) =>
        player.clubId === clubId && player.ban > 0 ? [nameOf(id as PersonId)] : [],
      ),
    };
  };
  const tactic = tacticInUse(plan);
  const tie = tieOf(edition, match);
  const isOpen = career.match?.engineVersion === engineVersion;
  const squad = (teamId && world.teams[teamId]?.squad) || [];
  return {
    match: matchView(world, edition, match),
    competition: career.competitions.find(({ id }) => id === edition.competitionId)?.name ?? "",
    stadium: world.stadiums[match.stadiumId]?.name ?? "",
    side,
    tie: tie
      ? {
          leg: tie.leg,
          first: tie.first,
          level: tie.level,
          prize: prizeOf(career, edition.regulation, rulesOf(edition, match.stageId)),
        }
      : null,
    home: clubOf(match.homeId),
    away: clubOf(match.awayId),
    formation: tactic.formation,
    starters: tactic.slots.map((slot, index) => {
      const id = plan.lineup.starters[index] ?? null;
      return {
        id,
        name: id ? nameOf(id) : "",
        position: positionOf(slot, index),
        fitness: Math.round(((id && world.players[id]?.fitness) || 0) / 100),
        isSuspended: id !== null && suspended.has(id),
      };
    }),
    problems: matchProblems(career),
    names: Object.fromEntries(
      [...squad, ...plan.lineup.starters, ...plan.lineup.bench].flatMap((id) =>
        id ? [[id, nameOf(id)]] : [],
      ),
    ),
    cautionLimit: edition.regulation.cautionLimit,
    assistantSubstitutes: plan.assistantSubstitutes,
    open:
      isOpen && career.match ? { moment: career.match.watched, score: career.match.score } : null,
    isOutdated: career.match !== null && !isOpen,
  };
}

export interface RoundGoal {
  side: Side;
  period: Incident["period"];
  minute: number;
  name: string;
}

/**
 * The matches that kick off together with the one of the manager, and the table before them. When
 * the stage has groups, only the ones of the same group.
 */
export interface RoundView {
  own: { homeId: string; awayId: string };
  /** In the order of the calendar, with the one of the manager among them. */
  matches: { home: ClubCard; away: ClubCard; isOwn: boolean; goals: RoundGoal[] }[];
  /** How many of the matchday are at another time. */
  others: number;
  clubs: ClubCard[];
  /** Null in a tie. */
  table: { stage: RoundRobinStage; lots: Edition["lots"]; results: Result[] } | null;
  /** Goals of the first leg, for who plays at home in this match and for the other. */
  first: Score | null;
}

export function roundView(career: Career): RoundView | null {
  const pending = pendingMatch(career);
  if (!pending) return null;
  const { edition, match: own } = pending;
  const { world } = career;
  const matchday = neighborsOf(edition, own);
  const together = matchday.filter(({ kickoff }) => kickoff === own.kickoff);
  const table = tableOf(edition, own);
  return {
    own: { homeId: own.homeId, awayId: own.awayId },
    matches: together.map((match) => {
      const isOwn = match === own;
      const { incidents } = isOwn ? { incidents: [] } : playOther(career, edition, match).record;
      return {
        home: cardOf(world, match.homeId),
        away: cardOf(world, match.awayId),
        isOwn,
        goals: incidents.flatMap((found) =>
          found.type === "goal"
            ? [
                {
                  side: found.side,
                  period: found.period,
                  minute: found.minute,
                  name: world.people[found.playerId]?.name ?? "",
                },
              ]
            : [],
        ),
      };
    }),
    others: matchday.filter((match) => !together.includes(match)).length,
    clubs: (table?.lots ?? []).map((id) => cardOf(world, id)),
    table: table
      ? { stage: table.rules, lots: table.lots, results: table.resultsAt(career.clock) }
      : null,
    first: tieOf(edition, own)?.first ?? null,
  };
}

const periodOrder = (period: Incident["period"]) => periodSchema.options.indexOf(period);

/** The goals of the other matches until the same minute as the one of the manager. */
export function goalsUntil(goals: readonly RoundGoal[], moment: Moment | "end"): RoundGoal[] {
  if (moment === "end") return [...goals];
  const now = periodOrder(moment.period);
  const minute = Math.floor(moment.time / 60_000) + 1;
  return goals.filter((goal) => {
    const order = periodOrder(goal.period);
    return order < now || (order === now && (moment.isBreak || goal.minute <= minute));
  });
}

export type MovedRow = StandingsRow & {
  club: ClubCard;
  position: number;
  /** Places won since before the matches, or lost when negative. */
  moved: number;
};

function movedRows(
  before: readonly StandingsRow[],
  after: readonly StandingsRow[],
  cardOf: (id: EditionMatch["homeId"]) => ClubCard,
): MovedRow[] {
  return after.map((row, index) => ({
    ...row,
    club: cardOf(row.clubId),
    position: index + 1,
    moved: before.findIndex(({ clubId }) => clubId === row.clubId) - index,
  }));
}

/** The table if every match ended with these scores, in the order of `matches`. Empty in a tie. */
export function provisionalTable(
  { table, matches, clubs }: RoundView,
  scores: readonly Score[],
): MovedRow[] {
  if (!table) return [];
  const { stage, lots, results } = table;
  const now = matches.flatMap(({ home, away }, index): Result[] => {
    const score = scores[index];
    if (!score) return [];
    return [{ homeId: home.id, awayId: away.id, homeGoals: score.home, awayGoals: score.away }];
  });
  const cards = new Map(clubs.map((club) => [club.id, club]));
  return movedRows(
    computeStandings(stage, lots, results),
    computeStandings(stage, lots, [...results, ...now]),
    (id) => cards.get(id) as ClubCard,
  );
}

/** What is left of a match of the manager once it ends. */
export interface ReportView {
  match: MatchView;
  competition: string;
  stadium: string;
  side: Side;
  home: TeamView;
  away: TeamView;
  incidents: Incident[];
  /** Every kick of a shootout, in order. */
  kicks: { side: Side; name: string; scored: boolean }[];
  isForfeit: boolean;
  stats: MatchStats | null;
  /** The table when it ended. Empty in a tie. */
  table: MovedRow[];
  /** Null in a match for points. */
  tie: TieReport | null;
  /** How far the club got in the edition, as it is now. */
  run: ClubRun | null;
  suspended: string[];
  /** The next matchday, which the suspended ones miss. */
  next: (MatchView & { days: number }) | null;
  /** From the most tired, as they ended the match. `isReady` says who is whole again for the next. */
  fitness: { id: PersonId; name: string; fitness: number; isReady: boolean }[];
  /** Every match of the matchday, in the same group when there are several. */
  matchday: { match: MatchView; goals: RoundGoal[] }[];
}

export function reportView(
  career: Career,
  competitionId: string,
  season: number,
  matchday: number,
): ReportView | null {
  const edition = editionOf(career, competitionId, season);
  const clubId = managerClubId(career);
  const own = edition?.matches.filter(
    ({ homeId, awayId }) => homeId === clubId || awayId === clubId,
  );
  const index = own?.findIndex((match) => match.matchday === matchday) ?? -1;
  const match = own?.[index];
  if (!edition || !own || !match?.score) return null;
  const { world } = career;
  const { report } = match;
  const side = match.homeId === clubId ? "home" : "away";
  const next = own[index + 1];
  const days = next ? Math.round((next.kickoff - match.kickoff) / 86_400_000) : 0;
  const table = tableOf(edition, match);
  const nameOf = (id: PersonId) => world.people[id]?.name ?? id;
  const none = { lineup: [], bench: [] };
  return {
    match: matchView(world, edition, match),
    competition: career.competitions.find(({ id }) => id === competitionId)?.name ?? "",
    stadium: world.stadiums[match.stadiumId]?.name ?? "",
    side,
    home: teamView(career, match.homeId, report?.home ?? none),
    away: teamView(career, match.awayId, report?.away ?? none),
    incidents: match.incidents ?? [],
    kicks: (report?.kicks ?? []).map(({ side, playerId, scored }) => ({
      side,
      name: nameOf(playerId),
      scored,
    })),
    isForfeit: match.forfeit !== undefined,
    stats: report?.stats ?? null,
    table: table
      ? movedRows(
          computeStandings(table.rules, table.lots, table.resultsAt(match.kickoff)),
          computeStandings(table.rules, table.lots, table.resultsAt(matchEnd(match))),
          (id) => cardOf(world, id),
        )
      : [],
    tie: tieReport(career, edition, match),
    run: clubRun(career, edition, clubId),
    suspended: (report?.suspended ?? []).map(nameOf),
    next: next ? { ...matchView(world, edition, next), days } : null,
    fitness: (report?.fitness ?? [])
      .map(({ id, fitness }) => {
        const player = world.players[id];
        const then = player ? fitnessAfter(player, fitness, days) : fitness;
        return {
          id,
          name: nameOf(id),
          fitness: Math.round(fitness / 100),
          isReady: Math.round(then / 100) >= 100,
        };
      })
      .sort((a, b) => a.fitness - b.fitness),
    matchday: neighborsOf(edition, match).map((found) => ({
      match: matchView(world, edition, found),
      goals: (found.incidents ?? []).flatMap((incident) =>
        incident.type === "goal"
          ? [
              {
                side: incident.side,
                period: incident.period,
                minute: incident.minute,
                name: nameOf(incident.playerId),
              },
            ]
          : [],
      ),
    })),
  };
}

/** One closed season, as the history and its own screen show it. */
export interface SeasonSummary {
  competitionId: string;
  name: string;
  shortName: string;
  season: number;
  /** Null in a competition that only gives access to another. */
  champion: ClubCard | null;
  /** Null when a final decided it. */
  championPoints: number | null;
  /** Null when the club was not in it. */
  own: (StandingsRow & { position: number }) | null;
  run: ClubRun | null;
  /** Null in the seasons from before goals had authors. */
  topScorer: Scorer | null;
  ownScorer: Scorer | null;
  /** The first five of the first stage and, after them, the club of the manager. */
  table: MovedRow[];
  /** When the first stage has groups, the one in the table. */
  group: GroupName | null;
  clubs: number;
}

function seasonSummary(career: Career, edition: Edition): SeasonSummary[] {
  if (!edition.final) return [];
  const { competitionId, season, stages, lots } = edition;
  const [stage] = stages;
  if (!stage) return [];
  const ownId = managerClubId(career);
  const won = championOf(career, edition);
  const group = Math.max(
    0,
    groupIndex(stage, ownId) < 0 ? groupIndex(stage, won?.champion.id) : groupIndex(stage, ownId),
  );
  const standings = groupStandings(edition, stage, group);
  const rows = movedRows(standings, standings, (id) => cardOf(career.world, id));
  const own = rows.find(({ clubId }) => clubId === ownId) ?? null;
  const scorers = scorersOf(career, edition, "goals");
  return [
    {
      competitionId,
      name: career.competitions.find(({ id }) => id === competitionId)?.name ?? "",
      shortName: competitionName(career, competitionId),
      season,
      champion: won?.champion ?? null,
      championPoints: won?.points ?? null,
      own,
      run: clubRun(career, edition, ownId),
      topScorer: scorers[0] ?? null,
      ownScorer: scorers.find(({ club }) => club.id === ownId) ?? null,
      table: [...rows.slice(0, 5), ...(own && own.position > 5 ? [own] : [])],
      group: groupNames(rulesOf(edition, stage.id), stage.groups.length)[group] ?? null,
      clubs: lots.length,
    },
  ];
}

/** Closed seasons of the club of the manager, newest first. */
export function historyView(career: Career): SeasonSummary[] {
  const ownId = managerClubId(career);
  return career.editions
    .filter(({ lots }) => !ownId || lots.includes(ownId))
    .flatMap((edition) => seasonSummary(career, edition))
    .reverse();
}

/** One closed season of any division, with who leaves it and what it is like next. */
export interface SeasonView extends SeasonSummary {
  moves: Moves[];
  next: NextSeason | null;
  /** The ones closed in the same season, this one among them. */
  divisions: DivisionName[];
}

export function seasonView(
  career: Career,
  competitionId: string,
  season: number,
): SeasonView | null {
  const edition = editionOf(career, competitionId, season);
  const [summary] = edition ? seasonSummary(career, edition) : [];
  if (!edition || !summary) return null;
  const isClosed = (id: string) => editionOf(career, id, season)?.final !== undefined;
  return {
    ...summary,
    moves: movesOf(career, edition),
    next: nextSeason(career, edition),
    divisions: career.competitions.flatMap(({ id }) =>
      isClosed(id) ? [{ id, name: competitionName(career, id) }] : [],
    ),
  };
}
