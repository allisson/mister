import { Playback, type ViewingMode, viewingModes } from "@mister/match-viewer";
import type { MatchClub, PreMatch } from "@mister/simulation";
import {
  Button,
  buttonClass,
  Dialog,
  Facts,
  Icon,
  List,
  usePyramidText,
  useSeasonText,
  useTranslation,
} from "@mister/ui";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { matchDate, shortName, timeOfDay } from "../../format";
import { GameError } from "../../game/connection";
import { useAnswer, useCareer, useGame } from "../../game/GameProvider";
import type { WatchedMatch } from "../../game/service";
import { clockText } from "../match/commentary";
import { MatchScreen } from "../match/MatchScreen";
import { ModePicker, type ViewerSettings } from "../match/Options";
import { useFilming } from "../match/useFilming";
import { ClubCrest, Fitness, Loading, Screen, SuspendedMark } from "../shared";
import { problemKey, useProblemText } from "../tactics/problems";
import { usePlan } from "../tactics/usePlan";
import { reportPath } from "./paths";
import { RoundPanel } from "./Round";
import { useMatchdayName } from "./stages";

/** Under this, the manager is told that a player is tired. */
const tiredBelow = 75;

/** The instant result has its own button. */
const watchingModes = viewingModes.filter((mode) => mode !== "instant");

const names = new Intl.ListFormat("pt-BR");

