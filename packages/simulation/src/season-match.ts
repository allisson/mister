import {
  benchLimit,
  type Career,
  type Club,
  clubCard,
  type Edition,
  type EditionMatch,
  type EntityId,
  type Lineup,
  type MatchChanges,
  type Plan,
  type Player,
  type Side,
} from "@mister/core";
import {
  chooseTeam,
  type MatchInput,
  type MatchTeam,
  playReduced,
  standardPitch,
  standardRules,
} from "@mister/match-engine";
import { unregisteredIn } from "./contracts";
import { playWhole } from "./live-match";
import { type PlayedMatch, recordReduced, recordWhole, unplayed } from "./match-record";
import { lineupProblems, squadOf, suggestLineup, tacticInUse, teamFrom } from "./plan";
import { tieOf } from "./stages";
import { seniorTeam } from "./teams";

export const managerClubId = ({ world, teamId }: Pick<Career, "world" | "teamId">) =>
  teamId ? world.teams[teamId]?.clubId : undefined;

export interface SeasonMatch {
  edition: Edition;
  match: EditionMatch;
  /** Where the club of the manager plays. */
  side: Side;
}

/** The next match of the manager without a score. */
export function nextManagerMatch(
  career: Pick<Career, "world" | "teamId" | "editions">,
): SeasonMatch | undefined {
  const clubId = managerClubId(career);
  if (!clubId) return undefined;
  let next: SeasonMatch | undefined;
  for (const edition of career.editions) {
    if (edition.final) continue;
    const match = edition.matches.find(
      ({ score, homeId, awayId }) => !score && (homeId === clubId || awayId === clubId),
    );
    if (!match || (next && next.match.kickoff <= match.kickoff)) continue;
    next = { edition, match, side: match.homeId === clubId ? "home" : "away" };
  }
  return next;
}

/** The match of the manager that is about to start. The calendar waits for it. */
export function pendingMatch(career: Career): SeasonMatch | undefined {
  const next = nextManagerMatch(career);
  return next && next.match.kickoff <= career.clock ? next : undefined;
}

/** Who cannot play in an edition. */
export const suspendedIn = (edition: Pick<Edition, "players"> | undefined): Set<string> =>
  new Set(Object.entries(edition?.players ?? {}).flatMap(([id, { ban }]) => (ban > 0 ? [id] : [])));

/** Who of the manager's squad is not registered for a match yet. By default, the next one. */
export function unregisteredFor(career: Career, next = nextManagerMatch(career)): Set<string> {
  const clubId = managerClubId(career);
  return next && clubId
    ? unregisteredIn(career, next.edition, next.match.kickoff, clubId)
    : new Set();
}

/** What keeps the manager's lineup out of the next match. */
export function matchProblems(career: Career, lineup: Lineup = career.plan.lineup) {
  const ids = new Set(squadOf(career).map(({ personId }) => personId));
  const next = nextManagerMatch(career);
  return lineupProblems(lineup, ids, suspendedIn(next?.edition), unregisteredFor(career, next));
}

/** Who can play the next match. */
export function availableSquad(career: Career): Player[] {
  const next = nextManagerMatch(career);
  const absent = new Set([...suspendedIn(next?.edition), ...unregisteredFor(career, next)]);
  return squadOf(career).filter(({ personId }) => !absent.has(personId));
}

/** The assistant replaces only who cannot play. */
export function fixLineup(career: Career): Lineup {
  const { plan } = career;
  const { lineup } = plan;
  const squad = availableSquad(career);
  const fit = new Set(squad.map(({ personId }) => personId));
  const isFit = (id: EntityId<"person"> | null): id is EntityId<"person"> =>
    id !== null && fit.has(id);
  const starters = lineup.starters.map((id) => (isFit(id) ? id : null));
  const free = squad.filter(({ personId }) => !starters.includes(personId));
  const suggestion = suggestLineup(free, tacticInUse(plan), starters);
  const chosen = new Set(suggestion.starters);
  const [leader] = squad
    .filter(({ personId }) => chosen.has(personId))
    .sort((a, b) => b.attributes.leadership - a.attributes.leadership);
  const kept = lineup.bench.filter((id) => isFit(id) && !chosen.has(id));
  const others = suggestion.bench.filter((id) => !kept.includes(id));
  const { captainId } = lineup;
  return {
    starters: suggestion.starters,
    bench: [...kept, ...others].slice(0, Math.min(benchLimit, lineup.bench.length)),
    captainId: captainId && chosen.has(captainId) ? captainId : (leader?.personId ?? null),
    takers: Object.fromEntries(
      Object.entries(lineup.takers).map(([piece, ids]) => [piece, ids.filter(isFit)]),
    ) as Lineup["takers"],
  };
}

function clubSquad(
  career: Career,
  edition: Edition,
  { kickoff }: EditionMatch,
  clubId: string,
): Player[] {
  const { world } = career;
  const unregistered = unregisteredIn(career, edition, kickoff, clubId);
  return (seniorTeam(world, clubId)?.squad ?? []).flatMap((id) =>
    (edition.players[id]?.ban ?? 0) > 0 || unregistered.has(id) ? [] : (world.players[id] ?? []),
  );
}

