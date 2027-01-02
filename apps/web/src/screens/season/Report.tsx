import type { Incident } from "@mister/core";
import type { ReportView, TeamPlayer, TeamView } from "@mister/simulation";
import {
  Banner,
  buttonClass,
  List,
  Panel,
  usePyramidText,
  useSeasonText,
  useTranslation,
} from "@mister/ui";
import { type KeyboardEvent, useState } from "react";
import { Link, useParams } from "react-router";
import { shortName } from "../../format";
import { useAnswer, useCareer } from "../../game/GameProvider";
import { useOutcome } from "../Competition";
import { minuteLabel } from "../match/commentary";
import { Stats } from "../match/Panel";
import { Card, ClubCrest, Fitness, Loading, NotFound, Screen, Section } from "../shared";
import { competitionPath, matchdayPath, seasonPath } from "./paths";
import { around, MovedTable, ScoreLine } from "./Round";
import { useMatchdayName } from "./stages";

const tabs = ["summary", "stats", "teams", "round"] as const;
type Tab = (typeof tabs)[number];

const names = new Intl.ListFormat("pt-BR");

/** What is left of a match of the manager. */
export function Report() {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const { id = "", season = "", matchday = "" } = useParams();
  const report = useAnswer((game) => game.report(id, Number(season), Number(matchday)));
  const league = useAnswer((game) => game.competition(id, Number(season)));
  const outcomeOf = useOutcome();
  const tp = usePyramidText();
  const nameOf = useMatchdayName();
  const [tab, setTab] = useState<Tab>("summary");
  if (report === undefined) return <Loading />;
  if (!report) return <NotFound />;

  const { match, competition, stadium, stats, home, away } = report;
  // The last match of the club also ends the season for the manager.
  const isOver = !report.next && league?.edition?.isClosed;
  const { run, tie } = report;
  const isOut = !report.next && run !== null && run.status !== "open" && !isOver;
  const body = {
    summary: () => <Summary report={report} />,
    stats: () =>
      stats && (
        <Panel className="max-w-3xl px-4 py-2">
          <Stats home={match.home} away={match.away} stats={stats} />
        </Panel>
      ),
    teams: () => (
      <Panel className="grid max-w-3xl gap-4 px-4 pt-1 pb-4 min-[24rem]:grid-cols-2">
        <Team team={home} side="home" incidents={report.incidents} />
        <Team team={away} side="away" incidents={report.incidents} />
      </Panel>
    ),
    round: () => <Matchday report={report} />,
  };
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const index = (tabs.indexOf(tab) + step + tabs.length) % tabs.length;
    setTab(tabs[index] as Tab);
    (event.currentTarget.children[index] as HTMLElement).focus();
  };
  return (
    <Screen
      title={ts("report.title")}
      back={{ to: "/calendario", label: t("nav.calendar") }}
      heading={
        <section className="rounded-xl border border-soft bg-surface px-3 py-4 text-center">
          <h1 className="sr-only">
            {t("viewer.scoreValue", {
              home: match.home.name,
              homeGoals: match.score?.home ?? 0,
              awayGoals: match.score?.away ?? 0,
              away: match.away.name,
            })}
          </h1>
          <div className="flex items-start gap-2">
            <ScoreSide report={report} side="home" />
            <p className="flex flex-col self-center">
              <b
                className="text-4xl max-[22.4rem]:text-3xl whitespace-nowrap tabular-nums"
                aria-hidden="true"
              >
                {match.score?.home} – {match.score?.away}
              </b>
              <span className="text-sm font-semibold">{outcomeOf(match)}</span>
            </p>
            <ScoreSide report={report} side="away" />
          </div>
          {match.shootout && (
            <p className="mt-2 font-semibold">{tp("report.shootout", match.shootout)}</p>
          )}
          <p className="mt-2 text-sm text-muted">
            {ts("report.place", {
              competition,
              season: match.season,
              matchday: nameOf(match),
              stadium,
            })}
          </p>
          {report.isForfeit && <p className="text-sm font-bold">{ts("report.forfeit")}</p>}
        </section>
      }
    >
      {tie && <TieResult report={report} />}
      {isOut && (
        <div className="overflow-hidden rounded-xl">
          <Banner
            look="info"
            title={tp(
              run.status === "promoted"
                ? "report.runPromoted"
                : run.status === "relegated"
                  ? "report.runRelegated"
                  : "report.runOver",
              { to: run.to ?? "" },
            )}
          >
            {tp("report.runBody", { name: competition, season: match.season })}
          </Banner>
        </div>
      )}
      {isOver && (
        <div className="overflow-hidden rounded-xl">
          <Banner
            look="info"
            title={ts("report.seasonOver", { name: competition, season: match.season })}
            actions={
              <Link to={seasonPath(match)} className={buttonClass("main", "sm")}>
                {ts("report.seeSeason")}
              </Link>
            }
          />
        </div>
      )}
      <div
        role="tablist"
        aria-label={ts("report.title")}
        className="flex border-b border-soft"
        onKeyDown={move}
      >
        {tabs.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`tab-${name}`}
            aria-selected={name === tab}
            aria-controls="report-panel"
            tabIndex={name === tab ? 0 : -1}
            onClick={() => setTab(name)}
            className="min-h-11.5 min-w-0 flex-auto cursor-pointer border-b-3 border-transparent px-1 text-[0.9375rem] font-semibold text-muted aria-selected:border-accent aria-selected:text-ink md:flex-none md:px-5"
          >
            {name === "round" ? (
              ts("round.tab")
            ) : name === "stats" ? (
              <>
                <span className="max-[23rem]:hidden">{ts("report.stats")}</span>
                <span className="min-[23rem]:hidden">{ts("round.statsShort")}</span>
              </>
            ) : (
              ts(`report.${name}`)
            )}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="report-panel" aria-labelledby={`tab-${tab}`}>
        {match.hasReport || tab === "round" ? (
          body[tab]()
        ) : (
          <p className="text-muted">
            {ts(report.isForfeit ? "report.forfeit" : "report.noDetails")}
          </p>
        )}
      </div>
    </Screen>
  );
}