/** The match that the calendar waits for: what to know before it, and the match itself. */
export function MatchDay() {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const tp = usePyramidText();
  const nameOf = useMatchdayName();
  const { timeZone, readOnly } = useCareer();
  const { game, attempt, send, stored, refresh, dismiss } = useGame();
  const navigate = useNavigate();
  const view = useAnswer((game) => stored().then(() => game.preMatch()));
  const squad = useAnswer((game) => stored().then(() => game.plan()));
  const { plan, change } = usePlan();
  const { film, manage } = useFilming();
  const [mode, setMode] = useState<ViewingMode>("extended");
  const [settings, setSettings] = useState<ViewerSettings>({
    hasNames: true,
    hasReplays: true,
    quality: "auto",
  });
  const [busy, setBusy] = useState<"preparing" | "playing">();
  const [isAsking, setAsking] = useState(false);
  const [match, setMatch] = useState<WatchedMatch & { playback: Playback }>();
  const problemText = useProblemText((id) => view?.names[id] ?? id);

  // At high speed there are several minutes a second, and each one stores the whole career.
  const newest = useRef<Parameters<typeof game.keepMoment>>(undefined);
  const isKeeping = useRef(false);
  const keep = useCallback(
    async (...moment: Parameters<typeof game.keepMoment>) => {
      newest.current = moment;
      if (isKeeping.current) return;
      isKeeping.current = true;
      while (newest.current) {
        const moment = newest.current;
        newest.current = undefined;
        await attempt(() => game.keepMoment(...moment));
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      isKeeping.current = false;
    },
    [attempt, game],
  );

  const path = view && reportPath(view.match);
  /** Ends the match as it was watched, or plays it all at once. */
  const end = useCallback(async () => {
    newest.current = undefined;
    setMatch(undefined);
    setBusy("playing");
    const isDone = await attempt(async () => {
      const response = await send("PlayMatch", { changes: await game.matchChanges() });
      if (response.status === "rejected") {
        throw new GameError("unexpected", JSON.stringify(response.error));
      }
      return true;
    });
    await refresh();
    if (isDone && path) navigate(path, { replace: true });
    else setBusy(undefined);
  }, [attempt, send, game, refresh, navigate, path]);

  async function watch(mode: ViewingMode) {
    if (!view) return;
    dismiss();
    setBusy("preparing");
    const found = await attempt(async () => {
      if (!view.open) {
        const response = await send("StartMatch", {});
        if (response.status === "rejected") {
          throw new GameError("unexpected", JSON.stringify(response.error));
        }
      }
      const watched = await game.watchMatch();
      if (!watched) return null;
      const footage = await film();
      return footage && { ...watched, footage };
    });
    // A team with too few players has nothing to show.
    if (found === null) return end();
    if (!found) return setBusy(undefined);
    const { footage, teams, watched, assistantSubstitutes } = found;
    const side = assistantSubstitutes ? undefined : teams.side;
    // The instant result may still stop for an injury.
    const playback = new Playback(footage, mode === "instant" ? "text" : mode, side);
    if (watched) playback.jumpTo(watched);
    if (mode === "instant") playback.mode = "instant";
    if (playback.isOver) return end();
    setBusy(undefined);
    setMatch({ ...found, playback });
  }
  const askResult = () => {
    setAsking(false);
    // Only who decides the substitutions may have something to decide on the way.
    if (view?.open || !view?.assistantSubstitutes) watch("instant");
    else end();
  };

  const title = ts(view?.open ? "day.open" : "day.title");
  if (match) {
    const { teams, round, playback } = match;
    return (
      <>
        <title>{`${title} · ${t("app.name")}`}</title>
        <MatchScreen
          teams={teams}
          playback={playback}
          settings={settings}
          onSettings={setSettings}
          manage={squad && manage(squad, playback, teams.side)}
          title={title}
          leaveText={ts("day.leaveBody")}
          round={(moment, score) => <RoundPanel round={round} moment={moment} score={score} />}
          onMinute={keep}
          onEnd={end}
          onLeave={async (...moment) => {
            newest.current = undefined;
            await attempt(() => game.keepMoment(...moment));
            await refresh();
            setMatch(undefined);
          }}
        />
      </>
    );
  }
  if (busy) {
    return (
      <Screen title={title}>
        <p role="status" className="text-muted">
          {ts(`day.${busy}`)}
        </p>
      </Screen>
    );
  }
  if (view === undefined || !plan) return <Loading />;
  if (!view) {
    return (
      <Screen title={ts("day.title")}>
        <p className="text-muted">{ts("day.none")}</p>
        <Link to="/" className={`self-start ${buttonClass("line")}`}>
          {t("screen.backHome")}
        </Link>
      </Screen>
    );
  }

  const { match: next, open, starters, problems } = view;
  const canPlay = problems.length === 0;
  const tired = starters.filter(({ id, fitness }) => id && fitness < tiredBelow);
  const actions = (first: ReactNode, second: ReactNode) =>
    !readOnly && (
      <div className="sticky bottom-0 z-1 -mx-4 -mb-4 flex gap-2.5 border-t border-soft bg-canvas px-4 py-3 *:flex-1 md:-mx-8 md:-mb-8 md:px-8 md:*:max-w-60">
        {first}
        {second}
      </div>
    );
  const dialog = isAsking && (
    <Dialog
      title={ts("day.instantTitle")}
      onClose={() => setAsking(false)}
      footer={
        <>
          <Button look="line" onClick={() => setAsking(false)}>
            {t("action.cancel")}
          </Button>
          <Button onClick={askResult}>{ts("day.seeResult")}</Button>
        </>
      }
    >
      <p>{ts("day.instantBody")}</p>
      <p>{ts(view.assistantSubstitutes ? "day.instantAssistant" : "day.instantDecide")}</p>
    </Dialog>
  );
  const heading = (
    <div>
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="text-muted">
        {tp("day.place", {
          competition: view.competition,
          matchday: nameOf(next),
          stadium: view.stadium,
        })}
      </p>
      <p className="text-muted">
        {matchDate(next.kickoff, timeZone)}, {timeOfDay(next.kickoff, timeZone)}
      </p>
    </div>
  );

  if (open) {
    return (
      <Screen title={title} heading={heading}>
        <div className="flex max-w-3xl flex-col gap-4">
          <Versus view={view}>
            <b className="text-3xl whitespace-nowrap tabular-nums">
              {open.score.home} – {open.score.away}
            </b>
            {open.moment && (
              <span className="text-sm text-muted">
                {clockText(open.moment.period, open.moment.time)}
                <br />
                {t(
                  open.moment.isBreak && open.moment.period === "firstHalf"
                    ? "viewer.break"
                    : `viewer.period.${open.moment.period}`,
                )}
              </span>
            )}
          </Versus>
          <p>{ts(open.moment ? "day.openBody" : "day.openKickoff")}</p>
          <ModePicker mode={mode} modes={watchingModes} onMode={setMode} />
          <p className="text-muted">{ts("day.openRest")}</p>
        </div>
        {actions(
          <Button look="line" onClick={() => setAsking(true)}>
            <span className="max-[24rem]:hidden">{ts("day.instant")}</span>
            <span className="min-[24rem]:hidden">{ts("day.instantShort")}</span>
          </Button>,
          <Button onClick={() => watch(mode)}>
            <Icon name="play" />
            {ts("day.back")}
          </Button>,
        )}
        {dialog}
      </Screen>
    );
  }

  const rival = view.side === "home" ? view.away : view.home;
  const facts: [string, ReactNode][] = [
    [
      ts("day.campaign"),
      ts("day.campaignValue", {
        wins: rival.standing?.wins ?? 0,
        draws: rival.standing?.draws ?? 0,
        losses: rival.standing?.losses ?? 0,
      }),
    ],
    [
      ts("day.goals"),
      ts("day.goalsValue", {
        for: rival.standing?.goalsFor ?? 0,
        against: rival.standing?.goalsAgainst ?? 0,
      }),
    ],
    [
      ts("day.topScorer"),
      rival.topScorer ? ts("day.scorerValue", rival.topScorer) : ts("day.nobody"),
    ],
    [
      ts("day.suspended"),
      rival.suspended.length > 0 ? names.format(rival.suspended) : ts("day.nobody"),
    ],
  ];
  return (
    <Screen title={title} heading={heading}>
      <Versus view={view}>
        <span className="text-2xl text-muted">×</span>
      </Versus>
      <TieNotice view={view} />
      {view.isOutdated && (
        <p role="status" className="rounded-xl bg-info px-3.5 py-3">
          {ts("day.outdated")}
        </p>
      )}
      {!canPlay && (
        <div role="alert" className="flex gap-2.5 rounded-xl bg-alert px-3.5 py-3">
          <Icon name="warning" className="mt-0.5 size-5" />
          <div>
            <p className="font-bold">{ts("day.cannotPlay")}</p>
            {problems.map((problem) => (
              <p key={problemKey(problem)}>{problemText(problem)}</p>
            ))}
            {!readOnly && (
              <Button
                look="line"
                size="sm"
                className="mt-2.5"
                onClick={async () => {
                  const lineup = await attempt(() => game.fixLineup());
                  if (!lineup) return;
                  change({ ...plan, lineup });
                  await stored();
                  await refresh();
                }}
              >
                <Icon name="squad" />
                {ts("day.fix")}
              </Button>
            )}
          </div>
        </div>
      )}
      {canPlay && tired.length > 0 && (
        <div role="status" className="flex gap-2.5 rounded-xl bg-warning px-3.5 py-3">
          <Icon name="warning" className="mt-0.5 size-5" />
          <div>
            <p className="font-bold">
              {ts("day.tired", {
                count: tired.length,
                names: names.format(tired.map(({ name }) => name)),
              })}
            </p>
            <p>{ts("day.tiredBody")}</p>
          </div>
        </div>
      )}
      <div className="grid gap-5 md:grid-cols-2 md:gap-8">
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-lg font-bold">{ts("day.yourTeam", { formation: view.formation })}</h2>
          <List>
            {starters.map(({ id, name, position, fitness, isSuspended }, slot) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the index is what identifies a slot
              <li key={slot} className="flex min-h-12 items-center gap-2.5 py-1.5">
                <span className="flex h-7 w-10.5 shrink-0 items-center justify-center rounded-md bg-soft text-[0.8125rem] font-extrabold">
                  {t(`positionShort.${position}`)}
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                  <b className="wrap-anywhere">{id ? name : ts("day.vacant")}</b>
                  {isSuspended && <SuspendedMark />}
                </span>
                {id && <Fitness value={fitness} />}
              </li>
            ))}
          </List>
          <Link to="/tatica" className={buttonClass("line")}>
            <Icon name="tactics" />
            {ts("day.change")}
          </Link>
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-lg font-bold">{shortName(rival.club.name)}</h2>
          <Facts items={facts} />
          <Link to={`/clubes/${rival.club.id}`} className={buttonClass("line")}>
            {ts("day.seeClub")}
          </Link>
          <div className="mt-2">
            <ModePicker mode={mode} modes={watchingModes} onMode={setMode} />
          </div>
        </section>
      </div>
      {actions(
        <Button look="line" disabled={!canPlay} onClick={() => setAsking(true)}>
          <span className="max-[24rem]:hidden">{ts("day.instant")}</span>
          <span className="min-[24rem]:hidden">{ts("day.instantShort")}</span>
        </Button>,
        <Button disabled={!canPlay} onClick={() => watch(mode)}>
          <Icon name="play" />
          {ts("day.play")}
        </Button>,
      )}
      {dialog}
    </Screen>
  );
}

