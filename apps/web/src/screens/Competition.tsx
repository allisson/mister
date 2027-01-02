import type { ClubCard } from "@mister/core";
import type {
  ClubStanding,
  CompetitionView,
  LeagueSummary,
  MatchView,
  StageSummary,
  StageTable,
} from "@mister/simulation";
import {
  buttonClass,
  List,
  Panel,
  SelectField,
  textOn,
  usePyramidText,
  useSeasonText,
  useTranslation,
} from "@mister/ui";
import { Link, useParams, useSearchParams } from "react-router";
import { matchDate, matchDay, number, shortName, timeOfDay } from "../format";
import { useAnswer, useCareer } from "../game/GameProvider";
import {
  competitionPath,
  competitionsPath,
  matchdayPath,
  reportPath,
  rulesPath,
} from "./season/paths";
import { Scorers } from "./season/Scorers";
import { Chips, groupName, Stepper, stageName, useMatchdayName } from "./season/stages";
import { Ties } from "./season/Ties";
import { ClubCrest, Loading, NotFound, RowLink, Screen, Section } from "./shared";

/** How a match ended for the club of the manager. Undefined while it has no score. */
export function useOutcome() {
  const { club } = useCareer();
  const { t } = useTranslation();
  return ({ home, score }: MatchView) => {
    if (!score) return undefined;
    const difference = home.id === club?.id ? score.home - score.away : score.away - score.home;
    return t(`match.${difference > 0 ? "win" : difference < 0 ? "loss" : "draw"}`);
  };
}

/** The other club of a match of the manager. */
export function useOpponent() {
  const { club } = useCareer();
  return ({ home, away }: MatchView) => {
    const isHome = home.id === club?.id;
    return { isHome, opponent: isHome ? away : home };
  };
}

/** Where a match of the manager opens: what was kept about it, or the others of the matchday. */
export const matchPath = (match: MatchView) =>
  match.hasReport ? reportPath(match) : matchdayPath(match);

export function Score({ score }: { score: NonNullable<MatchView["score"]> }) {
  return (
    <span className="font-bold whitespace-nowrap tabular-nums">
      {score.home} × {score.away}
    </span>
  );
}

function Side({ club, isHome }: { club: ClubCard; isHome: boolean }) {
  const { club: own } = useCareer();
  return (
    <span
      className={`flex min-w-0 flex-1 items-center gap-2 ${isHome ? "flex-row-reverse text-right" : ""}`}
    >
      <ClubCrest club={club} className="h-6.5" />
      <span className={`min-w-0 wrap-anywhere ${club.id === own?.id ? "font-bold" : ""}`}>
        {shortName(club.name)}
      </span>
    </span>
  );
}

/** Both clubs with the score, or the kickoff, between them. */
export function MatchLine({ match }: { match: MatchView }) {
  const { timeZone } = useCareer();
  return (
    <span className="flex items-center gap-1.5 leading-tight">
      <Side club={match.home} isHome />
      <span className="w-14.5 shrink-0 text-center text-lg">
        {match.score ? (
          <Score score={match.score} />
        ) : (
          <span className="text-base font-semibold text-muted tabular-nums">
            {timeOfDay(match.kickoff, timeZone)}
          </span>
        )}
      </span>
      <Side club={match.away} isHome={false} />
    </span>
  );
}

