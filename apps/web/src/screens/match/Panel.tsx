import type { ClubCard, MatchStat, MatchStats } from "@mister/core";
import type { MatchEvent, PersonId, Side } from "@mister/match-engine";
import { type MatchTeams, matchStats, type TeamPlayer } from "@mister/simulation";
import { useSeasonText, useTranslation } from "@mister/ui";
import { type KeyboardEvent, memo, type ReactNode, useMemo } from "react";
import { shortName } from "../../format";
import { ClubCrest } from "../shared";
import { commentary, goalsOf, minuteText, playersOf } from "./commentary";

const tabs = ["commentary", "stats", "lineups"] as const;
export type Tab = (typeof tabs)[number] | "round";

export interface PanelContent {
  teams: MatchTeams;
  /** What already happened. */
  events: readonly MatchEvent[];
  possession: Record<Side, number>;
}

const sides = ["home", "away"] as const;

export function PanelTabs({
  tab,
  onTab,
  hasRound = false,
}: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** Whether other matches are being played at the same time. */
  hasRound?: boolean;
}) {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const shown: readonly Tab[] = hasRound ? [...tabs, "round"] : tabs;
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const index = (shown.indexOf(tab) + step + shown.length) % shown.length;
    onTab(shown[index] as Tab);
    (event.currentTarget.children[index] as HTMLElement).focus();
  };
  return (
    <div
      role="tablist"
      aria-label={t("viewer.panel")}
      className="flex min-w-0 flex-1"
      onKeyDown={move}
    >
      {shown.map((name) => (
        <button
          key={name}
          type="button"
          role="tab"
          id={`tab-${name}`}
          aria-selected={name === tab}
          aria-controls="match-panel"
          tabIndex={name === tab ? 0 : -1}
          onClick={() => onTab(name)}
          className={`min-h-11.5 min-w-0 flex-auto cursor-pointer border-b-3 border-transparent font-semibold text-muted focus-visible:-outline-offset-3 aria-selected:border-accent aria-selected:text-ink ${hasRound ? "px-1 text-sm" : "px-1.5 text-[0.9375rem]"}`}
        >
          {name === "round" ? (
            ts("round.tab")
          ) : hasRound && name === "lineups" ? (
            ts("round.lineups")
          ) : hasRound && name === "stats" ? (
            <>
              <span className="max-[24rem]:hidden">{t("viewer.tab.stats")}</span>
              <span className="min-[24rem]:hidden">{ts("round.statsShort")}</span>
            </>
          ) : (
            t(`viewer.tab.${name}`)
          )}
        </button>
      ))}
    </div>
  );
}

