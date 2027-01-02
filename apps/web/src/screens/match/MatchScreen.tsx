import type { LiveChange, Moment, Tactic } from "@mister/core";
import type { Period, Side } from "@mister/match-engine";
import { type Playback, type Speed, speeds, type ViewingMode } from "@mister/match-viewer";
import type { CameraName } from "@mister/match-viewer/scene";
import type { LiveTeam, MatchTeams } from "@mister/simulation";
import {
  Button,
  clubCode,
  Dialog,
  Icon,
  IconButton,
  SelectField,
  textOn,
  useTacticsText,
  useTranslation,
} from "@mister/ui";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { shortName } from "../../format";
import { ClubCrest } from "../shared";
import type { Players } from "../tactics/moves";
import { ChangesDialog } from "./ChangesDialog";
import { clockText, goalsOf, kicksOf, minuteText, playersOf } from "./commentary";
import { Options, type ViewerSettings } from "./Options";
import { Commentary, PanelBody, PanelTabs, type Tab } from "./Panel";
import { type DrawFrame, Pitch } from "./Pitch";

const desktop = "(width >= 64rem)";
const lying = "(orientation: landscape)";

/** What the manager can do during a match. */
export interface Manage {
  players: Players;
  tactics: readonly Tactic[];
  look: (moment: Moment) => Promise<LiveTeam | undefined>;
  /** Plays again from the moment on. Returns whether the change was possible. */
  apply: (moment: Moment, change: LiveChange) => Promise<boolean>;
}

/** The field over the panel, the field on the whole screen, or both side by side. */
type Layout = "upright" | "lying" | "desktop";
function useLayout(): Layout {
  return useSyncExternalStore(
    (onChange) => {
      const queries = [desktop, lying].map((query) => matchMedia(query));
      for (const query of queries) query.addEventListener("change", onChange);
      return () => {
        for (const query of queries) query.removeEventListener("change", onChange);
      };
    },
    () =>
      matchMedia(desktop).matches ? "desktop" : matchMedia(lying).matches ? "lying" : "upright",
  );
}

/** Everything on the screen that the clock changes. The picture is drawn without React. */
const momentOf = (playback: Playback) =>
  [
    playback.period,
    Math.floor(playback.time / 1000),
    playback.past.length,
    playback.isPlaying,
    playback.isBreak,
    playback.isOver,
    playback.isSkipping,
    !!playback.replay,
    playback.goal?.sequence,
    playback.injury?.sequence,
  ].join();

/**
 * A match being watched, over the whole window. Everything behind it waits. `onEnd` runs when it
 * reaches the end, by the clock or by the instant result.
 */