const playersOf = ({ home, away }: ReportView) =>
  new Map(
    [home, away].flatMap(({ lineup, bench }) =>
      [...lineup, ...bench].map((player) => [player.id, player] as const),
    ),
  );

function ScoreSide({ report, side }: { report: ReportView; side: "home" | "away" }) {
  const { club } = report[side];
  const players = playersOf(report);
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
      <ClubCrest club={club} className="h-12" />
      <b className="leading-tight wrap-anywhere max-[22.4rem]:text-sm">{shortName(club.name)}</b>
      <ul className="text-sm text-muted">
        {report.incidents.map(
          (incident) =>
            incident.type === "goal" &&
            incident.side === side && (
              <li key={`${incident.period} ${incident.minute} ${incident.playerId}`}>
                {players.get(incident.playerId)?.name} {minuteLabel(incident)}
              </li>
            ),
        )}
      </ul>
    </div>
  );
}

function Summary({ report }: { report: ReportView }) {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const { club } = useCareer();
  const { next, fitness, table, suspended, incidents, side } = report;
  const own = table.find(({ clubId }) => clubId === club?.id);
  const players = playersOf(report);
  const values = own && {
    position: own.position,
    before: own.position + own.moved,
    points: t("league.points", { count: own.points }),
  };
  const injuries = incidents.flatMap((found) =>
    found.type === "injury" && found.side === side ? [found] : [],
  );
  const late = fitness.filter(({ isReady }) => !isReady).map(({ name }) => name);
  const rival = next && (next.home.id === club?.id ? next.away : next.home);
  return (
    <div className="grid gap-5 md:grid-cols-2 md:gap-8">
      <div className="flex min-w-0 flex-col gap-5">
        {report.kicks.length > 0 && <Shootout report={report} />}
        {(own || suspended.length > 0 || injuries.length > 0) && (
          <Section title={ts("report.changed")}>
            <List>
              {own && values && (
                <li className="py-2.5 font-bold">
                  {ts(
                    own.played === 1
                      ? "report.debut"
                      : own.moved > 0
                        ? "report.rose"
                        : own.moved < 0
                          ? "report.fell"
                          : "report.stayed",
                    values,
                  )}
                </li>
              )}
              {suspended.map((name) => (
                <li key={name} className="flex items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <b className="block">{ts("report.suspended", { name })}</b>
                    <span className="block text-sm text-muted">
                      {next ? ts("report.suspendedRound") : ts("report.suspendedEnd")}
                    </span>
                  </span>
                  <Card card="red" />
                </li>
              ))}
              {injuries.map(({ playerId, severity }) => (
                <li key={playerId} className="flex items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <b className="block">
                      {ts("report.injured", { name: players.get(playerId)?.name ?? "" })}
                    </b>
                    <span className="block text-sm text-muted">{ts(`report.${severity}`)}</span>
                  </span>
                  <Fitness value={fitness.find(({ id }) => id === playerId)?.fitness ?? 0} />
                </li>
              ))}
            </List>
          </Section>
        )}
        <Section title={ts("report.fitness")}>
          <List>
            {fitness.map(({ id, name, fitness }) => (
              <li key={id} className="flex min-h-11 items-center gap-3 py-1.5">
                <b className="min-w-0 flex-1 wrap-anywhere">{name}</b>
                <Fitness value={fitness} />
              </li>
            ))}
          </List>
          {next && rival && (
            <p className="text-sm text-muted">
              {ts(next.home.id === club?.id ? "report.nextHome" : "report.nextAway", {
                count: next.days,
                club: shortName(rival.name),
              })}{" "}
              {late.length > 0
                ? ts("report.notReady", { names: names.format(late) })
                : ts("report.allReady")}
            </p>
          )}
        </Section>
      </div>
      <Section title={ts("report.events")}>
        {incidents.length > 0 ? (
          <Events report={report} />
        ) : (
          <p className="text-muted">{ts("report.noEvents")}</p>
        )}
      </Section>
    </div>
  );
}

