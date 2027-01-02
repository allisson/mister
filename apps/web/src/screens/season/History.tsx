import type { Scorer, SeasonView } from "@mister/simulation";
import {
  buttonClass,
  Icon,
  List,
  Panel,
  textOn,
  usePyramidText,
  useSeasonText,
  useTranslation,
} from "@mister/ui";
import { Link, useNavigate, useParams } from "react-router";
import { shortName } from "../../format";
import { useAnswer, useCareer } from "../../game/GameProvider";
import { ClubCrest, Loading, NotFound, RowLink, Screen, Section } from "../shared";
import { competitionPath, historyPath, seasonPath } from "./paths";
import { MovedTable } from "./Round";
import { Chips, groupName } from "./stages";

/** One line for each season that ended. */
export function History() {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const tp = usePyramidText();
  const seasons = useAnswer((game) => game.history());
  return (
    <Screen title={ts("history.title")} back={{ to: "/mais", label: t("nav.more") }}>
      {!seasons && <Loading />}
      {seasons && (
        <p className="text-muted">{ts(seasons.length > 0 ? "history.body" : "history.empty")}</p>
      )}
      {seasons && seasons.length > 0 && (
        <div className="max-w-3xl">
          <List>
            {seasons.map((season) => {
              const { own, run, topScorer, champion } = season;
              const detail = [
                run &&
                  (run.status === "promoted" || run.status === "relegated") &&
                  tp(`run.${run.status}`, { to: run.to ?? "" }),
                own &&
                  ts("history.own", {
                    position: own.position,
                    points: t("league.points", { count: own.points }),
                  }),
                topScorer &&
                  ts("history.scorer", {
                    name: topScorer.name,
                    goals: ts("end.goalsCount", { count: topScorer.goals }),
                  }),
              ];
              return (
                <li key={seasonPath(season)}>
                  <RowLink
                    to={seasonPath(season)}
                    icon={
                      champion ? (
                        <ClubCrest club={champion} className="h-9" />
                      ) : (
                        <Icon name="cup" className="size-6 shrink-0 text-muted" />
                      )
                    }
                    title={
                      champion
                        ? ts("history.row", {
                            season: season.season,
                            club: shortName(champion.name),
                          })
                        : `${season.season} · ${season.name}`
                    }
                    detail={detail.filter(Boolean).join(". ")}
                  />
                </li>
              );
            })}
          </List>
        </div>
      )}
    </Screen>
  );
}

/** What the season gave to the club of the manager. */
function OwnRun({ view: { run, season, shortName: name, divisions } }: { view: SeasonView }) {
  const tp = usePyramidText();
  const { club } = useCareer();
  if (!run || !club || run.status === "open" || divisions.length < 2) return null;
  const status = run.status === "over" ? "stayed" : run.status;
  const values = { club: shortName(club.name), to: run.to ?? "", next: season + 1, name };
  return (
    <section className="rounded-xl bg-info px-3.5 py-3">
      <h2 className="font-bold">{tp(`end.${status}Title`, values)}</h2>
      <p>{tp(`end.${status}`, values)}</p>
    </section>
  );
}