/** In a tie, what the other leg left and what is at stake. */
function TieNotice({ view: { tie, side, home, away } }: { view: PreMatch }) {
  const tp = usePyramidText();
  if (!tie) return null;
  const { leg, first, level, prize } = tie;
  const [homeName, awayName] = [shortName(home.club.name), shortName(away.club.name)];
  const lead = first ? first.home - first.away : 0;
  // The second leg is at home for who the rule favors.
  const favored = leg === 2 ? homeName : awayName;
  const texts = [
    leg === 1
      ? tp(side === "away" ? "day.firstHost" : "day.firstVisitor")
      : lead === 0
        ? tp("day.level")
        : tp("day.lead", { club: lead > 0 ? homeName : awayName, count: Math.abs(lead) }),
    level === "shootout" ? tp("day.levelShootout") : tp("day.levelHost", { club: favored }),
    prize &&
      (prize.award === "promotion"
        ? tp("tie.prizePromotion", { to: prize.to })
        : tp("tie.prizeChampion")),
  ];
  return (
    <section className="rounded-xl bg-info px-3.5 py-3">
      <h2 className="font-bold">
        {first
          ? // The first leg was in the stadium of who visits now.
            tp("day.secondTitle", {
              home: awayName,
              away: homeName,
              homeGoals: first.away,
              awayGoals: first.home,
            })
          : tp("day.firstTitle")}
      </h2>
      <p>{texts.filter(Boolean).join(" ")}</p>
    </section>
  );
}

