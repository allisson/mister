import {
  buttonClass,
  Facts,
  Icon,
  List,
  useMarketText,
  usePyramidText,
  useSeasonText,
  useTranslation,
} from "@mister/ui";
import { Link } from "react-router";
import { money, shortName } from "../format";
import { useAnswer, useCareer } from "../game/GameProvider";
import { usePwa } from "../pwa";
import { ImportCareer } from "./Careers";
import { League } from "./Competition";
import { NewMessages } from "./Messages";
import { MarketNews } from "./market/Deals";
import { contractsPath } from "./market/paths";
import { competitionsPath, matchDayPath } from "./season/paths";
import { ClubBand, PlayerFace, RowLink, Screen, Section, useToday } from "./shared";

/** Without a career: how to get one. */
export function Start() {
  const { t } = useTranslation();
  const { offlineReady } = usePwa();
  const careers = useAnswer((game) => game.careers());
  return (
    <Screen
      title={t("nav.home")}
      heading={
        <>
          <Pitch />
          <h1 className="text-3xl leading-tight font-extrabold">{t("start.title")}</h1>
        </>
      }
    >
      <p className="-mt-2 text-muted">{t("start.body")}</p>
      <div className="flex max-w-md flex-col gap-2.5">
        <Link to="/carreiras/nova" className={buttonClass()}>
          {t("careers.new")}
        </Link>
        <ImportCareer />
        {careers && careers.length > 0 && (
          <Link to="/carreiras" className={buttonClass("text")}>
            {t("start.saved")}
          </Link>
        )}
      </div>
      <p role="status" className="flex items-center gap-2 text-sm text-muted">
        {offlineReady && <Icon name="check" className="size-4.5 text-accent" />}
        {t(offlineReady ? "offline.ready" : "offline.preparing")}
      </p>
    </Screen>
  );
}

function Pitch() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 390 300"
      preserveAspectRatio="xMidYMax slice"
      className="-mx-4 -mt-4 h-[min(18.75rem,40dvh)] w-[calc(100%+2rem)] max-w-none bg-[#14713d] md:-mx-8 md:-mt-8 md:w-[calc(100%+4rem)]"
    >
      <path d="M0 0h65v300H0zM130 0h65v300h-65zM260 0h65v300h-65z" fill="#1a7f47" />
      <g fill="none" stroke="#ffffff" strokeWidth="3" opacity=".85">
        <path d="M-900 262h2200M78 0v86h234V0M140 0v34h110V0M158 86a44 44 0 0 0 74 0" />
        <circle cx="195" cy="262" r="92" />
      </g>
      <circle cx="195" cy="262" r="5" fill="#ffffff" />
    </svg>
  );
}

/** With a career: the club, and what the manager should look at. */
export function Home() {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const tp = usePyramidText();
  const tm = useMarketText();
  const { manager, club, match } = useCareer();
  const { today, age } = useToday();
  const view = useAnswer((game) => game.club(club?.id ?? ""), club?.id);
  const league = useAnswer((game) => game.league());
  if (!club) return <Screen title={t("nav.home")} />;

  const squad = view?.squad ?? [];
  const year = today.slice(0, 4);
  const ending = squad.filter(({ contract }) => contract && contract.end.slice(0, 4) <= year);
  const ages = squad.reduce((total, player) => total + age(player), 0);
  const wages = squad.reduce(
    (total, { contract }) => total + (contract?.monthlyWage.amount ?? 0),
    0,
  );
  const currency = squad.find(({ contract }) => contract)?.contract?.monthlyWage.currency ?? "BRL";
  return (
    <Screen
      title={t("nav.home")}
      heading={
        <ClubBand club={club}>
          <p>{t("home.manager", { name: manager })}</p>
          {view && <p className="hidden md:block">{[club.city, view.stadium.name].join(" · ")}</p>}
        </ClubBand>
      }
    >
      {match && league?.next && (
        <Link
          to={matchDayPath}
          className="flex items-center gap-3 rounded-xl bg-info px-4 py-3.5 text-ink"
        >
          <span className="min-w-0 flex-1">
            <b className="block text-lg">{ts(match === "open" ? "day.open" : "day.title")}</b>
            {ts("day.waits", {
              home: shortName(league.next.home.name),
              away: shortName(league.next.away.name),
            })}
          </span>
          <span className={buttonClass()}>
            {ts(match === "open" ? "day.backShort" : "day.play")}
          </span>
        </Link>
      )}
      {view && league !== undefined && (
        <div className="grid gap-5 md:grid-cols-2 md:gap-8">
          <div className="flex min-w-0 flex-col gap-5">
            <MarketNews />
            {league && <League league={league} />}
            {league && league.divisions > 1 && (
              <Section title={tp("competitions.others")}>
                <List>
                  <li>
                    <RowLink
                      to={competitionsPath}
                      icon={<Icon name="cup" className="size-6 shrink-0 text-muted" />}
                      title={tp("competitions.title")}
                      detail={tp("competitions.othersDetail")}
                    />
                  </li>
                </List>
              </Section>
            )}
            <NewMessages />
            <Section
              title={t("nav.squad")}
              action={
                <Link to="/elenco" className={`-my-2 ${buttonClass("text", "sm")}`}>
                  {t("home.seeSquad")}
                </Link>
              }
            >
              <Facts
                items={[
                  [t("home.players"), squad.length],
                  [
                    t("home.averageAge"),
                    t("home.averageAgeValue", {
                      age: (ages / (squad.length || 1)).toLocaleString("pt-BR", {
                        maximumFractionDigits: 1,
                      }),
                    }),
                  ],
                  [t("home.wages"), money({ amount: wages, currency })],
                  [t("home.endingCount", { year }), ending.length],
                ]}
              />
            </Section>
          </div>
          {ending.length > 0 && (
            <Section
              title={t("home.ending", { year })}
              action={
                <Link to={contractsPath} className={`-my-2 ${buttonClass("text", "sm")}`}>
                  {tm("contracts.see")}
                </Link>
              }
            >
              <List>
                {ending.map((player) => (
                  <li key={player.id}>
                    <RowLink
                      to={`/jogadores/${player.id}`}
                      icon={<PlayerFace player={player} club={club} />}
                      title={player.name}
                      detail={[
                        player.positions[0] && t(`positionShort.${player.positions[0].position}`),
                        t("unit.years", { count: age(player) }),
                      ].join(" · ")}
                    />
                  </li>
                ))}
              </List>
            </Section>
          )}
        </div>
      )}
    </Screen>
  );
}
