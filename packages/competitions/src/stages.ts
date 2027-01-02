import type {
  EditionStage,
  EntityId,
  KnockoutStage,
  RandomState,
  RoundRobinStage,
  Stage,
} from "@mister/core";
import { type Pairing, roundRobin } from "./round-robin";
import { computeStandings, type Result } from "./standings";

type ClubId = EntityId<"club">;

/** How many lists the final order of a stage has. */
export function groupCount(stage: Stage): number {
  if (stage.type === "knockout" || !stage.groups) return 1;
  return stage.groups.by === "seed" ? stage.groups.seeds.length : stage.groups.count;
}

const campaignTieBreakers: RoundRobinStage["tieBreakers"] = [
  "wins",
  "goalDifference",
  "goalsScored",
  "fewerReds",
  "fewerYellows",
  "drawLots",
];

/** Every club from the best to the worst, with the matches of all the stages together. */
export function campaignOrder(
  stages: readonly Stage[],
  lots: readonly ClubId[],
  results: readonly Result[],
): ClubId[] {
  const points = stages.find((stage) => stage.type === "roundRobin")?.points ?? {
    win: 3,
    draw: 1,
    loss: 0,
  };
  const rows = computeStandings({ points, tieBreakers: campaignTieBreakers }, lots, results);
  return rows.map(({ clubId }) => clubId);
}

/** Who meets whom in a stage. `clubs` are in the order of the berths, and `campaign` in its own. */
export function formGroups(
  stage: Stage,
  clubs: readonly ClubId[],
  campaign: readonly ClubId[],
  regionOf: (clubId: ClubId) => EntityId<"region"> | undefined,
): ClubId[][] {
  if (stage.type === "knockout") {
    const rank = (clubId: ClubId) => campaign.indexOf(clubId);
    const byCampaign = (a: ClubId, b: ClubId) => rank(a) - rank(b);
    const seeds = stage.seeds === "campaign" ? clubs.toSorted(byCampaign) : clubs;
    return stage.ties.map((pair) => {
      const tie = pair.map((seed) => seeds[seed - 1] as ClubId);
      return stage.host === "campaign" ? tie.sort(byCampaign) : tie;
    });
  }
  const { groups } = stage;
  if (!groups) return [[...clubs]];
  if (groups.by === "seed") {
    return groups.seeds.map((seeds) => seeds.map((seed) => clubs[seed - 1] as ClubId));
  }
  const place = (clubId: ClubId) => {
    const regionId = regionOf(clubId);
    const index = regionId ? groups.regionIds.indexOf(regionId) : -1;
    return index < 0 ? groups.regionIds.length : index;
  };
  const neighbors = clubs.toSorted((a, b) => place(a) - place(b));
  const size = neighbors.length / groups.count;
  return Array.from({ length: groups.count }, (_, index) =>
    neighbors.slice(index * size, (index + 1) * size),
  );
}

/** The matches of a stage, with matchdays from 1. All the groups play on the same ones. */
export function stagePairings(
  random: RandomState,
  stage: Stage,
  groups: readonly (readonly ClubId[])[],
): Pairing[] {
  if (stage.type === "roundRobin") {
    return groups.flatMap((clubs) => roundRobin(random, clubs, stage.legs));
  }
  return (groups as readonly (readonly [ClubId, ClubId])[]).flatMap(([host, other]) => [
    { matchday: 1, homeId: other, awayId: host },
    { matchday: 2, homeId: host, awayId: other },
  ]);
}

export type TieResult = Result & { shootout?: { home: number; away: number } | undefined };

/** The goals of a tie until now, for the host of the second leg and for the other. */
export function tieScore([host]: readonly ClubId[], legs: readonly Result[]): [number, number] {
  const score: [number, number] = [0, 0];
  for (const { homeId, homeGoals, awayGoals } of legs) {
    score[0] += homeId === host ? homeGoals : awayGoals;
    score[1] += homeId === host ? awayGoals : homeGoals;
  }
  return score;
}

/** Winner and loser of a tie that ended. */
export function settleTie(tie: readonly ClubId[], legs: readonly TieResult[]): [ClubId, ClubId] {
  const [host, other] = tie as readonly [ClubId, ClubId];
  const score = tieScore(tie, legs);
  const kicks = legs.find(({ shootout }) => shootout);
  let lead = score[0] - score[1];
  if (lead === 0 && kicks?.shootout) {
    const { home, away } = kicks.shootout;
    lead = kicks.homeId === host ? home - away : away - home;
  }
  // Level without kicks: the rule gives it to the host, as after a match that was abandoned.
  return lead >= 0 ? [host, other] : [other, host];
}

/** The final order of a stage, as an edition keeps it. `results` are only of the stage. */
export function stageOrder(
  stage: RoundRobinStage | KnockoutStage,
  { groups }: Pick<EditionStage, "groups">,
  lots: readonly ClubId[],
  results: readonly TieResult[],
): ClubId[][] {
  const resultsOf = (group: readonly ClubId[]) =>
    results.filter(({ homeId, awayId }) => group.includes(homeId) && group.includes(awayId));
  if (stage.type === "knockout") {
    const settled = groups.map((tie) => settleTie(tie, resultsOf(tie)));
    return [[...settled.map(([winner]) => winner), ...settled.map(([, loser]) => loser)]];
  }
  return groups.map((group) =>
    computeStandings(
      stage,
      lots.filter((clubId) => group.includes(clubId)),
      resultsOf(group),
    ).map(({ clubId }) => clubId),
  );
}