/** Who goes to another division. */
function Moves({ moves }: Pick<SeasonView, "moves">) {
  const tp = usePyramidText();
  const { club: own } = useCareer();
  return (
    <Section title={tp("end.moves")}>
      <Panel className="divide-y divide-soft px-4">
        {moves.map(({ award, to, clubs }) => (
          <div key={`${award} ${to}`} className="py-3">
            <h3 className={`font-bold ${award === "promotion" ? "text-accent" : "text-danger"}`}>
              <span aria-hidden="true">{award === "promotion" ? "▲" : "▼"} </span>
              {tp(`end.${award}`, { to })}
            </h3>
            <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
              {clubs.map((club) => (
                <li
                  key={club.id}
                  className={`flex items-center gap-1.5 ${club.id === own?.id ? "rounded-md bg-info px-1.5 font-bold" : ""}`}
                >
                  <ClubCrest club={club} className="h-5.5" />
                  {shortName(club.name)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Panel>
    </Section>
  );
}

const sentence = new Intl.ListFormat("pt-BR");

function useNextText() {
  const tp = usePyramidText();
  const ts = useSeasonText();
  return ({ next, name, clubs }: SeasonView) => {
    if (!next || next.arrivals.length === 0) return ts("end.next", { clubs });
    const parts = sentence.format([
      tp("end.stay", { count: next.stay }),
      ...next.arrivals.map((arrival) => tp("end.arrive", arrival)),
    ]);
    const key =
      next.clubs === next.before ? "same" : next.clubs > next.before ? "grows" : "shrinks";
    const text = tp(`end.${key}`, { name, before: next.before, clubs: next.clubs, parts });
    return `${text} ${tp("end.kept")}`;
  };
}

/** How a season ended, for the league and for the manager. */
export function SeasonEnd() {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const tp = usePyramidText();
  const navigate = useNavigate();
  const nextText = useNextText();
  const { id = "", season = "" } = useParams();
  const found = useAnswer((game) => game.season(id, Number(season)), `${id} ${season}`);
  if (found === undefined) return <Loading />;
  if (!found) return <NotFound />;
  const { name, champion, championPoints, own, topScorer, ownScorer, table, group } = found;
  const numbers = own && [
    [ts("end.ownPosition"), t("league.position", { position: own.position })],
    [ts("end.ownPoints"), own.points],
    [ts("end.record"), `${own.wins}-${own.draws}-${own.losses}`],
    [ts("end.goals"), `${own.goalsFor}:${own.goalsAgainst}`],
  ];
  const scorer = (scorer: Scorer, detail: string) => (
    <li className="flex items-center gap-3 py-2.5">
      <ClubCrest club={scorer.club} className="h-8" />
      <Link
        to={`/jogadores/${scorer.id}`}
        className="flex min-h-11 min-w-0 flex-1 flex-col justify-center"
      >
        <b className="wrap-anywhere">{scorer.name}</b>
        <span className="text-sm text-muted">{detail}</span>
      </Link>
      <b className="whitespace-nowrap">{ts("end.goalsCount", { count: scorer.goals })}</b>
    </li>
  );
  const colors = champion && {
    background: champion.primaryColor,
    color: textOn(champion.primaryColor),
  };
  return (
    <Screen
      title={ts("end.title")}
      back={{ to: historyPath, label: ts("history.title") }}
      heading={
        <section
          className={`flex flex-col items-center gap-1.5 rounded-xl px-4 py-6 text-center ${colors ? "" : "border border-soft bg-surface"}`}
          {...(colors && { style: colors })}
        >
          <Icon name="cup" className="size-10" />
          {champion ? (
            <>
              <p className="text-sm">
                {name} {found.season}
              </p>
              <ClubCrest club={champion} className="h-15" />
              <h1 className="text-2xl font-bold wrap-anywhere">
                {ts("end.champion", { club: shortName(champion.name) })}
              </h1>
              <p>
                {championPoints === null
                  ? tp("end.final")
                  : ts("end.points", {
                      points: t("league.points", { count: championPoints }),
                      matches: t("league.matches", { count: table[0]?.played ?? 0 }),
                    })}
              </p>
            </>
          ) : (
            <h1 className="text-2xl font-bold wrap-anywhere">
              {tp("end.over", { name, season: found.season })}
            </h1>
          )}
        </section>
      }
    >
      {found.divisions.length > 1 && (
        <Chips
          label={tp("end.divisions")}
          className="max-sm:grid max-sm:grid-cols-3"
          options={found.divisions.map(({ id, name }) => ({ value: id, text: name }))}
          value={id}
          onChange={(competitionId) =>
            navigate(seasonPath({ competitionId, season: found.season }), { replace: true })
          }
        />
      )}
      <OwnRun view={found} />
      <div className="grid gap-5 md:grid-cols-2 md:gap-8">
        <div className="flex min-w-0 flex-col gap-5">
          {found.moves.length > 0 && <Moves moves={found.moves} />}
          {numbers && (
            <Section title={ts("end.own")}>
              <dl className="grid grid-cols-2 gap-2 min-[24rem]:grid-cols-4">
                {numbers.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex flex-col-reverse rounded-xl border border-soft bg-surface px-2 py-2.5 text-center"
                  >
                    <dt className="text-sm text-muted">{label}</dt>
                    <dd className="font-bold md:text-lg whitespace-nowrap tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}
          <Section title={ts("end.highlights")}>
            {topScorer ? (
              <List>
                {scorer(topScorer, ts("end.topScorer", { club: shortName(topScorer.club.name) }))}
                {ownScorer &&
                  ownScorer.id !== topScorer.id &&
                  scorer(ownScorer, ts("end.ownScorer"))}
              </List>
            ) : (
              <p className="text-muted">{ts("end.noScorers")}</p>
            )}
          </Section>
        </div>
        <Section
          title={group ? tp("end.tableOf", { group: groupName(tp, group) }) : ts("end.table")}
        >
          <MovedTable rows={table} />
          <Link
            to={`${competitionPath(found.competitionId)}?temporada=${found.season}`}
            className={buttonClass("line")}
          >
            {ts("report.seeAll")}
          </Link>
        </Section>
      </div>
      <Section title={tp("end.next")}>
        <p>{nextText(found)}</p>
      </Section>
    </Screen>
  );
}
