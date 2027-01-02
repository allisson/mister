import type { EntityId, RoundRobinStage, StandingsRow, TieBreaker } from "@mister/core";

type ClubId = EntityId<"club">;

type Cards = { yellows: number; reds: number };
export type Result = {
  homeId: ClubId;
  awayId: ClubId;
  homeGoals: number;
  awayGoals: number;
  /** Absent when nobody kept them. */
  cards?: { home: Cards; away: Cards };
};

/** What each club did in the matches among `clubs`. Other matches do not count. */
function tally(
  clubs: readonly ClubId[],
  results: readonly Result[],
  points: RoundRobinStage["points"],
): Map<ClubId, StandingsRow> {
  const rows = new Map(
    clubs.map((clubId): [ClubId, StandingsRow] => [
      clubId,
      {
        clubId,
        points: 0,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goalsFor: 0,
        goalsAgainst: 0,
      },
    ]),
  );
  for (const { homeId, awayId, homeGoals, awayGoals } of results) {
    const home = rows.get(homeId);
    const away = rows.get(awayId);
    if (!home || !away) continue;
    for (const [row, scored, conceded] of [
      [home, homeGoals, awayGoals],
      [away, awayGoals, homeGoals],
    ] as const) {
      row.played++;
      row.goalsFor += scored;
      row.goalsAgainst += conceded;
      if (scored > conceded) row.wins++;
      else if (scored === conceded) row.draws++;
      else row.losses++;
      row.points += points[scored > conceded ? "win" : scored === conceded ? "draw" : "loss"];
    }
  }
  return rows;
}

/**
 * The clubs of a stage from first to last. `lots` holds them all in an order drawn once for the
 * edition, so that the last tie-breaker never changes its mind between two matchdays.
 */
export function computeStandings(
  { points, tieBreakers }: Pick<RoundRobinStage, "points" | "tieBreakers">,
  lots: readonly ClubId[],
  results: readonly Result[],
): StandingsRow[] {
  const rows = tally(lots, results, points);

  const cardsOf = (clubId: ClubId, card: keyof Cards) =>
    results.reduce((sum, { homeId, awayId, cards }) => {
      if (!cards || !rows.has(homeId) || !rows.has(awayId)) return sum;
      return (
        sum +
        (homeId === clubId ? cards.home[card] : 0) +
        (awayId === clubId ? cards.away[card] : 0)
      );
    }, 0);

  /** Compared in order, higher first. */
  function values(criterion: TieBreaker | "points", tied: StandingsRow[]) {
    const among =
      criterion === "headToHead" || (criterion === "headToHeadOfTwo" && tied.length === 2)
        ? tally(
            tied.map(({ clubId }) => clubId),
            results,
            points,
          )
        : rows;
    return (row: StandingsRow): number[] => {
      const { points, wins, goalsFor, goalsAgainst } = among.get(row.clubId) ?? row;
      switch (criterion) {
        case "points":
          return [points];
        case "wins":
          return [wins];
        case "goalDifference":
          return [goalsFor - goalsAgainst];
        case "goalsScored":
          return [goalsFor];
        case "headToHead":
          return [points, goalsFor - goalsAgainst];
        case "headToHeadOfTwo":
          return tied.length === 2 ? [points, goalsFor - goalsAgainst] : [];
        case "fewerReds":
          return [-cardsOf(row.clubId, "reds")];
        case "fewerYellows":
          return [-cardsOf(row.clubId, "yellows")];
        case "drawLots":
          return [-lots.indexOf(row.clubId)];
      }
    };
  }

  /** Clubs still tied go on to the next criterion and never back to an earlier one. */
  function sort(
    tied: StandingsRow[],
    [criterion, ...next]: (TieBreaker | "points")[],
  ): StandingsRow[] {
    if (tied.length < 2 || criterion === undefined) return tied;
    const keyOf = values(criterion, tied);
    const groups: { value: number[]; rows: StandingsRow[] }[] = [];
    for (const row of tied) {
      const value = keyOf(row);
      const group = groups.find((group) => compare(group.value, value) === 0);
      if (group) group.rows.push(row);
      else groups.push({ value, rows: [row] });
    }
    return groups.sort((a, b) => compare(b.value, a.value)).flatMap(({ rows }) => sort(rows, next));
  }

  return sort([...rows.values()], ["points", ...tieBreakers]);
}

function compare(a: number[], b: number[]): number {
  for (const [index, value] of a.entries()) {
    const difference = value - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