/** Both clubs, with what goes between them. */
function Versus({ view, children }: { view: PreMatch; children: ReactNode }) {
  return (
    <section className="flex items-start gap-2 rounded-xl border border-soft bg-surface px-3 py-4 text-center">
      <VersusSide side={view.home} />
      <p className="flex min-w-8 flex-col items-center gap-1 self-center">{children}</p>
      <VersusSide side={view.away} />
    </section>
  );
}

const formColors = {
  win: "bg-accent text-on-accent",
  draw: "bg-soft",
  loss: "bg-danger text-on-danger",
};

function VersusSide({ side: { club, standing, form } }: { side: MatchClub }) {
  const { t } = useTranslation();
  const ts = useSeasonText();
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
      <ClubCrest club={club} className="h-12" />
      <b className="leading-tight wrap-anywhere max-[22.4rem]:text-sm">{shortName(club.name)}</b>
      <span className="text-sm text-muted">
        {standing ? ts("day.position", { position: standing.position }) : ts("day.formEmpty")}
      </span>
      {form.length > 0 && (
        <span
          role="img"
          aria-label={ts("day.form", {
            list: form.map((outcome) => t(`match.${outcome}`)).join(", "),
          })}
          className="flex gap-1 max-[22.4rem]:gap-px"
        >
          {form.map((outcome, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: results have no other identity
              key={index}
              className={`flex size-5 items-center justify-center rounded-sm max-[22.4rem]:size-4.5 text-xs font-bold ${formColors[outcome]}`}
            >
              {ts(`day.${outcome}`)}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}