export function PanelBody({
  tab,
  content,
  round,
  className = "",
}: {
  tab: Tab;
  content: PanelContent;
  /** What the last tab shows, when there is one. */
  round?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="tabpanel"
      id="match-panel"
      aria-labelledby={`tab-${tab}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, and the keyboard needs to reach it
      tabIndex={0}
      className={`px-4 pt-1 pb-4 ${className}`}
    >
      {tab === "commentary" && <Commentary {...content} />}
      {tab === "stats" && (
        <Stats
          home={content.teams.home.club}
          away={content.teams.away.club}
          stats={matchStats(content.events, content.possession)}
        />
      )}
      {tab === "lineups" && <Lineups {...content} />}
      {tab === "round" && round}
    </div>
  );
}

const strong = new Set<MatchEvent["type"]>(["card", "substitution", "injury"]);

/** The events in words, the last one first. */
export const Commentary = memo(function Commentary({
  teams,
  events,
  limit = Number.POSITIVE_INFINITY,
}: Pick<PanelContent, "teams" | "events"> & { limit?: number }) {
  const { t } = useTranslation();
  const players = useMemo(() => playersOf(teams), [teams]);
  const lines: ReactNode[] = [];
  for (const event of events.toReversed()) {
    if (lines.length >= limit) break;
    const text = commentary(t, event, teams, players);
    if (!text) continue;
    const isGoal = event.type === "goal";
    const look = isGoal
      ? "-mx-4 bg-info px-4 font-extrabold"
      : strong.has(event.type) && "font-semibold";
    lines.push(
      <li key={event.sequence} className={`flex gap-2.5 py-2 ${look || ""}`}>
        <span className="w-13 shrink-0 font-bold tabular-nums opacity-80">{minuteText(event)}</span>
        <span className="min-w-0 wrap-anywhere">{text}</span>
      </li>,
    );
  }
  if (lines.length === 0) return <p className="py-2 text-muted">{t("commentary.empty")}</p>;
  return <ol className="divide-y divide-soft">{lines}</ol>;
});

const statRows: MatchStat[] = [
  "possession",
  "shots",
  "onTarget",
  "expectedGoals",
  "corners",
  "passes",
  "offsides",
  "fouls",
  "yellowCards",
];

/** The numbers of both teams, side by side. */
export function Stats({
  home,
  away,
  stats,
}: {
  home: ClubCard;
  away: ClubCard;
  stats: MatchStats;
}) {
  const { t } = useTranslation();
  const held = stats.possession.home + stats.possession.away;
  const share = held ? Math.round((100 * stats.possession.home) / held) : 50;
  const goals = (hundredths: number) =>
    (hundredths / 100).toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  return (
    <table className="w-full">
      <caption className="sr-only">{t("viewer.stats.caption")}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">{home.name}</th>
          <th scope="col">{t("viewer.stats.name")}</th>
          <th scope="col">{away.name}</th>
        </tr>
      </thead>
      <tbody>
        {statRows.map((name) => {
          const isShare = name === "possession";
          const [left, right] = isShare
            ? [share, 100 - share]
            : [stats[name].home, stats[name].away];
          const text = (value: number) =>
            isShare
              ? t("viewer.stats.percent", { value })
              : name === "expectedGoals"
                ? goals(value)
                : value;
          const part = left + right ? (100 * left) / (left + right) : 50;
          return (
            <tr key={name}>
              <td className="w-13 py-2 align-top font-bold tabular-nums">{text(left)}</td>
              <th scope="row" className="px-2.5 py-2 text-center font-medium">
                {t(`viewer.stats.${name}`)}
                <span className="mt-1 flex h-2 gap-0.5" aria-hidden="true">
                  <Bar color={home.primaryColor} part={part} />
                  <Bar color={away.primaryColor} part={100 - part} />
                </span>
              </th>
              <td className="w-13 py-2 text-right align-top font-bold tabular-nums">
                {text(right)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const Bar = ({ color, part }: { color: string; part: number }) => (
  <span
    className="rounded-sm border border-line"
    style={{ background: color, flexGrow: part, display: part ? undefined : "none" }}
  />
);

function Lineups({ teams, events }: PanelContent) {
  return (
    <div className="grid gap-4 min-[24rem]:grid-cols-2">
      {sides.map((side) => (
        <Lineup key={side} teams={teams} events={events} side={side} />
      ))}
    </div>
  );
}

function Lineup({ teams, events, side }: Pick<PanelContent, "teams" | "events"> & { side: Side }) {
  const { t } = useTranslation();
  const { club, lineup, bench } = teams[side];
  const changes = events.filter((event) => event.type === "substitution");
  const left = new Set(changes.map(({ offId }) => offId));
  const came = changes.flatMap(({ onId }) => bench.find(({ id }) => id === onId) ?? []);
  const scored = (id: PersonId) =>
    goalsOf(events, side).filter((goal) => goal.playerId === id && !goal.ownGoal).length;
  const cards = events.filter((event) => event.type === "card");
  const row = ({ id, name, number }: TeamPlayer) => {
    const goals = scored(id);
    return (
      <li key={id} className="flex items-center gap-1.5 py-1 text-sm">
        <b className="w-5 shrink-0 text-right tabular-nums">{number}</b>
        <span className={`min-w-0 flex-1 wrap-anywhere ${left.has(id) ? "text-muted" : ""}`}>
          {name}
        </span>
        {goals > 0 && (
          <span
            role="img"
            aria-label={t("viewer.lineup.goals", { count: goals })}
            className="flex items-center gap-1 font-bold"
          >
            <span className="size-3 rounded-full border-3 border-navy bg-white outline outline-white" />
            {goals > 1 && goals}
          </span>
        )}
        {cards
          .filter(({ playerId }) => playerId === id)
          .map(({ sequence, card }) => (
            <span
              key={sequence}
              role="img"
              aria-label={t(`viewer.lineup.${card}`)}
              className={`h-3.5 w-2.5 shrink-0 rounded-xs border border-black/50 ${card === "yellow" ? "bg-[#f2c230]" : "bg-[#c1121f]"}`}
            />
          ))}
        {left.has(id) && <span className="text-muted">{t("viewer.lineup.left")}</span>}
      </li>
    );
  };
  return (
    <section>
      <h3 className="mt-2.5 mb-1 flex items-center gap-2 text-[0.9375rem] font-bold">
        <ClubCrest club={club} className="h-6" />
        {shortName(club.name)}
      </h3>
      <ul>{lineup.map(row)}</ul>
      {came.length > 0 && (
        <>
          <h4 className="mt-2.5 text-sm font-bold text-muted">{t("viewer.lineup.came")}</h4>
          <ul>{came.map(row)}</ul>
        </>
      )}
    </section>
  );
}
