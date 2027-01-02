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
  type Side,
  type Stage,
  type StandingsRow,
} from "@mister/core";
import { fitnessAfter } from "./condition";
import { matchEnd, stageOf, standingsOf } from "./editions";
import { type LineupProblem, tacticInUse } from "./plan";
import { type ClubStanding, cardOf, clubStanding, type MatchView, matchView } from "./queries";
import {
  managerClubId,
  matchProblems,
  pendingMatch,
  playOther,
  suspendedIn,
  type TeamView,
  teamView,
} from "./season-match";

// What the interface may see about the matches and the seasons of the manager.

type PersonId = EntityId<"person">;
export type Outcome = "win" | "draw" | "loss";

const resultOf = ({ homeId, awayId, score }: EditionMatch): Result[] =>
  score ? [{ homeId, awayId, homeGoals: score.home, awayGoals: score.away }] : [];

/** Every result known at a moment. */
const resultsAt = ({ matches }: Edition, clock: Instant) =>
  matches.flatMap((match) => (matchEnd(match) <= clock ? resultOf(match) : []));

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

const editionOf = ({ editions }: Career, competitionId: string, season: number) =>
  editions.find((edition) => edition.competitionId === competitionId && edition.season === season);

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
  /** Null before the first match of the season. */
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
  const standings = standingsOf(edition);
  const suspended = suspendedIn(edition);
  const nameOf = (id: PersonId) => world.people[id]?.name ?? id;
  const clubOf = (clubId: EditionMatch["homeId"]): MatchClub => {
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
  const isOpen = career.match?.engineVersion === engineVersion;
  const squad = (teamId && world.teams[teamId]?.squad) || [];
  return {
    match: matchView(world, edition, match),
    competition: career.competitions.find(({ id }) => id === edition.competitionId)?.name ?? "",
    stadium: world.stadiums[match.stadiumId]?.name ?? "",
    side,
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

/** The matches that kick off together with the one of the manager, and the table before them. */
export interface RoundView {
  own: { homeId: string; awayId: string };
  /** In the order of the calendar, with the one of the manager among them. */
  matches: { home: ClubCard; away: ClubCard; isOwn: boolean; goals: RoundGoal[] }[];
  /** How many of the matchday are at another time. */
  others: number;
  clubs: ClubCard[];
  stage: Stage;
  lots: Edition["lots"];
  results: Result[];
}

export function roundView(career: Career): RoundView | null {
  const pending = pendingMatch(career);
  if (!pending) return null;
  const { edition, match: own } = pending;
  const { world } = career;
  const together = edition.matches.filter(({ kickoff }) => kickoff === own.kickoff);
  const matchday = edition.matches.filter((match) => match.matchday === own.matchday);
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
    clubs: edition.lots.map((id) => cardOf(world, id)),
    stage: stageOf(edition.regulation),
    lots: edition.lots,
    results: edition.matches.flatMap(resultOf),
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

/** The table if every match ended with these scores, in the order of `matches`. */
export function provisionalTable(
  { stage, lots, results, matches, clubs }: RoundView,
  scores: readonly { home: number; away: number }[],
): MovedRow[] {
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
  isForfeit: boolean;
  stats: MatchStats | null;
  /** The table when it ended. */
  table: MovedRow[];
  suspended: string[];
  /** The next matchday, which the suspended ones miss. */
  next: (MatchView & { days: number }) | null;
  /** From the most tired, as they ended the match. `isReady` says who is whole again for the next. */
  fitness: { id: PersonId; name: string; fitness: number; isReady: boolean }[];
  /** Every match of the matchday. */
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
  const stage = stageOf(edition.regulation);
  const end = matchEnd(match);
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
    isForfeit: match.forfeit !== undefined,
    stats: report?.stats ?? null,
    table: movedRows(
      computeStandings(stage, edition.lots, resultsAt(edition, match.kickoff)),
      computeStandings(stage, edition.lots, resultsAt(edition, end)),
      (id) => cardOf(world, id),
    ),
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
    matchday: edition.matches
      .filter((found) => found.matchday === matchday)
      .map((found) => ({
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
  season: number;
  champion: ClubCard;
  championPoints: number;
  /** Null when the club was not in it. */
  own: (StandingsRow & { position: number }) | null;
  /** Null in the seasons from before goals had authors. */
  topScorer: Scorer | null;
  ownScorer: Scorer | null;
  /** The first five and, after them, the club of the manager. */
  table: MovedRow[];
  clubs: number;
}

/** Closed seasons, newest first. */
export function historyView(career: Career): SeasonSummary[] {
  const ownId = managerClubId(career);
  return career.editions
    .flatMap((edition): SeasonSummary[] => {
      if (!edition.final) return [];
      const { championId, standings } = edition.final;
      const rows = movedRows(standings, standings, (id) => cardOf(career.world, id));
      const own = rows.find(({ clubId }) => clubId === ownId) ?? null;
      const scorers = scorersOf(career, edition, "goals");
      return [
        {
          competitionId: edition.competitionId,
          name: career.competitions.find(({ id }) => id === edition.competitionId)?.name ?? "",
          season: edition.season,
          champion: cardOf(career.world, championId),
          championPoints: standings.find(({ clubId }) => clubId === championId)?.points ?? 0,
          own,
          topScorer: scorers[0] ?? null,
          ownScorer: scorers.find(({ club }) => club.id === ownId) ?? null,
          table: [...rows.slice(0, 5), ...(own && own.position > 5 ? [own] : [])],
          clubs: rows.length,
        },
      ];
    })
    .reverse();
}
