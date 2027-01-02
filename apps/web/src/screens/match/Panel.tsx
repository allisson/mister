import type { MatchEvent, PersonId, Side } from "@mister/match-engine";
import type { Exhibition, ExhibitionPlayer } from "@mister/simulation";
import { useTranslation } from "@mister/ui";
import { type KeyboardEvent, memo, type ReactNode, useMemo } from "react";
import { shortName } from "../../format";
import { ClubCrest } from "../shared";
import { commentary, goalsOf, minuteText, playersOf } from "./commentary";

export const tabs = ["commentary", "stats", "lineups"] as const;
export type Tab = (typeof tabs)[number];

export interface PanelContent {
  teams: Exhibition;
  /** What already happened. */
  events: readonly MatchEvent[];
  possession: Record<Side, number>;
}

const sides = ["home", "away"] as const;

export function PanelTabs({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
  const { t } = useTranslation();
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const index = (tabs.indexOf(tab) + step + tabs.length) % tabs.length;
    onTab(tabs[index] as Tab);
    (event.currentTarget.children[index] as HTMLElement).focus();
  };
  return (
    <div
      role="tablist"
      aria-label={t("viewer.panel")}
      className="flex min-w-0 flex-1"
      onKeyDown={move}
    >
      {tabs.map((name) => (
        <button
          key={name}
          type="button"
          role="tab"
          id={`tab-${name}`}
          aria-selected={name === tab}
          aria-controls="match-panel"
          tabIndex={name === tab ? 0 : -1}
          onClick={() => onTab(name)}
          className="min-h-11.5 min-w-0 flex-auto cursor-pointer border-b-3 border-transparent px-1.5 text-[0.9375rem] font-semibold text-muted focus-visible:-outline-offset-3 aria-selected:border-accent aria-selected:text-ink"
        >
          {t(`viewer.tab.${name}`)}
        </button>
      ))}
    </div>
  );
}

export function PanelBody({
  tab,
  content,
  className = "",
}: {
  tab: Tab;
  content: PanelContent;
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
      {tab === "stats" && <Stats {...content} />}
      {tab === "lineups" && <Lineups {...content} />}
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

function Stats({ teams, events, possession }: PanelContent) {
  const { t } = useTranslation();
  const count = (test: (event: MatchEvent) => boolean) =>
    sides.map(
      (side) =>
        events.filter((event) => "side" in event && event.side === side && test(event)).length,
    ) as [number, number];
  const held = possession.home + possession.away;
  const share = held ? Math.round((100 * possession.home) / held) : 50;
  const goals = count((event) => event.type === "goal" && !event.ownGoal);
  const saves = count((event) => event.type === "save");
  const rows = [
    ["possession", [share, 100 - share]],
    ["shots", count(({ type }) => type === "shot")],
    // The goalkeeper who saved is on the other side.
    ["onTarget", [goals[0] + saves[1], goals[1] + saves[0]]],
    ["corners", count((event) => event.type === "restart" && event.kind === "corner")],
    ["passes", count(({ type }) => type === "pass")],
    ["offsides", count(({ type }) => type === "offside")],
    ["fouls", count(({ type }) => type === "foul")],
    ["yellowCards", count((event) => event.type === "card" && event.card !== "red")],
  ] as const;
  return (
    <table className="w-full">
      <caption className="sr-only">{t("viewer.stats.caption")}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">{teams.home.club.name}</th>
          <th scope="col">{t("viewer.stats.name")}</th>
          <th scope="col">{teams.away.club.name}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, [home, away]]) => {
          const text = (value: number) =>
            name === "possession" ? t("viewer.stats.percent", { value }) : value;
          const part = home + away ? (100 * home) / (home + away) : 50;
          return (
            <tr key={name}>
              <td className="w-13 py-2 align-top font-bold tabular-nums">{text(home)}</td>
              <th scope="row" className="px-2.5 py-2 text-center font-medium">
                {t(`viewer.stats.${name}`)}
                <span className="mt-1 flex h-2 gap-0.5" aria-hidden="true">
                  <Bar color={teams.home.club.primaryColor} part={part} />
                  <Bar color={teams.away.club.primaryColor} part={100 - part} />
                </span>
              </th>
              <td className="w-13 py-2 text-right align-top font-bold tabular-nums">
                {text(away)}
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
  const row = ({ id, name, number }: ExhibitionPlayer) => {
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
