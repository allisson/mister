import {
  Banner,
  Button,
  buttonClass,
  Dialog,
  Icon,
  type IconName,
  useTranslation,
} from "@mister/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router";
import { longDate, savedTime, shortDate, shortName } from "./format";
import type { Game } from "./game/connection";
import { GameProvider, useGame } from "./game/GameProvider";
import { applyUpdate, usePwa } from "./pwa";
import { Calendar } from "./screens/Calendar";
import { Careers, useExport } from "./screens/Careers";
import { Club, Clubs } from "./screens/Clubs";
import { Competition, MatchLine, matchdayPath, useOutcome } from "./screens/Competition";
import { Exhibition } from "./screens/Exhibition";
import { Home, Start } from "./screens/Home";
import { Message, Messages, useMessageText } from "./screens/Messages";
import { More, Settings } from "./screens/More";
import { NewCareer } from "./screens/NewCareer";
import { Packs } from "./screens/Packs";
import { Player, Squad } from "./screens/Players";
import { Saves } from "./screens/Saves";
import { ClubCrest, Loading, NotFound, Screen } from "./screens/shared";

// `under` lists the addresses that belong to a destination without being inside its path. The first
// destination that matches wins.
const destinations = [
  { key: "home", path: "/", under: ["/carreiras/nova", "/mensagens", "/competicoes"] },
  { key: "squad", path: "/elenco", under: ["/jogadores"] },
  { key: "tactics", path: "/tatica", under: [] },
  { key: "calendar", path: "/calendario", under: [] },
  {
    key: "more",
    path: "/mais",
    under: ["/exibicao", "/clubes", "/salvamentos", "/carreiras", "/pacotes", "/configuracoes"],
  },
] as const satisfies { key: IconName; path: string; under: readonly string[] }[];