/** On Home: the position of the club, and its next and last matches. */
export function League({ league }: { league: LeagueSummary }) {
  const { t } = useTranslation();
  const { timeZone } = useCareer();
  const outcomeOf = useOutcome();
  const opponentOf = useOpponent();
  const tp = usePyramidText();
  const nameOf = useMatchdayName();
  const { id, name, season, state, standing, run, next, last } = league;
  const status =
    run && run.status !== "open" ? tp(`run.${run.status}`, { to: run.to ?? "" }) : undefined;
  const matches = [
    { match: next, label: "league.next" },
    { match: last, label: "league.last" },
  ] as const;
  return (
    <Section
      title={name}
      action={
        <Link to={competitionPath(id)} className={`-my-2 ${buttonClass("text", "sm")}`}>
          {t("league.see")}
        </Link>
      }
    >
      {state === "held" && standing ? (
        <List>
          {standing.played > 0 && (
            <li>
              <RowLink
                to={competitionPath(id)}
                icon={
                  <span className="min-w-9 text-2xl font-extrabold tabular-nums">
                    {t("league.position", { position: standing.position })}
                  </span>
                }
                title={run?.group ? groupName(tp, run.group) : t("league.standings")}
                detail={[
                  pointsText(t, standing),
                  status ?? (run?.stageType === "knockout" && stageName(tp, run.stageId)),
                ]
                  .filter(Boolean)
                  .join(". ")}
              />
            </li>
          )}
          {matches.map(({ match, label }) => {
            if (!match) return null;
            const { isHome, opponent } = opponentOf(match);
            const date = matchDate(match.kickoff, timeZone);
            return (
              <li key={label}>
                <RowLink
                  to={matchPath(match)}
                  icon={<ClubCrest club={opponent} className="h-9" />}
                  above={`${t(label)} · ${nameOf(match)}`}
                  title={t(isHome ? "match.homeTo" : "match.awayTo", {
                    club: shortName(opponent.name),
                  })}
                  detail={
                    match.score
                      ? `${outcomeOf(match)} · ${date}`
                      : `${date}, ${timeOfDay(match.kickoff, timeZone)}`
                  }
                  end={match.score && <Score score={match.score} />}
                />
              </li>
            );
          })}
        </List>
      ) : (
        <Panel className="px-4 py-3.5">
          <p>
            {state === "held"
              ? t("league.otherClubs")
              : t(`league.${state}`, { name, season, next: season + 1 })}
          </p>
        </Panel>
      )}
    </Section>
  );
}

function pointsText(t: ReturnType<typeof useTranslation>["t"], { points, played }: ClubStanding) {
  return t("league.pointsIn", {
    points: t("league.points", { count: points }),
    matches: t("league.matches", { count: played }),
  });
}

/** Who won an edition, in the colors of the club. */
export function ChampionBand({
  club,
  season,
  points,
}: {
  club: ClubCard;
  season: number;
  /** Null when a final decided it. */
  points: number | null;
}) {
  const { t } = useTranslation();
  const tp = usePyramidText();
  return (
    <div
      className="flex items-center gap-3.5 rounded-xl px-4 py-3.5"
      style={{ background: club.primaryColor, color: textOn(club.primaryColor) }}
    >
      <ClubCrest club={club} className="h-12" />
      <div className="min-w-0">
        <p className="text-sm">{t("league.champion", { season })}</p>
        <p className="text-lg leading-tight font-bold wrap-anywhere">{club.name}</p>
        <p className="text-sm">
          {points === null ? tp("end.final") : t("league.points", { count: points })}
        </p>
      </div>
    </div>
  );
}

type Row = StageTable[number];

// What does not fit on a narrow phone leaves, so that the table never scrolls sideways.
const columns: { key: ColumnKey; value: (row: Row) => number; className: string }[] = [
  { key: "points", value: (row) => row.points, className: "w-7.5 sm:w-11 font-bold" },
  { key: "played", value: (row) => row.played, className: "w-7 sm:w-11" },
  { key: "wins", value: (row) => row.wins, className: "w-7 sm:w-11" },
  { key: "draws", value: (row) => row.draws, className: "w-7 max-[374px]:hidden sm:w-11" },
  { key: "losses", value: (row) => row.losses, className: "w-7 max-[374px]:hidden sm:w-11" },
  { key: "goalsFor", value: (row) => row.goalsFor, className: "w-11 max-sm:hidden" },
  { key: "goalsAgainst", value: (row) => row.goalsAgainst, className: "w-11 max-sm:hidden" },
  {
    key: "goalDifference",
    value: (row) => row.goalsFor - row.goalsAgainst,
    className: "w-9.5 sm:w-11",
  },
];
type ColumnKey =
  | "points"
  | "played"
  | "wins"
  | "draws"
  | "losses"
  | "goalsFor"
  | "goalsAgainst"
  | "goalDifference";

const zoneColors = { promotion: "bg-accent", next: "bg-[#3b82f6]", relegation: "bg-danger" };