/** Who won the tie, or what the first leg left. */
function TieResult({ report: { match, tie } }: { report: ReportView }) {
  const tp = usePyramidText();
  if (!tie) return null;
  const { winner, prize, total } = tie;
  const { home, away, shootout } = match;
  const club = winner && shortName((winner.id === home.id ? home : away).name);
  return (
    <section className="rounded-xl bg-info px-3.5 py-3">
      <h2 className="font-bold">
        {!club
          ? tp("report.first")
          : !prize
            ? tp("report.through", { club })
            : prize.award === "promotion"
              ? tp("report.promoted", { club, to: prize.to })
              : tp("report.champion", { club })}
      </h2>
      <p>
        {tp("report.total", {
          home: shortName(home.name),
          away: shortName(away.name),
          homeGoals: total.home,
          awayGoals: total.away,
        })}{" "}
        {shootout &&
          tp("report.byShootout", {
            winner: Math.max(shootout.home, shootout.away),
            loser: Math.min(shootout.home, shootout.away),
          })}
        {winner?.by === "host" && tp("report.byHost")}
      </p>
    </section>
  );
}

/** Every kick of each side, in order. */
function Shootout({ report: { kicks, match } }: { report: ReportView }) {
  const tp = usePyramidText();
  return (
    <Section title={tp("report.kicks")}>
      <Panel className="divide-y divide-soft px-4">
        {(["home", "away"] as const).map((side) => (
          <div key={side} className="py-2.5">
            <p className="flex items-center gap-2 font-bold">
              <ClubCrest club={match[side]} className="h-6" />
              <span className="min-w-0 flex-1 wrap-anywhere">{shortName(match[side].name)}</span>
              <span className="text-lg tabular-nums">{match.shootout?.[side]}</span>
            </p>
            <ol className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm">
              {kicks
                .filter((kick) => kick.side === side)
                .map(({ name, scored }, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes
                  <li key={index} className="flex items-center gap-1">
                    <span
                      aria-hidden="true"
                      className={`flex size-5 items-center justify-center rounded-full text-xs font-bold ${scored ? "bg-accent text-on-accent" : "bg-danger text-on-danger"}`}
                    >
                      {scored ? "✓" : "✕"}
                    </span>
                    <span className="sr-only">
                      {tp(scored ? "report.scored" : "report.missed")}:{" "}
                    </span>
                    {name}
                  </li>
                ))}
            </ol>
          </div>
        ))}
      </Panel>
      <p className="text-sm text-muted">{tp("report.kicksHint")}</p>
    </Section>
  );
}

const strong = "-mx-4 bg-info px-4 font-extrabold";

