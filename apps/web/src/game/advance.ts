import { type CommandResponse, commandIdSchema } from "@mister/core";
import type { LeagueSummary, MessageItem } from "@mister/simulation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { type Game, GameError } from "./connection";
import type { OpenCareer } from "./service";

export interface Progress {
  clock: number;
  from: number;
  /** The day the manager comes back or, without a holiday, when the next stop is. */
  to: number;
  onHoliday: boolean;
}

/** Why the game stopped by itself. */
export interface Stopped {
  onHoliday: boolean;
  /** Unread messages that arrived on the way, newest first. */
  messages: MessageItem[];
  /** Set when the club has just played, which is not a message. */
  league: LeagueSummary | undefined;
}

async function whileHidden() {
  while (document.hidden) {
    await new Promise((resolve) =>
      document.addEventListener("visibilitychange", resolve, { once: true }),
    );
  }
}

/** Sends commands of the open career, and plays day after day until something stops the game. */
export function useAdvance(
  game: Game,
  career: OpenCareer | null | undefined,
  attempt: <T>(work: () => Promise<T>) => Promise<T | undefined>,
  refresh: () => Promise<void>,
  /** Closes older messages, which are no longer news once the game advances. */
  dismiss: () => void,
) {
  const [progress, setProgress] = useState<Progress>();
  const [stopped, setStopped] = useState<Stopped>();
  const isRunning = useRef(false);
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const { pathname } = useLocation();

  // biome-ignore lint/correctness/useExhaustiveDependencies: the notice leaves with the screen
  useEffect(() => setStopped(undefined), [pathname]);

  const stopAdvance = useCallback(() => {
    isRunning.current = false;
  }, []);

  /** One at a time, because each command needs the revision that the one before it left. */
  const send = useCallback(
    (type: string, payload: unknown): Promise<CommandResponse> => {
      const answer = last.current.then(async () => {
        const { id, revision } = await game.currentCareer();
        const commandId = commandIdSchema.parse(crypto.randomUUID());
        return game.command({ commandId, careerId: id, expectedRevision: revision, type, payload });
      });
      last.current = answer.catch(() => {});
      return answer;
    },
    [game],
  );

  /** Waits for the commands on their way, for a question that depends on them. */
  const stored = useCallback(() => last.current, []);

  /** `holidayUntil` is a calendar date. Without it the game stops at the next notice. */
  const startAdvance = useCallback(
    async (holidayUntil: string | null = null) => {
      if (isRunning.current || !career || career.readOnly) return;
      const from = career.clock;
      const to = holidayUntil ? Date.parse(`${holidayUntil}T12:00Z`) : (career.nextStop ?? from);
      const onHoliday = holidayUntil !== null;
      isRunning.current = true;
      setStopped(undefined);
      dismiss();
      setProgress({ clock: from, from, to, onHoliday });
      const isStop = await attempt(async () => {
        while (isRunning.current) {
          await whileHidden();
          try {
            const response = await send("AdvanceDay", { holidayUntil });
            const day = response.status === "accepted" ? response.events.at(-1) : undefined;
            if (!day) throw new GameError("unexpected", JSON.stringify(response));
            if ((day.payload as { stopped: boolean }).stopped) return true;
            setProgress({ clock: day.at, from, to, onHoliday });
          } catch (error) {
            // The user left this career while the day was on its way.
            if (isRunning.current) throw error;
          }
        }
        return false;
      });
      isRunning.current = false;
      await refresh();
      setProgress(undefined);
      if (!isStop) return;
      const news = await attempt(() => Promise.all([game.messages(), game.league()]));
      if (news) {
        const [messages, league] = news;
        const isNew = ({ at, read }: MessageItem) => at > from && !read;
        const hasPlayed = league?.last && league.last.kickoff >= from;
        setStopped({
          onHoliday,
          messages: messages.filter(isNew),
          league: hasPlayed ? league : undefined,
        });
      }
    },
    [game, career, attempt, refresh, dismiss, send],
  );

  return { progress, stopped, startAdvance, stopAdvance, send, stored };
}