/** The table of a group. A bar beside each place says what it gives, and a line under it explains. */
function Standings({ rows, title }: { rows: Row[]; title: string }) {
  const { t } = useTranslation();
  const tp = usePyramidText();
  const nameOf = (zone: NonNullable<Row["zone"]>) =>
    zone.kind === "next" ? stageName(tp, zone.stageId) : tp(`zone.${zone.kind}`);
  const zones = new Map(rows.flatMap(({ zone }) => (zone ? [[nameOf(zone), zone.kind]] : [])));
  const { club: own } = useCareer();
  const signed = (value: number) => (value > 0 ? `+${value}` : number(value).replace("-", "−"));
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-xl border border-soft bg-surface">
        <table className="w-full table-fixed border-collapse">
          <caption className="sr-only">{title}</caption>
          <thead className="text-sm text-muted">
            <tr className="h-10">
              <th scope="col" className="pl-9 text-left font-semibold">
                {t("league.club")}
              </th>
              {columns.map(({ key, className }) => (
                <th
                  key={key}
                  scope="col"
                  className={`pr-1.5 text-right font-semibold ${className.replace("font-bold", "")}`}
                >
                  <abbr title={t(`league.column.${key}`)} className="no-underline">
                    {t(`league.columnShort.${key}`)}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const isOwn = row.clubId === own?.id;
              return (
                <tr key={row.clubId} className={`border-t border-soft ${isOwn ? "bg-info" : ""}`}>
                  <th scope="row" className="relative pl-2 text-left font-normal">
                    {row.zone && (
                      <span
                        className={`absolute inset-y-1 left-0 w-1 rounded-r-full ${zoneColors[row.zone.kind]}`}
                      >
                        <span className="sr-only">{nameOf(row.zone)}</span>
                      </span>
                    )}
                    <span className="flex items-center gap-2">
                      <span className="w-5 shrink-0 text-right text-sm font-semibold text-muted tabular-nums">
                        {index + 1}
                      </span>
                      <ClubCrest club={row.club} className="h-6" />
                      <Link
                        to={`/clubes/${row.clubId}`}
                        className={`flex min-h-11 min-w-0 items-center text-[0.9375rem] leading-tight sm:text-base ${isOwn ? "font-bold" : ""}`}
                      >
                        <span className="min-w-0 wrap-anywhere">{shortName(row.club.name)}</span>
                      </Link>
                    </span>
                  </th>
                  {columns.map(({ key, value, className }) => (
                    <td key={key} className={`pr-1.5 text-right tabular-nums ${className}`}>
                      {key === "goalDifference" ? signed(value(row)) : value(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {zones.size > 0 && (
        <p aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {[...zones].map(([name, kind]) => (
            <span key={name} className="flex items-center gap-1.5">
              <span className={`h-3.5 w-1 rounded-full ${zoneColors[kind]}`} />
              {name}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function Matchday({
  competitionId,
  season,
  stage,
  group,
  matchday,
  onChange,
}: {
  competitionId: string;
  season: number;
  stage: StageSummary;
  group: number | undefined;
  matchday: number;
  onChange: (matchday: number) => void;
}) {
  const { t } = useTranslation();
  const { club, timeZone } = useCareer();
  const matches = useAnswer(
    (game) => game.matchday(competitionId, season, matchday, group),
    `${competitionId} ${season} ${matchday} ${group}`,
  );
  const days = Map.groupBy(matches ?? [], ({ kickoff }) => matchDay(kickoff, timeZone));
  const { first, last } = stage.matchdays ?? { first: 1, last: 1 };
  return (
    <div className="flex flex-col gap-3.5">
      <Stepper
        label={t("league.matchdayLabel")}
        previous={t("league.previousMatchday")}
        next={t("league.nextMatchday")}
        options={Array.from({ length: last - first + 1 }, (_, index) => ({
          value: first + index,
          text: t("league.matchday", { matchday: index + 1 }),
        }))}
        value={matchday}
        onChange={onChange}
      />
      {[...days].map(([day, matches]) => (
        <section key={day} className="flex flex-col gap-1.5">
          <h3 className="text-lg font-bold">{day}</h3>
          <List>
            {matches.map((match) => {
              const isOwn = match.home.id === club?.id || match.away.id === club?.id;
              return (
                <li key={match.home.id} className={`-mx-4 px-2 py-3 ${isOwn ? "bg-info" : ""}`}>
                  <MatchLine match={match} />
                </li>
              );
            })}
          </List>
        </section>
      ))}
    </div>
  );
}

/** Which stage to show. Several knockout stages in a row share one button. */
function StagePicker({
  stages,
  stage,
  onChange,
}: {
  stages: readonly StageSummary[];
  stage: StageSummary;
  onChange: (id: string) => void;
}) {
  const tp = usePyramidText();
  const ties = stages.filter(({ type }) => type === "knockout");
  const isJoined = ties.length > 1;
  const chips = stages.flatMap(({ id, type }) => {
    if (type !== "knockout" || !isJoined) return [{ value: id, text: stageName(tp, id) }];
    return id === ties[0]?.id ? [{ value: "knockout", text: tp("stage.knockout") }] : [];
  });
  if (chips.length < 2) return null;
  const isTie = isJoined && stage.type === "knockout";
  const started = ties.filter(({ isStarted }) => isStarted);
  return (
    <>
      <Chips
        label={tp("stage.label")}
        options={chips}
        value={isTie ? "knockout" : stage.id}
        onChange={(value) =>
          onChange(value === "knockout" ? ((started.at(-1) ?? ties[0])?.id ?? "") : value)
        }
      />
      {isTie && (
        <div className="max-w-xl">
          <Stepper
            label={tp("stage.rounds")}
            previous={tp("stage.previous")}
            next={tp("stage.next")}
            options={ties.map(({ id }) => ({ value: id, text: stageName(tp, id) }))}
            value={stage.id}
            onChange={onChange}
          />
        </div>
      )}
    </>
  );
}

/** The season, the stage, the group and the part shown live in the address, so going back keeps them. */
export function Competition() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const chosen = Number(params.get("temporada")) || undefined;
  const view = useAnswer((game) => game.competition(id, chosen), `${id} ${chosen}`);
  if (view === undefined) return <Loading />;
  if (!view) return <NotFound />;
  const { edition } = view;
  if (!edition) {
    return (
      <Screen title={view.name} back={{ to: "/", label: t("nav.home") }}>
        <p className="text-muted">{t("league.noEdition")}</p>
      </Screen>
    );
  }
  return <EditionScreen view={view} edition={edition} />;
}

function EditionScreen({
  view: { id, name, seasons },
  edition,
}: {
  view: CompetitionView;
  edition: NonNullable<CompetitionView["edition"]>;
}) {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const tp = usePyramidText();
  const [params, setParams] = useSearchParams();
  const { season, stages, champion, championPoints } = edition;
  const asked = Number(params.get("rodada"));
  const has = ({ matchdays }: StageSummary) =>
    matchdays !== null && matchdays.first <= asked && asked <= matchdays.last;
  const stage =
    stages.find(({ id }) => id === params.get("fase")) ??
    stages.find(has) ??
    stages.find(({ id }) => id === edition.stageId) ??
    (stages[0] as StageSummary);
  const isTie = stage.type === "knockout";
  const askedGroup = Number(params.get("grupo") ?? Number.NaN);
  const group =
    stage.groups.length === 0
      ? undefined
      : stage.groups[askedGroup]
        ? askedGroup
        : (stage.ownGroup ?? 0);
  const matchday = has(stage) ? asked : stage.matchday;
  const isScorers = params.has("artilheiros");
  const isMatchday = !isScorers && !isTie && params.has("rodada");
  const view = useAnswer(
    async (game) =>
      stage.isStarted
        ? game.stage(id, season, stage.id, group)
        : ({ tables: [], ties: [] } as const),
    `${id} ${season} ${stage.id} ${group}`,
  );
  const address = (change: Record<string, string | number>) => ({
    search: new URLSearchParams(
      Object.entries({ temporada: season, fase: stage.id, ...change }).map(([key, value]) => [
        key,
        String(value),
      ]),
    ).toString(),
  });
  const go = (change: Record<string, string | number>) =>
    setParams(address(change).search, { replace: true });
  const inGroup: Record<string, number> = group === undefined ? {} : { grupo: group };
  const tabs = [
    {
      label: t("league.standings"),
      to: address(inGroup),
      isCurrent: !isMatchday && !isScorers,
    },
    {
      label: t("league.matchdays"),
      to: address({ ...inGroup, rodada: matchday }),
      isCurrent: isMatchday,
    },
    { label: ts("scorers.tab"), to: address({ artilheiros: 1 }), isCurrent: isScorers },
  ];
  const table = view?.tables[0];
  const groupTitle = group === undefined ? undefined : stage.groups[group];
  const title = groupTitle ? groupName(tp, groupTitle) : t("league.standings");
  return (
    <Screen
      title={name}
      back={{ to: competitionsPath, label: tp("competitions.title") }}
      heading={
        <div className="flex items-center justify-between gap-3">
          <h1 className="min-w-0 text-2xl font-bold wrap-anywhere">{name}</h1>
          <SelectField
            label={t("league.season")}
            className="shrink-0"
            value={season}
            onChange={({ target }) => setParams({ temporada: target.value }, { replace: true })}
          >
            {seasons.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </SelectField>
        </div>
      }
    >
      {champion && <ChampionBand club={champion} season={season} points={championPoints} />}
      <nav aria-label={name} className="flex gap-1.5">
        {tabs.map(({ label, to, isCurrent }, index) =>
          // The ties are already the matches.
          isTie && index === 1 ? null : (
            <Link
              key={label}
              to={to}
              replace
              aria-current={isCurrent ? "page" : undefined}
              className={`flex min-h-11 flex-1 items-center justify-center rounded-lg border font-semibold max-[24rem]:text-sm xl:flex-none xl:px-5 ${isCurrent ? "border-accent bg-accent text-on-accent" : "border-line bg-surface"}`}
            >
              {isTie && index === 0 ? tp("tie.all") : label}
            </Link>
          ),
        )}
      </nav>
      {isScorers ? (
        <div className="max-w-3xl">
          <Scorers competitionId={id} season={season} />
        </div>
      ) : (
        <>
          <StagePicker stages={stages} stage={stage} onChange={(fase) => go({ fase })} />
          {group !== undefined && (
            <div className="max-w-xl">
              <Stepper
                label={tp("group.label")}
                previous={tp("group.previous")}
                next={tp("group.next")}
                options={stage.groups.map((found) => ({
                  value: found.index,
                  text:
                    found.index === stage.ownGroup
                      ? tp("group.own", { group: groupName(tp, found) })
                      : groupName(tp, found),
                }))}
                value={group}
                onChange={(grupo) => go(isMatchday ? { grupo, rodada: matchday } : { grupo })}
              />
            </div>
          )}
          {!stage.isStarted && <p className="text-muted">{tp("stage.notStarted")}</p>}
          {view && "prize" in view && isTie && <Ties view={view} />}
          {stage.isStarted && !isTie && (
            <div className="gap-8 xl:flex xl:items-start">
              <div className={`xl:block xl:w-140 xl:shrink-0 ${isMatchday ? "hidden" : ""}`}>
                <h2 className="mb-2 hidden text-lg font-bold xl:block">{title}</h2>
                {table && <Standings rows={table.rows} title={title} />}
              </div>
              <div className={`min-w-0 xl:block xl:flex-1 ${isMatchday ? "" : "hidden"}`}>
                <h2 className="mb-2 hidden text-lg font-bold xl:block">{t("league.matchdays")}</h2>
                <Matchday
                  competitionId={id}
                  season={season}
                  stage={stage}
                  group={group}
                  matchday={matchday}
                  onChange={(rodada) => go({ ...inGroup, rodada })}
                />
              </div>
            </div>
          )}
        </>
      )}
      <div className="max-w-3xl">
        <List>
          <li>
            <RowLink
              to={rulesPath(id, season)}
              title={tp("rules.title")}
              detail={tp("rules.detail")}
            />
          </li>
        </List>
      </div>
    </Screen>
  );
}
