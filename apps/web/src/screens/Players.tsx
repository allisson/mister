import type { PlayerView } from "@mister/simulation";
import { buttonClass, Facts, Icon, useMarketText, useSeasonText, useTranslation } from "@mister/ui";
import { Link, useParams } from "react-router";
import { calendarDate, money, shortName } from "../format";
import { useAnswer, useCareer } from "../game/GameProvider";
import { MarketActions, MarketFacts } from "./market/Profile";
import { contractsPath, marketPath } from "./market/paths";
import { SquadTable } from "./SquadTable";
import { Loading, NotFound, PlayerFace, Screen, Section, useToday } from "./shared";

export function Squad() {
  const { t } = useTranslation();
  const tm = useMarketText();
  const { club } = useCareer();
  const view = useAnswer((game) => game.club(club?.id ?? ""), club?.id);
  return (
    <Screen
      title={t("squad.title")}
      heading={
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{t("squad.title")}</h1>
          <Link to={contractsPath} className={buttonClass("line", "sm")}>
            <Icon name="document" className="size-4.5" />
            {tm("contracts.title")}
          </Link>
        </div>
      }
    >
      {view ? <SquadTable squad={view.squad} /> : <Loading />}
    </Screen>
  );
}

export function Player() {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const tm = useMarketText();
  const { id = "" } = useParams();
  const { club: ownClub } = useCareer();
  const { age } = useToday();
  const player = useAnswer((game) => game.player(id), id);
  const market = useAnswer((game) => game.marketPlayer(id), id);
  if (player === undefined) return <Loading />;
  if (player === null) return <NotFound />;

  const { club, contract, positions, attributes, seasons, discipline } = player;
  const isOwn = club?.id === ownClub?.id;
  return (
    <Screen
      title={player.name}
      back={
        isOwn
          ? { to: "/elenco", label: t("squad.title") }
          : !club
            ? { to: marketPath, label: tm("title") }
            : { to: `/clubes/${club.id}`, label: club.name }
      }
      heading={
        <div className="flex items-center gap-4">
          <PlayerFace player={player} club={club} className="size-18 text-2xl" />
          <div className="min-w-0">
            <h1 className="text-2xl leading-tight font-bold wrap-anywhere">{player.name}</h1>
            <p className="text-sm text-muted">
              {[
                positions[0] && t(`position.${positions[0].position}`),
                club?.name ?? t("player.free"),
              ].join(" · ")}
            </p>
          </div>
        </div>
      }
    >
      {discipline && (discipline.ban > 0 || discipline.cautions === discipline.limit - 1) && (
        <div role="status" className="flex gap-2.5 rounded-xl bg-warning px-3.5 py-3">
          <Icon name="warning" className="mt-0.5 size-5" />
          <div>
            <p className="font-bold">
              {discipline.ban > 0
                ? ts("player.ban", { count: discipline.ban })
                : ts("player.warning")}
            </p>
            <p>{ts("player.count", { name: discipline.name, season: discipline.season })}</p>
          </div>
        </div>
      )}
      {market && <MarketActions market={market} />}
      <div className="grid items-start gap-4.5 md:grid-cols-2 xl:grid-cols-[17.5rem_repeat(3,minmax(0,1fr))]">
        <div className="flex flex-col gap-4.5">
          {market && <MarketFacts market={market} />}
          <Facts
            items={[
              [
                t("player.age"),
                t("player.ageValue", { age: age(player), date: calendarDate(player.birthDate) }),
              ],
              [t("player.nationality"), player.nationalities.join(", ")],
              [
                t("player.body"),
                t("unit.height", { height: player.heightCm, weight: player.weightKg }),
              ],
              [t("player.rightFoot"), player.rightFoot],
              [t("player.leftFoot"), player.leftFoot],
              [t("player.fitness"), `${player.fitness}%`],
              ...(discipline
                ? [
                    [
                      ts("player.cautions"),
                      ts("player.cautionsValue", {
                        count: discipline.cautions,
                        limit: discipline.limit,
                      }),
                    ] as const,
                  ]
                : []),
              [t("player.morale"), t(`morale.${player.morale}`)],
              ...(market
                ? []
                : [
                    [t("player.contract"), contract ? calendarDate(contract.end) : "—"] as const,
                    [t("player.wage"), contract ? money(contract.monthlyWage) : "—"] as const,
                  ]),
            ]}
          />
          <Section title={t("player.positions")}>
            <Facts
              items={positions.map(({ position, level }) => [
                t(`position.${position}`),
                t(`positionLevel.${level}`),
              ])}
            />
          </Section>
          {seasons.length > 0 && <Seasons seasons={seasons} />}
        </div>
        {attributes.map(({ group, values }) => (
          <Section key={group} title={t(`attributeGroup.${group}`)}>
            <dl className="rounded-xl border border-soft bg-surface px-4 py-2 xl:px-3">
              {values.map(([key, value]) => (
                <div key={key} className="flex min-h-8 items-center gap-2.5">
                  <dt className="min-w-0 flex-1">{t(`attribute.${key}`)}</dt>
                  <dd className="flex items-center gap-2.5 font-bold tabular-nums">
                    <span aria-hidden="true" className="h-1.5 w-21 rounded-full bg-soft xl:w-8">
                      <span
                        className="block h-full rounded-full bg-accent"
                        style={{ width: `${value * 5}%` }}
                      />
                    </span>
                    <span className="w-6 text-right">{value}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        ))}
      </div>
    </Screen>
  );
}

/** What the player did in each season, in the league. */
function Seasons({ seasons }: Pick<PlayerView, "seasons">) {
  const ts = useSeasonText();
  const columns = [
    ["played", "scorers.played", "scorers.playedShort"],
    ["goals", "scorers.goals", "scorers.goalsShort"],
    ["assists", "scorers.assists", "scorers.assistsShort"],
    ["yellows", "player.yellows", "player.yellowsShort"],
    ["reds", "player.reds", "player.redsShort"],
  ] as const;
  return (
    <Section title={ts("player.seasons")}>
      <div className="overflow-hidden rounded-xl border border-soft bg-surface">
        <table className="w-full table-fixed border-collapse tabular-nums">
          <thead className="text-sm text-muted">
            <tr className="h-10">
              <th scope="col" className="pl-4 text-left font-semibold">
                {ts("player.season")}
              </th>
              {columns.map(([key, name, short]) => (
                <th key={key} scope="col" className="w-9 pr-2.5 text-right font-semibold">
                  <abbr title={ts(name)} className="no-underline">
                    {ts(short)}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {seasons.map((season) => (
              <tr key={season.season} className="border-t border-soft">
                <th scope="row" className="py-2 pl-4 text-left leading-tight font-bold">
                  {season.season}
                  <span className="block text-sm font-normal text-muted wrap-anywhere">
                    {shortName(season.club.name)}
                  </span>
                </th>
                {columns.map(([key]) => (
                  <td key={key} className="pr-2.5 text-right">
                    {season[key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