export function MatchScreen({
  playback,
  teams,
  settings,
  onSettings,
  manage,
  title,
  leaveText,
  round,
  onMinute,
  onEnd,
  onLeave,
}: {
  playback: Playback;
  teams: MatchTeams;
  settings: ViewerSettings;
  onSettings: (settings: ViewerSettings) => void;
  /** Undefined for a match that only goes over what already happened. */
  manage: Manage | undefined;
  title: string;
  /** What happens to the match when the manager leaves. */
  leaveText: string;
  /** The other matches of the same time, at the moment being watched. */
  round?: ((moment: Moment | "end", score: Record<Side, number>) => ReactNode) | undefined;
  /** At every new minute and in every interval. Stable, because the clock depends on it. */
  onMinute?: ((moment: Moment, score: Record<Side, number>) => void) | undefined;
  onEnd: () => void;
  onLeave: (moment: Moment, score: Record<Side, number>) => void;
}) {
  const { t } = useTranslation();
  const layout = useLayout();
  const [, update] = useReducer((count: number) => count + 1, 0);
  const [dialog, setDialog] = useState<"options" | "leave" | "changes">();
  const [team, setTeam] = useState<LiveTeam>();
  /** Substitutions that were asked for, until the next change. */
  const [asked, setAsked] = useState<LiveChange["substitutions"]>([]);
  const tt = useTacticsText();
  const [tab, setTab] = useState<Tab>("commentary");
  const [camera, setCamera] = useState<CameraName>("side");
  const [isLost, setLost] = useState(false);
  const [isPanelOpen, setPanelOpen] = useState(true);
  const [isDrawerOpen, setDrawerOpen] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  const drawFrame = useRef<DrawFrame>(undefined);
  const isWaiting = dialog !== undefined;

  useEffect(() => {
    playback.hasReplays = settings.hasReplays;
  }, [playback, settings.hasReplays]);

  useEffect(() => {
    let request = 0;
    let last: number | undefined;
    let moment = momentOf(playback);
    const loop = (now: number) => {
      request = requestAnimationFrame(loop);
      const seconds = last === undefined ? 0 : (now - last) / 1000;
      last = now;
      // While the 3D loads there is nothing to see, so the match waits for it.
      const isReady = playback.isText || drawFrame.current;
      // A slow frame makes the match slower, and never skips a part of it.
      if (isReady && !isWaiting) playback.step(Math.min(0.1, seconds));
      drawFrame.current?.(seconds);
      const next = momentOf(playback);
      if (next === moment) return;
      moment = next;
      if (playback.isOver) onEnd();
      else update();
    };
    request = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(request);
  }, [playback, isWaiting, onEnd]);

  useEffect(() => {
    const pause = () => {
      if (!document.hidden) return;
      playback.pause();
      update();
    };
    document.addEventListener("visibilitychange", pause);
    return () => document.removeEventListener("visibilitychange", pause);
  }, [playback]);

  // Nothing behind the match can take the focus or a tap.
  useEffect(() => {
    const root = document.getElementById("root");
    root?.toggleAttribute("inert", true);
    screen.current?.focus();
    return () => {
      root?.toggleAttribute("inert", false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      document.getElementById("content")?.focus();
    };
  }, []);

  const lose = useCallback(() => {
    playback.losePicture();
    setLost(true);
  }, [playback]);

  /** For everything that changes the playback outside the loop. */
  const act = (change: () => void) => {
    change();
    if (playback.isOver) onEnd();
    else update();
  };
  const changeMode = (mode: ViewingMode) =>
    act(() => {
      playback.mode = mode;
    });

  const momentNow = (): Moment => ({
    period: playback.period,
    time: playback.time,
    isBreak: playback.isBreak,
  });
  const openChanges = () => {
    if (!manage) return;
    act(() => playback.endReplay());
    setTeam(undefined);
    setDialog("changes");
    manage.look(momentNow()).then((team) => (team ? setTeam(team) : setDialog(undefined)));
  };
  const resume = () => {
    setDialog(undefined);
    act(() => {
      // In the instant result there is nothing to watch until the next decision.
      if (playback.mode === "instant") playback.finish();
      else if (!playback.isBreak) playback.isPlaying = true;
    });
  };
  const minute = `${playback.period} ${Math.floor(playback.time / 60_000)} ${playback.isBreak}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for every minute
  useEffect(() => {
    if (!playback.isOver) onMinute?.(momentNow(), scoreOf(playback.past));
  }, [minute, onMinute]);

  const { injury } = playback;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new injury asks for a decision
  useEffect(() => {
    if (injury) openChanges();
  }, [injury]);

  const { period, time, isPlaying, isBreak, isText, mode, past: events } = playback;
  const made = new Set(
    events.flatMap((event) => (event.type === "substitution" ? event.onId : [])),
  );
  const waiting = isBreak ? 0 : asked.filter(({ onId }) => !made.has(onId)).length;
  const content = { teams, events, possession: possessionAt(playback) };
  const kicks = kicksOf(events);
  const clock = period === "shootout" ? `${kicks.home} – ${kicks.away}` : clockText(period, time);
  const isLying = layout === "lying";

  const leave = (
    <IconButton
      icon="close"
      look="plain"
      label={t("viewer.leave")}
      onClick={() => setDialog("leave")}
    />
  );
  const top = (
    <header
      className={`flex items-center gap-1.5 bg-navy pr-2.5 pl-1 text-white ${isLying ? "min-h-12 rounded-xl" : "min-h-15 pt-[env(safe-area-inset-top)] lg:min-h-18"}`}
    >
      {leave}
      <Score teams={teams} events={events} isShort={layout !== "desktop"} />
      <p className="w-16 shrink-0 text-right leading-tight tabular-nums">
        <b className="block">{clock}</b>
        <span className="text-[0.8125rem]">
          {t(
            isBreak && playback.nextPeriod !== "shootout"
              ? "viewer.break"
              : `viewer.period.${period}`,
          )}
        </span>
      </p>
    </header>
  );
  const lost = isLost && (
    <div
      role="alert"
      className={`flex gap-1.5 bg-warning px-4 ${isLying ? "items-center py-1.5 text-sm" : "flex-col items-start py-3"}`}
    >
      <b>{t("viewer.lostTitle")}</b>
      <p>{t("viewer.lostBody")}</p>
      <Button
        look="line"
        size="sm"
        onClick={() =>
          act(() => {
            setLost(false);
            playback.recoverPicture();
          })
        }
      >
        {t("viewer.restore")}
      </Button>
    </div>
  );
  const field = !isText && (
    <div className={`overflow-hidden ${isLying ? "absolute inset-0" : "relative min-h-0 flex-1"}`}>
      <Pitch
        playback={playback}
        teams={teams}
        camera={camera}
        hasNames={settings.hasNames}
        quality={settings.quality}
        drawFrame={drawFrame}
        onLost={lose}
      />
      <Overlay playback={playback} teams={teams} isLying={isLying} act={act} />
      {waiting > 0 && !playback.replay && (
        <p
          role="status"
          className={`absolute right-2.5 rounded-full bg-[#f6d21c] px-3 py-1.5 text-sm font-extrabold text-navy ${isLying ? "top-16" : "top-3.5"}`}
        >
          {tt("live.waiting", { count: waiting })}
        </p>
      )}
      <button
        type="button"
        onClick={() => setDialog("options")}
        className={`absolute top-2.5 left-[max(0.625rem,env(safe-area-inset-left))] flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-navy/85 px-3 text-sm font-bold text-white focus-visible:outline-white ${isLying ? "max-w-32 text-left leading-tight" : ""}`}
      >
        {t(`viewer.mode.${mode}`)}
        <Icon name="down" className="size-4" />
      </button>
    </div>
  );
  const controls = (
    <div
      className={`flex shrink-0 items-center gap-2 bg-surface px-3 py-2 lg:justify-center ${isLying ? "rounded-xl" : "border-b border-soft"}`}
    >
      <IconButton
        icon={isPlaying ? "pause" : "play"}
        look="main"
        label={t(isPlaying ? "viewer.pause" : "viewer.play")}
        onClick={() => act(() => playback.toggle())}
      />
      {!isText && (
        <IconButton
          icon="again"
          label={t("viewer.again")}
          onClick={() => act(() => playback.again())}
        />
      )}
      <SelectField
        label={t("viewer.speed")}
        value={playback.speed}
        onChange={({ target }) =>
          act(() => {
            playback.speed = Number(target.value) as Speed;
          })
        }
      >
        {speeds.map((speed) => (
          <option key={speed} value={speed}>
            {speed}×
          </option>
        ))}
      </SelectField>
      <span className="flex-1 lg:hidden" />
      {!isText && (
        <IconButton
          icon={camera === "side" ? "topCamera" : "sideCamera"}
          label={t(camera === "side" ? "viewer.topCamera" : "viewer.sideCamera")}
          onClick={() => setCamera(camera === "side" ? "top" : "side")}
        />
      )}
      {isLying && !isText && (
        <IconButton
          icon="list"
          label={t(isDrawerOpen ? "viewer.closePanel" : "viewer.openPanel")}
          aria-expanded={isDrawerOpen}
          onClick={() => setDrawerOpen(!isDrawerOpen)}
        />
      )}
      {manage && <IconButton icon="swap" label={tt("live.change")} onClick={openChanges} />}
      {/* On the narrowest screens the button over the field opens the same options. */}
      <span className={isText || !manage ? "" : "max-[23rem]:hidden"}>
        <IconButton
          icon="options"
          label={t("viewer.options")}
          onClick={() => setDialog("options")}
        />
      </span>
    </div>
  );

  const canFold = layout === "upright" && !isText;
  const isOpen = isPanelOpen || !canFold;
  const panelSize = isText
    ? "min-h-0 flex-1"
    : isLying
      ? "absolute inset-y-0 right-0 z-10 w-82 border-l border-soft pr-[env(safe-area-inset-right)]"
      : layout === "desktop"
        ? "w-95 shrink-0 border-l border-soft"
        : isOpen
          ? "h-[44%] shrink-0"
          : "shrink-0";
  const panel = (!isLying || isText || isDrawerOpen) && (
    <section
      aria-label={t("viewer.panel")}
      className={`flex flex-col bg-surface pb-[env(safe-area-inset-bottom)] ${panelSize}`}
    >
      <div className="flex shrink-0 items-center border-b border-soft">
        <PanelTabs
          tab={tab}
          hasRound={!!round}
          onTab={(tab) => {
            setTab(tab);
            setPanelOpen(true);
          }}
        />
        {canFold && (
          <IconButton
            icon={isOpen ? "down" : "up"}
            look="plain"
            label={t(isOpen ? "viewer.closePanel" : "viewer.openPanel")}
            aria-expanded={isOpen}
            onClick={() => setPanelOpen(!isOpen)}
          />
        )}
        {isLying && !isText && (
          <IconButton
            icon="close"
            look="plain"
            label={t("viewer.closePanel")}
            onClick={() => setDrawerOpen(false)}
          />
        )}
      </div>
      {isOpen && (
        <PanelBody
          tab={tab}
          content={content}
          round={tab === "round" && round?.(momentNow(), scoreOf(events))}
          className="min-h-0 flex-1 overflow-y-auto"
        />
      )}
    </section>
  );

  const element = screen.current;
  return createPortal(
    <div
      ref={screen}
      tabIndex={-1}
      className="fixed inset-0 z-20 flex h-dvh flex-col overflow-hidden bg-canvas outline-none"
    >
      <h1 className="sr-only">{title}</h1>
      {isLying && !isText ? (
        <>
          {field}
          <div className="absolute top-2 left-1/2 w-95 max-w-[calc(100%-17rem)] -translate-x-1/2">
            {top}
          </div>
          <div className="absolute bottom-2 left-1/2 w-107 max-w-[calc(100%-1rem)] -translate-x-1/2">
            {controls}
          </div>
          {panel}
        </>
      ) : layout === "desktop" && !isText ? (
        <>
          {top}
          <div className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              {field}
              {controls}
            </div>
            {panel}
          </div>
        </>
      ) : (
        <>
          {top}
          {lost}
          {field}
          {controls}
          {panel}
        </>
      )}
      {dialog === "options" && (
        <Options
          mode={mode}
          settings={settings}
          onMode={changeMode}
          onSettings={onSettings}
          onFullScreen={
            element && document.fullscreenEnabled
              ? () => {
                  setDialog(undefined);
                  const change = document.fullscreenElement
                    ? document.exitFullscreen()
                    : element.requestFullscreen();
                  change.catch(() => {});
                }
              : undefined
          }
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog === "changes" && manage && (
        <ChangesDialog
          team={team}
          clock={clock}
          injured={injury?.playerId}
          sentOff={events.flatMap((event) =>
            event.type === "card" && event.card !== "yellow" ? event.playerId : [],
          )}
          color={teams[teams.side].club.primaryColor}
          players={manage.players}
          tactics={manage.tactics}
          onApply={async (change) => {
            const isDone = await manage.apply(momentNow(), change);
            if (isDone) {
              setAsked(change.substitutions);
              resume();
            }
            return isDone;
          }}
          onClose={resume}
        />
      )}
      {dialog === "leave" && (
        <Dialog
          title={t("exhibition.leaveTitle")}
          onClose={() => setDialog(undefined)}
          footer={
            <>
              <Button look="line" onClick={() => setDialog(undefined)}>
                {t("exhibition.stay")}
              </Button>
              <Button
                look={onMinute ? "main" : "danger"}
                onClick={() => onLeave(momentNow(), scoreOf(playback.past))}
              >
                {t("exhibition.leave")}
              </Button>
            </>
          }
        >
          <p>{leaveText}</p>
        </Dialog>
      )}
    </div>,
    document.body,
  );
}

