import { groupCount, regulationFor, settleTie, tieScore } from "@mister/competitions";
import type {
  Career,
  ClubCard,
  Edition,
  EditionStage,
  Regulation,
  Score,
  Stage,
  StandingsRow,
} from "@mister/core";
import { cardOf, competitionName, editionOf, type MatchView, matchView } from "./queries";
import { managerClubId } from "./season-match";
import { groupIndex, groupStandings, resultOf, rulesOf, tieOf } from "./stages";

// What the interface may see about the divisions, their stages and their rules.

/** One division in the list, from the first to the last. */
export interface CompetitionItem {
  id: string;
  name: string;
  shortName: string;
  season: number;
  clubs: number;
  /** Month and day of the first and of the last possible match. */
  from: string;
  until: string;
  isOwn: boolean;
}

export function competitionList(career: Career, season: number): CompetitionItem[] {
  const clubId = managerClubId(career);
  return career.competitions.flatMap(({ id, name, shortName = name, regulations }) => {
    const edition = editionOf(career, id, season);
    const regulation = edition?.regulation ?? regulationFor(regulations, season);
    const [first] = regulation?.stages ?? [];
    if (!regulation || !first) return [];
    return [
      {
        id,
        name,
        shortName,
        season,
        clubs: first.clubs,
        from: first.calendar.from,
        until:
          regulation.stages
            .map(({ calendar }) => calendar.until)
            .sort()
            .at(-1) ?? "",
        isOwn: clubId !== undefined && (edition?.lots.includes(clubId) ?? false),
      },
    ];
  });
}

/** What a place gives: another division, or another stage of the same season. */
export type Zone = { kind: "promotion" | "relegation" } | { kind: "next"; stageId: string };

function zoneOf({ stages, outputs }: Regulation, stageId: string, place: number): Zone | null {
  const holds = (places: { stageId: string; first: number; last: number }) =>
    places.stageId === stageId && places.first <= place && place <= places.last;
  const output = outputs.find((output) => output.award !== "champion" && holds(output));
  if (output) return { kind: output.award as "promotion" | "relegation" };
  const next = stages.find(({ berths }) =>
    berths.some((berth) => berth.from === "stage" && holds(berth)),
  );
  return next ? { kind: "next", stageId: next.id } : null;
}

/** What the winner of a tie gets, besides going on. */
export type Prize = { award: "champion" } | { award: "promotion"; to: string };

export function prizeOf(
  career: Pick<Career, "competitions">,
  { outputs }: Regulation,
  { id, clubs }: Stage,
): Prize | null {
  const found = outputs.find(
    ({ stageId, last, award }) => stageId === id && last <= clubs / 2 && award !== "relegation",
  );
  if (!found) return null;
  return found.award === "promotion"
    ? { award: "promotion", to: competitionName(career, found.to) }
    : { award: "champion" };
}

export interface TieView {
  /** The host of the second leg goes first. */
  clubs: [ClubCard, ClubCard];
  /** In the order they are played. */
  legs: MatchView[];
  /** Goals of each club in both legs, in the order of `clubs`. Null before the first one ends. */
  total: [number, number] | null;
  shootout: [number, number] | null;
  /** Position in `clubs`, and what settled it. Null until the second leg ends. */
  winner: { index: 0 | 1; by: "goals" | "shootout" | "host" } | null;
}

export type StageTable = (StandingsRow & { club: ClubCard; zone: Zone | null })[];

export interface StageView {
  /** One for each group that was asked for. Empty in a knockout stage. */
  tables: { group: number; rows: StageTable }[];
  ties: TieView[];
  /** What who wins a tie gets. */
  prize: Prize | null;
}

function tieView(career: Career, edition: Edition, stage: EditionStage, index: number): TieView {
  const tie = stage.groups[index] as EditionStage["groups"][number];
  const [host, other] = tie as [Edition["lots"][number], Edition["lots"][number]];
  const matches = edition.matches.filter(
    ({ stageId, homeId, awayId }) =>
      stageId === stage.id && tie.includes(homeId) && tie.includes(awayId),
  );
  const results = matches.flatMap(resultOf);
  const total = results.length > 0 ? tieScore(tie, results) : null;
  const kicks = matches.find(({ shootout }) => shootout)?.shootout;
  const isOver = results.length === matches.length;
  return {
    clubs: [cardOf(career.world, host), cardOf(career.world, other)],
    legs: matches.map((match) => matchView(career.world, edition, match)),
    total,
    // Kicks are only taken in the second leg, in the stadium of the first club.
    shootout: kicks ? [kicks.home, kicks.away] : null,
    winner:
      isOver && total
        ? {
            index: settleTie(tie, results)[0] === host ? 0 : 1,
            by: total[0] !== total[1] ? "goals" : kicks ? "shootout" : "host",
          }
        : null,
  };
}

