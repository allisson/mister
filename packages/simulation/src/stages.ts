import { computeStandings, type TieResult } from "@mister/competitions";
import type {
  Edition,
  EditionMatch,
  EditionStage,
  EntityId,
  Score,
  Side,
  Stage,
  StandingsRow,
} from "@mister/core";

// What an edition says about its stages, groups and ties.

type ClubId = EntityId<"club">;

export const rulesOf = ({ regulation }: Pick<Edition, "regulation">, stageId: string): Stage => {
  const stage = regulation.stages.find(({ id }) => id === stageId);
  if (!stage) throw new Error(`Unknown stage ${stageId}`);
  return stage;
};

/** The result of a match that ended, with its cards when they were kept. */
export function resultOf(match: EditionMatch): TieResult[] {
  const { homeId, awayId, score, shootout, incidents } = match;
  if (!score) return [];
  const cardsOf = (side: Side) => {
    const own = (incidents ?? []).flatMap((incident) =>
      incident.type === "card" && incident.side === side ? [incident.card] : [],
    );
    const yellows = own.filter((card) => card === "yellow").length;
    return { yellows, reds: own.length - yellows };
  };
  return [
    {
      homeId,
      awayId,
      homeGoals: score.home,
      awayGoals: score.away,
      shootout,
      ...(incidents && { cards: { home: cardsOf("home"), away: cardsOf("away") } }),
    },
  ];
}

export const stageResults = ({ matches }: Edition, stageId: string): TieResult[] =>
  matches.flatMap((match) => (match.stageId === stageId ? resultOf(match) : []));

/** The group of a stage where a club is, by position. Negative when it is in none. */
export const groupIndex = ({ groups }: Pick<EditionStage, "groups">, clubId: string | undefined) =>
  groups.findIndex((group) => group.some((id) => id === clubId));

/** The last stage that a club got to. */
export const lastStageOf = ({ stages }: Edition, clubId: string | undefined) =>
  stages.findLast((stage) => groupIndex(stage, clubId) >= 0);

export const isOver = ({ regulation, stages }: Edition) =>
  stages.length === regulation.stages.length && stages.every(({ order }) => order);

/** The table of a group, now or after `results`. A knockout stage has none. */
export function groupStandings(
  edition: Edition,
  stage: EditionStage,
  index: number,
  results?: readonly TieResult[],
): StandingsRow[] {
  const rules = rulesOf(edition, stage.id);
  const group = stage.groups[index] ?? [];
  if (rules.type !== "roundRobin") return [];
  const lots = edition.lots.filter((clubId) => group.includes(clubId));
  const rows = computeStandings(rules, lots, results ?? stageResults(edition, stage.id));
  const order = results ? undefined : stage.order?.[index];
  // The order is the one that counts, because the cards that settled it may be gone.
  return order ? rows.sort((a, b) => order.indexOf(a.clubId) - order.indexOf(b.clubId)) : rows;
}

/** A club and the one it meets, in a stage of two legs. */
export interface TieMatch {
  /** The host of the second leg goes first. */
  clubIds: ClubId[];
  leg: 1 | 2;
  /** Goals of the sides of this match in the first leg. Null before it, or while it is played. */
  first: Score | null;
  level: "shootout" | "host";
}

/** The tie of a match, or undefined when it is for points. */
export function tieOf(
  edition: Edition,
  match: Pick<EditionMatch, "stageId" | "homeId" | "awayId">,
): TieMatch | undefined {
  const rules = rulesOf(edition, match.stageId);
  if (rules.type !== "knockout") return undefined;
  const { homeId, awayId } = match;
  const stage = edition.stages.find(({ id }) => id === match.stageId);
  const clubIds = stage?.groups[groupIndex(stage, homeId)] ?? [];
  const leg = clubIds[0] === homeId ? 2 : 1;
  const score =
    leg === 2
      ? edition.matches.find(
          (other) =>
            other.stageId === match.stageId && other.homeId === awayId && other.awayId === homeId,
        )?.score
      : undefined;
  return {
    clubIds,
    leg,
    first: score ? { home: score.away, away: score.home } : null,
    level: rules.level,
  };
}