const scoreOf = (events: Playback["past"]) => ({
  home: goalsOf(events, "home").length,
  away: goalsOf(events, "away").length,
});

/** Time with the ball in every period until now. */
export function possessionAt({ footage, period, time, isOver }: Playback) {
  const total = { home: 0, away: 0 };
  for (const played of footage.periods) {
    const isCurrent = played === period && !isOver;
    const { home, away } = footage.possession(played, isCurrent ? time : footage.endOf(played));
    total.home += home;
    total.away += away;
    if (isCurrent) break;
  }
  return total;
}

function Score({
  teams,
  events,
  isShort,
}: {
  teams: MatchTeams;
  events: Playback["past"];
  isShort: boolean;
}) {
  const { t } = useTranslation();
  const [home, away] = [goalsOf(events, "home").length, goalsOf(events, "away").length];
  const nameOf = ({ club }: MatchTeams["home"]) =>
    isShort ? clubCode(club.name) : shortName(club.name);
  return (
    <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5 font-bold min-[22rem]:gap-2 lg:gap-3.5 lg:text-lg">
      <p className="sr-only">
        {t("viewer.scoreValue", {
          home: teams.home.club.name,
          homeGoals: home,
          awayGoals: away,
          away: teams.away.club.name,
        })}
      </p>
      <ClubCrest club={teams.home.club} className="h-6.5" />
      <span aria-hidden="true" className="truncate">
        {nameOf(teams.home)}
      </span>
      <span aria-hidden="true" className="text-xl whitespace-nowrap tabular-nums lg:text-3xl">
        {home} – {away}
      </span>
      <span aria-hidden="true" className="truncate">
        {nameOf(teams.away)}
      </span>
      <ClubCrest club={teams.away.club} className="h-6.5" />
    </div>
  );
}

