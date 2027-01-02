import type { ClubCard, Moment } from "@mister/core";
import {
  goalsUntil,
  type MovedRow,
  provisionalTable,
  type RoundGoal,
  type RoundView,
} from "@mister/simulation";
import { usePyramidText, useSeasonText, useTranslation } from "@mister/ui";
import { useMemo } from "react";
import { shortName } from "../../format";
import { useCareer } from "../../game/GameProvider";
import { minuteLabel } from "../match/commentary";
import { ClubCrest } from "../shared";

const countOf = (goals: readonly RoundGoal[]) => ({
  home: goals.filter(({ side }) => side === "home").length,
  away: goals.filter(({ side }) => side === "away").length,
});

/** How long a goal stays highlighted, in minutes of the match. */
const freshness = 3;

/** One match, with its last goal under the score when it is recent. */
export function ScoreLine({
  home,
  away,
  score,
  isOwn,
  detail,
}: {
  home: ClubCard;
  away: ClubCard;
  score: { home: number; away: number } | null;
  isOwn: boolean;
  detail?: string | undefined;
}) {
  const side = (club: ClubCard, isHome: boolean) => (
    <span
      className={`flex min-w-0 flex-1 items-center gap-2 leading-tight ${isHome ? "flex-row-reverse text-right" : ""}`}
    >
      <ClubCrest club={club} className="h-6" />
      <span className="min-w-0 wrap-anywhere max-[22.4rem]:text-[0.8125rem]">
        {shortName(club.name)}
      </span>
    </span>
  );
  return (
    <li
      className={`-mx-4 flex flex-col gap-0.5 px-3 py-2.5 ${detail ? "bg-warning" : isOwn ? "bg-info" : ""} ${isOwn ? "font-bold" : ""}`}
    >
      <span className="flex items-center gap-2">
        {side(home, true)}
        <b className="w-12 shrink-0 text-center whitespace-nowrap tabular-nums">
          {score ? `${score.home} – ${score.away}` : "–"}
        </b>
        {side(away, false)}
      </span>
      {detail && <span className="text-center text-sm font-semibold">{detail}</span>}
    </li>
  );
}

/** A table that says who went up and down. */
export function MovedTable({ rows }: { rows: readonly MovedRow[] }) {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const { club: own } = useCareer();
  return (
    <div className="overflow-hidden rounded-xl border border-soft bg-surface">
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">{t("league.standings")}</caption>
        <thead className="text-sm text-muted">
          <tr className="h-9">
            <th scope="col" className="pl-9 text-left font-semibold">
              {t("league.club")}
            </th>
            {(["points", "played", "goalDifference"] as const).map((key) => (
              <th key={key} scope="col" className="w-9.5 pr-2 text-right font-semibold">
                <abbr title={t(`league.column.${key}`)} className="no-underline">
                  {t(`league.columnShort.${key}`)}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(({ clubId, club, position, moved, points, played, goalsFor, goalsAgainst }) => {
            const difference = goalsFor - goalsAgainst;
            return (
              <tr
                key={clubId}
                className={`h-10 border-t border-soft ${clubId === own?.id ? "bg-info font-bold" : ""}`}
              >
                <th scope="row" className="pl-2 text-left font-[inherit]">
                  <span className="flex items-center gap-2 leading-tight">
                    <span className="w-5 shrink-0 text-right text-sm text-muted">{position}</span>
                    <ClubCrest club={club} className="h-5.5" />
                    <span className="min-w-0 wrap-anywhere">{shortName(club.name)}</span>
                    {moved !== 0 && (
                      <span
                        role="img"
                        aria-label={ts(moved > 0 ? "round.up" : "round.down", {
                          count: Math.abs(moved),
                        })}
                        className={`shrink-0 text-sm font-bold ${moved > 0 ? "text-accent" : "text-danger"}`}
                      >
                        {moved > 0 ? "▲" : "▼"}
                        {Math.abs(moved)}
                      </span>
                    )}
                  </span>
                </th>
                <td className="pr-2 text-right font-bold">{points}</td>
                <td className="pr-2 text-right">{played}</td>
                <td className="pr-2 text-right">
                  {difference > 0 ? `+${difference}` : String(difference).replace("-", "−")}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Five places around the club of the manager. */
export function around(rows: readonly MovedRow[], clubId: string | undefined): MovedRow[] {
  const index = rows.findIndex((row) => row.clubId === clubId);
  const first = Math.max(0, Math.min(rows.length - 5, index - 2));
  return rows.slice(first, first + 5);
}

/** The other matches at the minute being watched, and what they do to the table. */
export function RoundPanel({
  round,
  moment,
  score,
}: {
  round: RoundView;
  moment: Moment | "end";
  score: { home: number; away: number };
}) {
  const ts = useSeasonText();
  const tp = usePyramidText();
  const { club } = useCareer();
  const own = round.matches.find(({ isOwn }) => isOwn);
  const lines = round.matches.map((match) => {
    const goals = goalsUntil(match.goals, moment);
    const last = goals.at(-1);
    const now = moment === "end" ? undefined : moment;
    const isFresh =
      last &&
      now &&
      last.period === now.period &&
      Math.floor(now.time / 60_000) + 1 - last.minute < freshness;
    return {
      ...match,
      score: match.isOwn ? score : countOf(goals),
      detail: isFresh
        ? ts("round.goal", { name: last.name, minute: minuteLabel(last) })
        : undefined,
    };
  });
  // The table only changes with a goal.
  const scores = JSON.stringify(lines.map(({ score }) => score));
  const rows = useMemo(() => provisionalTable(round, JSON.parse(scores)), [round, scores]);
  return (
    <div className="flex flex-col gap-2 pt-2">
      {own && round.first && (
        <p className="rounded-xl bg-info px-3.5 py-2.5 font-bold">
          {tp("round.total", {
            home: shortName(own.home.name),
            away: shortName(own.away.name),
            homeGoals: score.home + round.first.home,
            awayGoals: score.away + round.first.away,
          })}
        </p>
      )}
      <p className="text-sm text-muted">
        {round.matches.length < 2
          ? ts("round.alone")
          : round.table
            ? ts("round.sameTime")
            : tp("round.sameTime")}
      </p>
      <ul className="divide-y divide-soft">
        {lines.map(({ home, away, score, isOwn, detail }) => (
          <ScoreLine
            key={home.id}
            home={home}
            away={away}
            score={score}
            isOwn={isOwn}
            detail={detail}
          />
        ))}
      </ul>
      {round.table && (
        <>
          <h2 className="mt-2 font-bold">{ts("round.table")}</h2>
          <MovedTable rows={around(rows, club?.id)} />
          <p className="text-sm text-muted">
            {ts("round.tableHint")}{" "}
            {round.others > 0 && ts("round.others", { count: round.others })}
          </p>
        </>
      )}
    </div>
  );
}