function Navigation() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const inside = destinations.find(({ under }) =>
    under.some((start) => pathname.startsWith(start)),
  );
  return (
    <nav
      aria-label={t("nav.label")}
      className="order-last bg-navy pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-white lg:order-none lg:w-56 lg:shrink-0 lg:p-3"
    >
      <ul className="flex lg:flex-col lg:gap-1">
        {destinations.map(({ key, path }) => (
          <li key={key} className="min-w-0 flex-1 lg:flex-none">
            <NavLink
              to={path}
              end
              data-inside={key === inside?.key || undefined}
              className="flex min-h-14 flex-col items-center justify-center gap-1 border-t-4 border-transparent px-0.5 text-center text-[0.6875rem] wrap-anywhere aria-[current=page]:border-[#4cc383] aria-[current=page]:font-bold data-inside:border-[#4cc383] data-inside:font-bold lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:border-t-0 lg:border-l-4 lg:px-3 lg:text-base"
            >
              <Icon name={key} />
              {t(`nav.${key}`)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Header() {
  const { t } = useTranslation();
  const { career, progress, startAdvance, stopAdvance } = useGame();
  const clock = progress?.clock ?? career?.clock ?? 0;
  return (
    <header className="flex min-h-15 items-center gap-2.5 bg-navy pt-[env(safe-area-inset-top)] pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] text-white">
      <p
        className={`text-lg font-bold lg:block lg:w-50 lg:shrink-0 ${career?.club ? "hidden" : ""}`}
      >
        {t("app.name")}
      </p>
      {career?.club && (
        <>
          <ClubCrest club={career.club} className="h-7.5" />
          <div className="min-w-0 flex-1 lg:flex lg:items-center lg:gap-3">
            <p className="truncate leading-tight font-bold lg:flex-1">{career.club.name}</p>
            <p className="text-sm whitespace-nowrap tabular-nums">
              <span className="lg:hidden">{shortDate(clock, career.timeZone)}</span>
              <span className="hidden first-letter:uppercase lg:inline-block">
                {longDate(clock, career.timeZone)}
              </span>
            </p>
          </div>
          {!career.readOnly && (
            <button
              type="button"
              onClick={() => (progress ? stopAdvance() : startAdvance())}
              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 font-bold focus-visible:outline-white ${progress ? "border-white" : "border-[#4cc383] bg-[#4cc383] text-[#06210f]"}`}
            >
              {t(progress ? "advance.stop" : "advance.go")}
              {!progress && <Icon name="next" className="size-4" />}
            </button>
          )}
        </>
      )}
    </header>
  );
}

/** How far the game is from the next stop, while it advances. */
function AdvanceBar() {
  const { t } = useTranslation();
  const { career, progress } = useGame();
  if (!career || !progress) return null;
  const { clock, from, to, onHoliday } = progress;
  const date = shortDate(to, career.timeZone);
  const percent = Math.min(100, Math.round((100 * (clock - from)) / (to - from || 1)));
  return (
    <div className="bg-info px-4 pt-2.5 pb-3 text-sm md:px-8">
      <p className="flex justify-between gap-3">
        <strong>{t(onHoliday ? "advance.holiday" : "advance.running")}</strong>
        <span>{t(onHoliday ? "advance.backOn" : "advance.nextStop", { date })}</span>
      </p>
      <div
        role="progressbar"
        aria-label={t("advance.progress")}
        aria-valuenow={percent}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-soft"
      >
        <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/** Why the game stopped, and the way to read about it. */
function StopNotice() {
  const { t } = useTranslation();
  const { career, stopped } = useGame();
  const textOf = useMessageText();
  const outcomeOf = useOutcome();
  if (!stopped) return null;
  const { onHoliday, messages, league } = stopped;
  const [message] = messages;
  const open = (to: string, label: string) => (
    <Link to={to} className={buttonClass("main", "sm")}>
      {label}
    </Link>
  );
  if (onHoliday) {
    return (
      <Banner
        look="info"
        title={t("holiday.over")}
        actions={messages.length > 0 && open("/mensagens", t("message.openAll"))}
      >
        {t("holiday.messages", { count: messages.length })}
      </Banner>
    );
  }
  if (league?.last && league.standing) {
    const { name, last, standing } = league;
    const champion = message?.result?.champion;
    const values = {
      outcome: outcomeOf(last),
      position: standing.position,
      points: t("league.points", { count: standing.points }),
    };
    return (
      <Banner
        look="info"
        title={`${name} · ${t("league.matchday", { matchday: last.matchday })}`}
        actions={
          message
            ? open(`/mensagens/${message.id}`, t("message.open"))
            : open(matchdayPath(last), t("league.seeMatchday"))
        }
      >
        <span className="mb-1 block max-w-xl">
          <MatchLine match={last} />
        </span>
        {champion && champion.id === career?.club?.id
          ? t("league.stopWon", { ...values, name })
          : champion
            ? t("league.stopEnded", { ...values, name, champion: shortName(champion.name) })
            : t("league.stop", values)}
      </Banner>
    );
  }
  if (!message) return null;
  const { subject, summary } = textOf(message, message.count);
  return (
    <Banner
      look="info"
      title={subject}
      actions={open(`/mensagens/${message.id}`, t("message.open"))}
    >
      {summary}
    </Banner>
  );
}

/** Messages that can appear over any screen, the most urgent first. */
function Notices() {
  const { t, i18n } = useTranslation();
  const { game, career, failure, message, openCareer, dismiss, stopAdvance } = useGame();
  const { updateReady } = usePwa();
  const [isUpdateLater, setUpdateLater] = useState(false);
  const [isUpdating, setUpdating] = useState(false);
  const exportCareer = useExport();
  const navigate = useNavigate();

  const close = (
    <Button look="line" size="sm" onClick={dismiss}>
      {t("action.close")}
    </Button>
  );
  const failureText = i18n.exists(`error.${failure}`) ? failure : "unexpected";
  return (
    <>
      {failure === "storageFull" && (
        <Banner
          look="danger"
          title={t("storageFull.title")}
          actions={
            <>
              {career && (
                <Button size="sm" onClick={() => exportCareer(career, career.id)}>
                  {t("storageFull.export")}
                </Button>
              )}
              <Button
                look="line"
                size="sm"
                onClick={() => {
                  dismiss();
                  navigate(career ? "/salvamentos" : "/carreiras");
                }}
              >
                {t("storageFull.free")}
              </Button>
              {close}
            </>
          }
        >
          {t("storageFull.body")}
        </Banner>
      )}
      {failure && failure !== "storageFull" && (
        <Banner look="danger" title={t("error.title")} actions={close}>
          {t(`error.${failureText as "unexpected"}`)}
        </Banner>
      )}
      {message && <Banner look="info" title={message} actions={close} />}
      {career && <StopNotice />}
      {career?.readOnly && (
        <Banner
          look="warning"
          title={t("readOnly.title")}
          actions={
            <Button look="line" size="sm" onClick={() => openCareer(career.id)}>
              {t("action.retry")}
            </Button>
          }
        >
          {t("readOnly.body")}
        </Banner>
      )}
      {isUpdating && (
        <Banner look="info" title={t("update.running")}>
          {t("update.runningBody")}
        </Banner>
      )}
      {updateReady && !isUpdateLater && !isUpdating && (
        <Banner
          look="info"
          title={t("update.title")}
          actions={
            <>
              <Button
                size="sm"
                onClick={() => {
                  setUpdating(true);
                  applyUpdate(() => {
                    stopAdvance();
                    // Calls are answered in order, so everything before this is already stored.
                    return game.close();
                  });
                }}
              >
                {t("update.now")}
              </Button>
              <Button look="line" size="sm" onClick={() => setUpdateLater(true)}>
                {t("update.later")}
              </Button>
            </>
          }
        >
          {t("update.body")}
        </Banner>
      )}
    </>
  );
}

function RollbackDialog() {
  const { t } = useTranslation();
  const { career } = useGame();
  const [seen, setSeen] = useState<object>();
  const rollback = career?.rollback;
  if (!rollback || rollback === seen) return null;
  const close = () => setSeen(rollback);
  return (
    <Dialog title={t("rollback.title")} onClose={close}>
      <p>
        {t("rollback.body", {
          savedAt: savedTime(t, rollback.savedAt),
          count: rollback.lostRevision - rollback.revision,
        })}
      </p>
      <p className="text-muted">{t("rollback.kept")}</p>
      <Button onClick={close}>{t("rollback.continue")}</Button>
    </Dialog>
  );
}

/** A screen that only makes sense with an open career. */
function NeedsCareer({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  const { career } = useGame();
  if (career) return children;
  return (
    <Screen title={title}>
      <p className="text-muted">{t("screen.needsCareer")}</p>
    </Screen>
  );
}

function Screens() {
  const { t } = useTranslation();
  const { career } = useGame();
  const { pathname } = useLocation();
  if (career === undefined) return <Loading />;

  const withCareer = (title: string, screen: ReactNode) => (
    <NeedsCareer title={title}>{screen}</NeedsCareer>
  );
  const notYet = (title: string) =>
    withCareer(
      title,
      <Screen title={title}>
        <p className="text-muted">{t("screen.notYet")}</p>
      </Screen>,
    );
  return (
    // Each club and player starts clean, instead of showing the previous one while it loads.
    <Routes key={pathname}>
      <Route path="/" element={career ? <Home /> : <Start />} />
      <Route path="/elenco" element={withCareer(t("squad.title"), <Squad />)} />
      <Route path="/jogadores/:id" element={withCareer(t("home.players"), <Player />)} />
      <Route path="/tatica" element={notYet(t("nav.tactics"))} />
      <Route path="/calendario" element={withCareer(t("nav.calendar"), <Calendar />)} />
      <Route path="/mensagens" element={withCareer(t("message.title"), <Messages />)} />
      <Route path="/mensagens/:id" element={withCareer(t("message.title"), <Message />)} />
      <Route path="/competicoes/:id" element={withCareer(t("league.title"), <Competition />)} />
      <Route path="/exibicao" element={withCareer(t("exhibition.title"), <Exhibition />)} />
      <Route path="/clubes" element={withCareer(t("club.title"), <Clubs />)} />
      <Route path="/clubes/:id" element={withCareer(t("club.title"), <Club />)} />
      <Route path="/mais" element={<More />} />
      <Route path="/carreiras" element={<Careers />} />
      <Route path="/carreiras/nova" element={<NewCareer />} />
      <Route path="/salvamentos" element={withCareer(t("saves.title"), <Saves />)} />
      <Route path="/pacotes" element={<Packs />} />
      <Route path="/configuracoes" element={<Settings />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function Shell() {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const main = useRef<HTMLElement>(null);
  const step = pathname + (pathname === "/carreiras/nova" ? search : "");
  // biome-ignore lint/correctness/useExhaustiveDependencies: every new screen starts at its top
  useEffect(() => {
    // Some browsers return a promise, which React would take for a cleanup function.
    main.current?.scrollTo(0, 0);
  }, [step]);
  // Dropping a file outside the drop area must not make the browser leave the game.
  useEffect(() => {
    const ignore = (event: Event) => event.preventDefault();
    for (const type of ["dragover", "drop"]) addEventListener(type, ignore);
    return () => {
      for (const type of ["dragover", "drop"]) removeEventListener(type, ignore);
    };
  }, []);

  return (
    <div className="flex h-dvh flex-col">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-surface focus:p-3"
      >
        {t("app.skipToContent")}
      </a>
      <Header />
      <AdvanceBar />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <Navigation />
        <main
          ref={main}
          id="content"
          tabIndex={-1}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto"
        >
          <Notices />
          <div className="p-4 md:p-8">
            <Screens />
          </div>
        </main>
      </div>
      <RollbackDialog />
    </div>
  );
}

export function App({ game }: { game: Game }) {
  return (
    <GameProvider game={game}>
      <Shell />
    </GameProvider>
  );
}
