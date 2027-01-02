import type { LiveChange, Moment } from "@mister/core";
import { Footage, type Playback } from "@mister/match-viewer";
import type { Reel } from "@mister/match-viewer/film";
import type { PlanPlayer, PlanView } from "@mister/simulation";
import { useCallback, useEffect, useRef } from "react";
import { useGame } from "../../game/GameProvider";
import type { Manage } from "./MatchScreen";

/** Plays the match that the game has open, and films it while this screen exists. */
export function useFilming() {
  const { game, attempt } = useGame();
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  /** Plays to the end, after what is already filmed. Undefined once the screen is closed. */
  const film = useCallback(
    async (past?: { events: Footage["events"]; reels: readonly Reel[] }) => {
      const reels = [...(past?.reels ?? [])];
      const events = [...(past?.events ?? [])];
      // One minute at a time, so that the Worker can answer others in between.
      while (isOpen.current) {
        const film = await game.film();
        reels.push(...film.reels);
        events.push(...film.events);
        if (film.isFinished) return new Footage(events, reels);
      }
    },
    [game],
  );

  /** What the manager can do in the match shown by `playback`. */
  const manage = (
    { squad, plan }: PlanView,
    playback: Playback,
    side: "home" | "away",
  ): Manage => ({
    players: new Map(squad.map((player): [PlanPlayer["id"], PlanPlayer] => [player.id, player])),
    tactics: plan.tactics,
    look: (moment) => attempt(() => game.liveTeam(moment)),
    async apply(moment: Moment, change: LiveChange) {
      const past = playback.footage.until(moment.period, moment.time);
      const isDone = await attempt(async () => {
        const { ok } = await game.changeTeam(moment, change);
        const footage = ok && (await film(past));
        if (!footage) return false;
        playback.decidesFor = change.assistantSubstitutes ? undefined : side;
        playback.goOn(footage);
        return true;
      });
      return isDone ?? false;
    },
  });
  return { film, manage };
}