/** The tables or the ties of a stage. Without a group, all of them. */
export function stageView(
  career: Career,
  competitionId: string,
  season: number,
  stageId: string,
  group?: number,
): StageView | null {
  const edition = editionOf(career, competitionId, season);
  const stage = edition?.stages.find(({ id }) => id === stageId);
  if (!edition || !stage) return null;
  const rules = rulesOf(edition, stageId);
  if (rules.type === "knockout") {
    return {
      tables: [],
      ties: stage.groups.map((_, index) => tieView(career, edition, stage, index)),
      prize: prizeOf(career, edition.regulation, rules),
    };
  }
  const tables = stage.groups.flatMap((_, index) => {
    if (group !== undefined && group !== index) return [];
    const rows = groupStandings(edition, stage, index).map((row, place) => ({
      ...row,
      club: cardOf(career.world, row.clubId),
      zone: zoneOf(edition.regulation, stageId, place + 1),
    }));
    return [{ group: index, rows }];
  });
  return { tables, ties: [], prize: null };
}

/** A tie as the report of one of its matches tells it, from the side of who played there. */
export interface TieReport {
  leg: 1 | 2;
  /** Goals in both legs of who played at home in this match, and of the other. */
  total: Score;
  winner: { id: string; by: "goals" | "shootout" | "host" } | null;
  prize: Prize | null;
}

export function tieReport(
  career: Career,
  edition: Edition,
  match: Edition["matches"][number],
): TieReport | null {
  const tie = tieOf(edition, match);
  const stage = edition.stages.find(({ id }) => id === match.stageId);
  if (!tie || !stage || !match.score) return null;
  const { winner, clubs } = tieView(career, edition, stage, groupIndex(stage, match.homeId));
  const { home = 0, away = 0 } = tie.first ?? {};
  return {
    leg: tie.leg,
    total: { home: match.score.home + home, away: match.score.away + away },
    winner: tie.leg === 2 && winner ? { id: clubs[winner.index].id, by: winner.by } : null,
    prize: prizeOf(career, edition.regulation, rulesOf(edition, match.stageId)),
  };
}

export interface RulesView {
  id: string;
  name: string;
  shortName: string;
  season: number;
  regulation: Regulation;
  /** Short names of the divisions that the rules mention, by ID. */
  names: Record<string, string>;
}

export function rulesView(career: Career, competitionId: string, season: number): RulesView | null {
  const found = career.competitions.find(({ id }) => id === competitionId);
  const regulation =
    editionOf(career, competitionId, season)?.regulation ??
    (found && regulationFor(found.regulations, season));
  if (!found || !regulation) return null;
  return {
    id: found.id,
    name: found.name,
    shortName: found.shortName ?? found.name,
    season,
    regulation,
    names: Object.fromEntries(
      career.competitions.map(({ id }) => [id, competitionName(career, id)]),
    ),
  };
}

/** Who changes division after a season. */
export interface Moves {
  award: "promotion" | "relegation";
  to: string;
  clubs: ClubCard[];
}

export function movesOf(career: Career, edition: Edition): Moves[] {
  const moves = new Map<string, Moves>();
  for (const { stageId, first, last, award, to } of edition.regulation.outputs) {
    if (award === "champion") continue;
    const order = edition.stages.find(({ id }) => id === stageId)?.order ?? [];
    const clubs = order.flatMap((group) =>
      group.slice(first - 1, last).map((clubId) => cardOf(career.world, clubId)),
    );
    const key = `${award} ${to}`;
    const found = moves.get(key) ?? { award, to: competitionName(career, to), clubs: [] };
    moves.set(key, { ...found, clubs: [...found.clubs, ...clubs] });
  }
  return [...moves.values()];
}

/** Where the clubs of the next season come from. */
export interface NextSeason {
  before: number;
  clubs: number;
  /** How many are already in the division. */
  stay: number;
  arrivals: { name: string; count: number }[];
}

export function nextSeason(career: Career, edition: Edition): NextSeason | null {
  const { competitionId, season, lots } = edition;
  const find = (id: string, season: number) => {
    const regulations = career.competitions.find((found) => found.id === id)?.regulations;
    return regulations && regulationFor(regulations, season);
  };
  const [first] = find(competitionId, season + 1)?.stages ?? [];
  if (!first) return null;
  const counts = new Map<string, number>();
  for (const berth of first.berths) {
    if (berth.from !== "priorStandings" || berth.competitionId === competitionId) continue;
    const stage = find(berth.competitionId, season)?.stages.find(({ id }) => id === berth.stageId);
    const count = (berth.last - berth.first + 1) * (stage ? groupCount(stage) : 1);
    counts.set(berth.competitionId, (counts.get(berth.competitionId) ?? 0) + count);
  }
  const arrivals = [...counts].map(([id, count]) => ({ name: competitionName(career, id), count }));
  return {
    before: lots.length,
    clubs: first.clubs,
    stay: first.clubs - arrivals.reduce((sum, { count }) => sum + count, 0),
    arrivals,
  };
}