/** What the engine needs for a match, or who cannot start it. */
function prepare(
  career: Career,
  edition: Edition,
  match: EditionMatch,
  plan: Plan | undefined,
): MatchInput | { forfeit: Side | "both" } {
  const own = managerClubId(career);
  const teamOf = (clubId: string): MatchTeam | undefined => {
    const squad = clubSquad(career, edition, match, clubId);
    if (clubId === own && plan) {
      const team = teamFrom(plan, squadOf(career));
      return team.lineup.length < standardRules.minimumPlayers ? undefined : team;
    }
    if (squad.length < standardRules.minimumPlayers) return undefined;
    if (clubId !== own) return chooseTeam(squad);
    // Away from the club, the assistant picks the team for the manager's tactic.
    const lineup = suggestLineup(squad, tacticInUse(career.plan));
    return teamFrom({ ...career.plan, lineup, assistantSubstitutes: true }, squad);
  };
  const [home, away] = [teamOf(match.homeId), teamOf(match.awayId)];
  if (!home || !away) return { forfeit: home ? "away" : away ? "home" : "both" };
  const tie = tieOf(edition, match);
  return {
    id: `${edition.id}:${match.matchday}:${match.homeId}`,
    seed: career.seed,
    pitch: standardPitch,
    homeAdvantage: 1,
    rules:
      tie?.leg === 2 && tie.level === "shootout"
        ? { ...standardRules, shootout: true }
        : standardRules,
    ...(tie?.first && { carried: tie.first }),
    home,
    away,
  };
}

/** A match between two other clubs. */
export function playOther(career: Career, edition: Edition, match: EditionMatch): PlayedMatch {
  const { forfeitGoals } = edition.regulation;
  const input = prepare(career, edition, match, undefined);
  if ("forfeit" in input) return unplayed(input.forfeit, forfeitGoals);
  return recordReduced(input, playReduced(input), forfeitGoals);
}

/**
 * A match of the manager, in the full engine. Without a plan the assistant decides everything.
 * Undefined when a change is not possible.
 */
export function playOwn(
  career: Career,
  { edition, match, side }: SeasonMatch,
  plan?: Plan,
  changes: MatchChanges = [],
): PlayedMatch | undefined {
  const { forfeitGoals } = edition.regulation;
  const input = prepare(career, edition, match, plan);
  if ("forfeit" in input) return unplayed(input.forfeit, forfeitGoals);
  const whole = playWhole(input, side, changes);
  return whole && recordWhole(whole, forfeitGoals);
}

export interface TeamPlayer {
  id: EntityId<"person">;
  name: string;
  /** Only for this match: 1 to 11 start, and the bench goes on from 12. */
  number: number;
  isKeeper: boolean;
}

export interface TeamView {
  club: ReturnType<typeof clubCard>;
  lineup: TeamPlayer[];
  bench: TeamPlayer[];
}

/** How a team is shown. */
export function teamView(
  { world }: Pick<Career, "world">,
  clubId: string,
  {
    lineup,
    bench,
  }: { lineup: readonly EntityId<"person">[]; bench: readonly EntityId<"person">[] },
): TeamView {
  const club = Object.values(world.clubs).find(({ id }) => id === clubId) as Club;
  const player = (id: EntityId<"person">, index: number) => ({
    id,
    name: world.people[id]?.name ?? id,
    number: index + 1,
    // Whoever takes the place of the goalkeeper wears the shirt.
    isKeeper: index === 0 || (index >= lineup.length && !!world.players[id]?.positions.goalkeeper),
  });
  return {
    club: clubCard(world, club),
    lineup: lineup.map(player),
    bench: bench.map((id, index) => player(id, lineup.length + index)),
  };
}

/** A match as who watches it sees it. */
export interface MatchTeams {
  pitch: MatchInput["pitch"];
  /** The one in charge of the manager. */
  side: Side;
  home: TeamView;
  away: TeamView;
}

export function matchTeams(
  career: Pick<Career, "world">,
  input: MatchInput,
  side: Side,
  clubIds: Record<Side, string>,
): MatchTeams {
  const view = (side: Side) => {
    const { lineup, bench } = input[side];
    const ids = lineup.map(({ playerId }) => playerId);
    return teamView(career, clubIds[side], { lineup: ids, bench });
  };
  return { pitch: input.pitch, side, home: view("home"), away: view("away") };
}

/** The pending match, ready to be watched. Undefined when a club has too few players to start. */
export function watchPending(
  career: Career,
): { input: MatchInput; teams: MatchTeams; plan: Plan } | undefined {
  const pending = pendingMatch(career);
  if (!pending) return undefined;
  const { edition, match, side } = pending;
  const plan = career.match?.plan ?? career.plan;
  const input = prepare(career, edition, match, plan);
  if ("forfeit" in input) return undefined;
  const clubIds = { home: match.homeId, away: match.awayId };
  return { input, teams: matchTeams(career, input, side, clubIds), plan };
}
