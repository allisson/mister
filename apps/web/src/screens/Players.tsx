import { Facts, useTranslation } from "@mister/ui";
import { useParams } from "react-router";
import { calendarDate, money } from "../format";
import { useAnswer, useCareer } from "../game/GameProvider";
import { SquadTable } from "./SquadTable";
import { Loading, NotFound, PlayerFace, Screen, Section, useToday } from "./shared";

export function Squad() {
  const { t } = useTranslation();
  const { club } = useCareer();
  const view = useAnswer((game) => game.club(club?.id ?? ""), club?.id);
  return (
    <Screen title={t("squad.title")}>
      {view ? <SquadTable squad={view.squad} /> : <Loading />}
    </Screen>
  );
}

export function Player() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const { club: ownClub } = useCareer();
  const { age } = useToday();
  const player = useAnswer((game) => game.player(id), id);
  if (player === undefined) return <Loading />;
  if (player === null) return <NotFound />;

  const { club, contract, positions, attributes } = player;
  const isOwn = club?.id === ownClub?.id;
  return (
    <Screen
      title={player.name}
      back={
        isOwn || !club
          ? { to: "/elenco", label: t("squad.title") }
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
      <div className="grid items-start gap-4.5 md:grid-cols-2 xl:grid-cols-[17.5rem_repeat(3,minmax(0,1fr))]">
        <div className="flex flex-col gap-4.5">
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
              [t("player.morale"), t(`morale.${player.morale}`)],
              [t("player.contract"), contract ? calendarDate(contract.end) : "—"],
              [t("player.wage"), contract ? money(contract.monthlyWage) : "—"],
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
