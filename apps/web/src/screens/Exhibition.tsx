import type { Side } from "@mister/match-engine";
import { Footage, Playback, type ViewingMode } from "@mister/match-viewer";
import type { Reel } from "@mister/match-viewer/film";
import type { LiveChange, Moment, PlanPlayer, Exhibition as Teams } from "@mister/simulation";
import {
  Button,
  buttonClass,
  Panel,
  SelectField,
  useTacticsText,
  useTranslation,
} from "@mister/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { shortName } from "../format";
import { useAnswer, useCareer, useGame } from "../game/GameProvider";
import { goalsOf, minuteText, playersOf } from "./match/commentary";
import { type Manage, MatchScreen, possessionAt } from "./match/MatchScreen";
import { ModePicker, type ViewerSettings } from "./match/Options";
import { PanelBody, PanelTabs, type Tab } from "./match/Panel";
import { ClubCrest, Loading, Screen } from "./shared";

const collator = new Intl.Collator("pt-BR");

/** A match that leaves nothing behind. It only exists while this screen is open. */
export function Exhibition() {
  const { t } = useTranslation();
  const { club: own } = useCareer();
  const { game, attempt, stopAdvance, dismiss, stored } = useGame();
  const tt = useTacticsText();
  const clubs = useAnswer((game) => game.clubs());
  const answer = useAnswer((game) => stored().then(() => game.plan()));
  const [chosen, setChosen] = useState<string>();
  const [venue, setVenue] = useState<Side>("home");
  const [mode, setMode] = useState<ViewingMode>("extended");
  const [settings, setSettings] = useState<ViewerSettings>({
    hasNames: true,
    hasReplays: true,
    quality: "auto",
  });
  const [isPreparing, setPreparing] = useState(false);
  const [match, setMatch] = useState<{
    teams: Teams;
    playback: Playback;
    isOver: boolean;
    /** Only the goals of a match that ended, and nothing can change any more. */
    isReview?: boolean;
  }>();
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  const end = useCallback(() => setMatch((match) => match && { ...match, isOver: true }), []);

  const title = t("exhibition.title");
  const back = { to: "/mais", label: t("nav.more") };
  const opponents = (clubs ?? [])
    .filter(({ id, playable }) => playable && id !== own?.id)
    .sort((a, b) => collator.compare(a.name, b.name));
  const opponentId = chosen ?? opponents[0]?.id;
  const tactic = answer?.plan.tactics[answer.plan.current];

  /** Plays to the end, after what is already filmed. Undefined once the screen is closed. */
  async function film(past: { events: Footage["events"]; reels: readonly Reel[] }) {
    const reels = [...past.reels];
    const events = [...past.events];
    // One minute at a time, so that the Worker can answer others in between.
    while (isOpen.current) {
      const film = await game.filmExhibition();
      reels.push(...film.reels);
      events.push(...film.events);
      if (film.isFinished) return new Footage(events, reels);
    }
  }

  async function start() {
    if (!opponentId || !answer) return;
    dismiss();
    stopAdvance();
    setPreparing(true);
    const seed = crypto.randomUUID();
    const filmed = await attempt(async () => {
      const teams = await game.startExhibition({ opponentId, venue, seed });
      const footage = await film({ events: [], reels: [] });
      return footage && { teams, footage };
    });
    setPreparing(false);
    if (!filmed) return;
    const { assistantSubstitutes } = answer.plan;
    const side = assistantSubstitutes ? undefined : filmed.teams.side;
    const playback = new Playback(filmed.footage, mode, side);
    setMatch({ teams: filmed.teams, playback, isOver: playback.isOver });
  }

  async function apply(moment: Moment, change: LiveChange) {
    if (!match) return false;
    const { playback, teams } = match;
    const past = playback.footage.until(moment.period, moment.time);
    const isDone = await attempt(async () => {
      const { ok } = await game.changeExhibition(moment, change);
      const footage = ok && (await film(past));
      if (!footage) return false;
      playback.decidesFor = change.assistantSubstitutes ? undefined : teams.side;
      playback.goOn(footage);
      return true;
    });
    return isDone ?? false;
  }
  const manage: Manage | undefined = answer && {
    players: new Map(
      answer.squad.map((player): [PlanPlayer["id"], PlanPlayer] => [player.id, player]),
    ),
    tactics: answer.plan.tactics,
    look: (moment) => attempt(() => game.exhibitionTeam(moment)),
    apply,
  };

  if (match?.isOver) {
    return (
      <Result
        teams={match.teams}
        playback={match.playback}
        onNew={() => setMatch(undefined)}
        onGoals={() => {
          const playback = new Playback(match.playback.footage, "goals");
          setMatch({ ...match, playback, isOver: false, isReview: true });
        }}
      />
    );
  }
  if (match) {
    return (
      <>
        <title>{`${title} · ${t("app.name")}`}</title>
        <MatchScreen
          teams={match.teams}
          playback={match.playback}
          settings={settings}
          onSettings={setSettings}
          manage={match.isReview ? undefined : manage}
          onEnd={end}
          onLeave={() => setMatch(undefined)}
        />
      </>
    );
  }
  return (
    <Screen title={title} back={back}>
      <p className="max-w-xl text-muted">{t("exhibition.about")}</p>
      {!(clubs && answer) && <Loading />}
      {clubs && !opponentId && <p>{t("exhibition.noOpponent")}</p>}
      {opponentId && answer && (
        <div className="flex max-w-xl flex-col gap-4.5">
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold" aria-hidden="true">
              {t("exhibition.opponent")}
            </span>
            <SelectField
              label={t("exhibition.opponent")}
              className="min-h-12"
              value={opponentId}
              onChange={({ target }) => setChosen(target.value)}
            >
              {opponents.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
          </div>
          <fieldset>
            <legend className="mb-1.5 font-semibold">{t("exhibition.venue")}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["home", "away"] as const).map((side) => (
                <label
                  key={side}
                  className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-line bg-surface has-checked:border-accent has-checked:font-semibold"
                >
                  <input
                    type="radio"
                    name="venue"
                    className="size-4 accent-accent"
                    checked={venue === side}
                    onChange={() => setVenue(side)}
                  />
                  {t(`exhibition.${side}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold">{t("exhibition.yourTactic")}</span>
            <Panel className="flex items-center gap-3 py-1.5 pr-1.5 pl-4">
              <span className="min-w-0 flex-1 wrap-anywhere">
                {t("exhibition.tacticValue", {
                  name: tactic?.name ?? "",
                  formation: tactic?.formation ?? "",
                })}
              </span>
              <Link to="/tatica" className={buttonClass("line", "sm")}>
                {tt("title")}
              </Link>
            </Panel>
            {answer.problems.length > 0 && (
              <div role="alert" className="rounded-xl bg-alert px-3.5 py-3">
                <p className="font-bold">{tt("cannotPlay")}</p>
                <p>{t("exhibition.fix")}</p>
              </div>
            )}
          </div>
          <div>
            <ModePicker mode={mode} onMode={setMode} />
            <p className="pt-2 text-sm text-muted">{t("exhibition.changeLater")}</p>
          </div>
          <Button onClick={start} disabled={isPreparing || answer.problems.length > 0}>
            {t(isPreparing ? "exhibition.preparing" : "exhibition.start")}
          </Button>
        </div>
      )}
    </Screen>
  );
}

function Result({
  teams,
  playback,
  onNew,
  onGoals,
}: {
  teams: Teams;
  playback: Playback;
  onNew: () => void;
  onGoals: () => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("commentary");
  const { events } = playback.footage;
  const players = playersOf(teams);
  const side = (side: Side) => {
    const { club } = teams[side];
    return (
      <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
        <ClubCrest club={club} className="h-12" />
        <b className="wrap-anywhere">{shortName(club.name)}</b>
        <ul className="text-sm text-muted">
          {goalsOf(events, side).map((goal) => (
            <li key={goal.sequence}>
              {players.get(goal.playerId)?.name} {minuteText(goal)}
            </li>
          ))}
        </ul>
      </div>
    );
  };
  const [home, away] = [goalsOf(events, "home").length, goalsOf(events, "away").length];
  return (
    <Screen title={t("exhibition.over")} back={{ to: "/mais", label: t("nav.more") }}>
      <div className="flex max-w-xl flex-col gap-4">
        <Panel className="flex items-start gap-2 px-2 py-4 text-center">
          {side("home")}
          <p className="text-4xl font-bold whitespace-nowrap tabular-nums">
            {home} – {away}
          </p>
          {side("away")}
        </Panel>
        <div className="flex gap-2.5 *:flex-1">
          <Button onClick={onNew}>{t("exhibition.new")}</Button>
          {home + away > 0 && (
            <Button look="line" onClick={onGoals}>
              {t("exhibition.watchGoals")}
            </Button>
          )}
        </div>
        <Panel className="overflow-hidden">
          <div className="flex border-b border-soft">
            <PanelTabs tab={tab} onTab={setTab} />
          </div>
          <PanelBody tab={tab} content={{ teams, events, possession: possessionAt(playback) }} />
        </Panel>
      </div>
    </Screen>
  );
}