function Events({ report }: { report: ReportView }) {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const players = playersOf(report);
  const nameOf = (id: TeamPlayer["id"]) => players.get(id)?.name ?? "";
  const textOf = (incident: Incident) => {
    const club = shortName(report[incident.side].club.name);
    switch (incident.type) {
      case "goal": {
        const name = nameOf(incident.playerId);
        if (incident.ownGoal) return ts("incident.ownGoal", { name, club });
        return incident.assistId
          ? ts("incident.goalAssist", { name, club, assist: nameOf(incident.assistId) })
          : ts("incident.goal", { name, club });
      }
      case "card":
        return t(`commentary.${incident.card}`, { name: nameOf(incident.playerId) });
      case "injury":
        return t("commentary.injury", { name: nameOf(incident.playerId) });
      case "substitution":
        return t("commentary.substitution", {
          club,
          off: nameOf(incident.offId),
          on: nameOf(incident.onId),
        });
    }
  };
  return (
    <ol className="divide-y divide-soft overflow-hidden rounded-xl border border-soft bg-surface px-4">
      {report.incidents.map((incident, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes
        <li key={index} className={`flex gap-2.5 py-2 ${incident.type === "goal" ? strong : ""}`}>
          <span className="w-13 shrink-0 font-bold tabular-nums opacity-80">
            {minuteLabel(incident)}
          </span>
          <span className="min-w-0 wrap-anywhere">{textOf(incident)}</span>
        </li>
      ))}
    </ol>
  );
}

function Team({
  team: { club, lineup, bench },
  side,
  incidents,
}: {
  team: TeamView;
  side: "home" | "away";
  incidents: readonly Incident[];
}) {
  const { t } = useTranslation();
  const changes = incidents.flatMap((found) => (found.type === "substitution" ? [found] : []));
  const came = changes.flatMap(({ onId }) => bench.find(({ id }) => id === onId) ?? []);
  const row = ({ id, name, number }: TeamPlayer) => {
    const goals = incidents.filter(
      (found) =>
        found.type === "goal" && found.side === side && found.playerId === id && !found.ownGoal,
    ).length;
    const change = changes.find(({ offId, onId }) => offId === id || onId === id);
    return (
      <li key={id} className="flex items-center gap-1.5 py-1 text-sm">
        <b className="w-5 shrink-0 text-right tabular-nums">{number}</b>
        <span
          className={`min-w-0 flex-1 wrap-anywhere ${change?.offId === id ? "text-muted" : ""}`}
        >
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
        {incidents.map(
          (found) =>
            found.type === "card" &&
            found.playerId === id && (
              <span key={found.card} className="flex">
                <Card card={found.card} />
                <span className="sr-only">{t(`viewer.lineup.${found.card}`)}</span>
              </span>
            ),
        )}
        {change && <span className="text-muted tabular-nums">{minuteLabel(change)}</span>}
      </li>
    );
  };
  return (
    <section>
      <h2 className="mt-2.5 mb-1 flex items-center gap-2 text-[0.9375rem] font-bold">
        <ClubCrest club={club} className="h-6" />
        {shortName(club.name)}
      </h2>
      <ul>{lineup.map(row)}</ul>
      {came.length > 0 && (
        <>
          <h3 className="mt-2.5 text-sm font-bold text-muted">{t("viewer.lineup.came")}</h3>
          <ul>{came.map(row)}</ul>
        </>
      )}
    </section>
  );
}

function Matchday({ report }: { report: ReportView }) {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const { club } = useCareer();
  const tp = usePyramidText();
  const nameOf = useMatchdayName();
  const { match, matchday, table } = report;
  return (
    <div className="grid gap-5 md:grid-cols-2 md:gap-8">
      <Section
        title={nameOf(match)}
        action={
          <Link to={matchdayPath(match)} className={`-my-2 ${buttonClass("text", "sm")}`}>
            {match.stage.type === "knockout" ? tp("report.seeTies") : t("league.seeMatchday")}
          </Link>
        }
      >
        <ul className="divide-y divide-soft overflow-hidden rounded-xl border border-soft bg-surface px-4">
          {matchday.map(({ match: { home, away, score } }) => (
            <ScoreLine
              key={home.id}
              home={home}
              away={away}
              score={score}
              isOwn={home.id === club?.id || away.id === club?.id}
            />
          ))}
        </ul>
      </Section>
      {table.length > 0 && (
        <Section title={t("league.standings")}>
          <MovedTable rows={around(table, club?.id)} />
          <p className="text-sm text-muted">{ts("round.tableHint")}</p>
          <Link
            to={`${competitionPath(match.competitionId)}?temporada=${match.season}&fase=${match.stage.id}`}
            className={buttonClass("line")}
          >
            {ts("report.seeAll")}
          </Link>
        </Section>
      )}
    </div>
  );
}