const nextPeriodKey = (next: Period | undefined) => {
  if (next === "secondHalf") return "viewer.startSecondHalf";
  return next === "shootout" ? "viewer.goToShootout" : "viewer.continue";
};

/** What covers the picture: the interval, the jump to the next highlight, a goal or a replay. */
function Overlay({
  playback,
  teams,
  isLying,
  act,
}: {
  playback: Playback;
  teams: MatchTeams;
  isLying: boolean;
  act: (change: () => void) => void;
}) {
  const { t } = useTranslation();
  const { period, time, isPlaying, isBreak, isSkipping, replay, goal, past } = playback;
  const cover =
    "absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white";
  const space = isLying ? "pt-15 pb-16" : "";
  if (isBreak) {
    // On a small screen the clock already says it, and the viewing mode takes the space above.
    return (
      <div className={`${cover} ${isLying ? space : "pt-14 pb-2"} bg-navy/80`}>
        <h2 className={`text-xl font-bold ${isLying ? "" : "max-lg:sr-only"}`}>
          {t(playback.nextPeriod === "shootout" ? "viewer.breakBeforeShootout" : "viewer.break")}
        </h2>
        <p className={`font-extrabold tabular-nums ${isLying ? "text-3xl" : "text-4xl"}`}>
          {goalsOf(past, "home").length} – {goalsOf(past, "away").length}
        </p>
        <p>{t("viewer.breakBody")}</p>
        <Button onClick={() => act(() => playback.startNextPeriod())}>
          {t(nextPeriodKey(playback.nextPeriod))}
        </Button>
      </div>
    );
  }
  if (isSkipping) {
    return (
      <div className={`${cover} ${space} bg-navy/70`}>
        <p className="text-4xl font-extrabold tabular-nums">
          {period === "shootout"
            ? `${kicksOf(past).home} – ${kicksOf(past).away}`
            : clockText(period, time)}
        </p>
        <div className="min-h-19 w-full max-w-85 text-left [&_li]:bg-transparent">
          <Commentary teams={teams} events={past} limit={2} />
        </div>
        {!isPlaying && <p className="font-bold">{t("viewer.paused")}</p>}
      </div>
    );
  }
  return (
    <>
      {replay ? (
        <div
          className={`absolute right-2.5 flex items-center gap-2.5 ${isLying ? "top-16" : "top-2.5"}`}
        >
          <b className="rounded-lg bg-[#f6d21c] px-3 py-1.5 text-navy">{t("viewer.replay")}</b>
          <Button look="line" size="sm" onClick={() => act(() => playback.endReplay())}>
            {t("viewer.skip")}
          </Button>
        </div>
      ) : null}
      {!isPlaying && (
        <b className="absolute top-16 left-1/2 -translate-x-1/2 rounded-lg bg-navy/85 px-3 py-1.5 text-white">
          {t("viewer.paused")}
        </b>
      )}
      {goal && <GoalBar goal={goal} teams={teams} isLying={isLying} />}
    </>
  );
}

function GoalBar({
  goal,
  teams,
  isLying,
}: {
  goal: NonNullable<Playback["goal"]>;
  teams: MatchTeams;
  isLying: boolean;
}) {
  const { t } = useTranslation();
  const { club } = teams[goal.side];
  const color = textOn(club.primaryColor);
  return (
    <div
      role="status"
      className={`absolute inset-x-2.5 mx-auto flex max-w-95 flex-col rounded-xl px-4 py-2.5 ${isLying ? "bottom-18" : "bottom-3"}`}
      style={{ background: club.primaryColor, color, boxShadow: `0 0 0 2px ${color}` }}
    >
      <b className="text-xl leading-tight">{t("viewer.goal", { club: shortName(club.name) })}</b>
      <span>
        {playersOf(teams).get(goal.playerId)?.name}, {minuteText(goal)}
      </span>
    </div>
  );
}
