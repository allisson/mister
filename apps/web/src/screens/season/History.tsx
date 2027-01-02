import type { Scorer } from "@mister/simulation";
import { buttonClass, Icon, List, textOn, useSeasonText, useTranslation } from "@mister/ui";
import { Link, useParams } from "react-router";
import { shortName } from "../../format";
import { useAnswer } from "../../game/GameProvider";
import { competitionPath } from "../Competition";
import { ClubCrest, Loading, NotFound, RowLink, Screen, Section } from "../shared";
import { historyPath, seasonPath } from "./paths";
import { MovedTable } from "./Round";

/** One line for each season that ended. */
export function History() {
  const { t } = useTranslation();
  const ts = useSeasonText();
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
              const { own, topScorer, champion } = season;
              const detail = [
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
                    icon={<ClubCrest club={champion} className="h-9" />}
                    title={ts("history.row", {
                      season: season.season,
                      club: shortName(champion.name),
                    })}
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

/** How a season ended, for the league and for the manager. */
export function SeasonEnd() {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const { id, season = "" } = useParams();
  const seasons = useAnswer((game) => game.history());
  if (!seasons) return <Loading />;
  const found = seasons.find(
    (summary) => summary.competitionId === id && summary.season === Number(season),
  );
  if (!found) return <NotFound />;
  const { name, champion, championPoints, own, topScorer, ownScorer, table, clubs } = found;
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
  const color = textOn(champion.primaryColor);
  return (
    <Screen
      title={ts("end.title")}
      back={{ to: historyPath, label: ts("history.title") }}
      heading={
        <section
          className="flex flex-col items-center gap-1.5 rounded-xl px-4 py-6 text-center"
          style={{ background: champion.primaryColor, color }}
        >
          <Icon name="cup" className="size-10" />
          <p className="text-sm">
            {name} {found.season}
          </p>
          <ClubCrest club={champion} className="h-15" />
          <h1 className="text-2xl font-bold wrap-anywhere">
            {ts("end.champion", { club: shortName(champion.name) })}
          </h1>
          <p>
            {ts("end.points", {
              points: t("league.points", { count: championPoints }),
              matches: t("league.matches", { count: table[0]?.played ?? 0 }),
            })}
          </p>
        </section>
      }
    >
      <div className="grid gap-5 md:grid-cols-2 md:gap-8">
        <div className="flex min-w-0 flex-col gap-5">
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
        <Section title={ts("end.table")}>
          <MovedTable rows={table} />
          <Link
            to={`${competitionPath(found.competitionId)}?temporada=${found.season}`}
            className={buttonClass("line")}
          >
            {ts("report.seeAll")}
          </Link>
        </Section>
      </div>
      <p className="text-muted">{ts("end.next", { clubs })}</p>
    </Screen>
  );
}
