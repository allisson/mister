import type { AssetId } from "@mister/core";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router";
import { useAdvance } from "./advance";
import { type Game, GameError } from "./connection";
import type { OpenCareer } from "./service";

const lastCareerKey = "mister.career";

interface GameState extends ReturnType<typeof useAdvance> {
  game: Game;
  /** Undefined until the last career opens, and null when there is none. */
  career: OpenCareer | null | undefined;
  /** Code of the last failure, until the user closes it or something else works. */
  failure: string | undefined;
  message: string | undefined;
  openCareer: (id: string) => Promise<boolean>;
  /** Reads the open career again, after something changed it. */
  refresh: () => Promise<OpenCareer | undefined>;
  /** After the open career was deleted. */
  leaveCareer: () => void;
  /** Runs work that may fail and shows the failure. Undefined means that it failed. */
  attempt: <T>(work: () => Promise<T>) => Promise<T | undefined>;
  /** The message leaves with the screen. `next` is the address to open right after, where it stays. */
  say: (message: string, next?: string) => void;
  dismiss: () => void;
}

const GameContext = createContext<GameState | null>(null);

export function useGame(): GameState {
  const state = useContext(GameContext);
  if (!state) throw new Error("useGame needs a GameProvider");
  return state;
}

/** Screens that show a career are only rendered while one is open. */
export function useCareer(): OpenCareer {
  const { career } = useGame();
  if (!career) throw new Error("No open career");
  return career;
}

/** The result of a question to the game. It asks again when `key` changes or the career does. */
export function useAnswer<T>(ask: (game: Game) => Promise<T>, key = ""): T | undefined {
  const { game, career, attempt } = useGame();
  const [answer, setAnswer] = useState<T>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ask` is new on every render, and `key` and `career` say when its answer may change
  useEffect(() => {
    let isCurrent = true;
    attempt(() => ask(game)).then((result) => {
      if (isCurrent && result !== undefined) setAnswer(() => result);
    });
    return () => {
      isCurrent = false;
    };
  }, [game, attempt, key, career]);
  return answer;
}

// An ID is the hash of the image, so an address never needs to change.
const addresses = new Map<AssetId, Promise<string | undefined>>();

/** The address of an image from a pack, once it is read. */
export function useImage(id: AssetId | undefined): string | undefined {
  const { game } = useGame();
  const [loaded, setLoaded] = useState<{ id: AssetId; address: string | undefined }>();
  useEffect(() => {
    if (!id) return;
    const address =
      addresses.get(id) ??
      game.image(id).then(
        (image) => image && URL.createObjectURL(image),
        // The drawn badge or the initials stay.
        () => undefined,
      );
    addresses.set(id, address);
    address.then((address) => setLoaded({ id, address }));
  }, [game, id]);
  return loaded && loaded.id === id ? loaded.address : undefined;
}

export function GameProvider({ game, children }: { game: Game; children: ReactNode }) {
  const [career, setCareer] = useState<OpenCareer | null>();
  const [failure, setFailure] = useState<string>();
  const [message, setMessage] = useState<{ text: string; next: string | undefined }>();
  const { pathname } = useLocation();

  useEffect(() => {
    setMessage((message) => (message?.next === pathname ? message : undefined));
  }, [pathname]);

  const dismiss = useCallback(() => {
    setFailure(undefined);
    setMessage(undefined);
  }, []);
  const say = useCallback((text: string, next?: string) => {
    setFailure(undefined);
    setMessage({ text, next });
  }, []);
  const attempt = useCallback(async <T,>(work: () => Promise<T>) => {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof GameError)) console.error(error);
      setMessage(undefined);
      setFailure(error instanceof GameError ? error.reason : "unexpected");
      return undefined;
    }
  }, []);

  const refresh = useCallback(async () => {
    const current = await attempt(() => game.currentCareer());
    if (current) setCareer(current);
    return current;
  }, [game, attempt]);
  const advance = useAdvance(game, career, attempt, refresh, dismiss);
  const { stopAdvance } = advance;

  const openCareer = useCallback(
    async (id: string) => {
      stopAdvance();
      const opened = await attempt(() => game.openCareer(id));
      // Opening another career already closed this one.
      setCareer(opened ?? null);
      if (!opened) return false;
      try {
        localStorage.setItem(lastCareerKey, id);
      } catch {
        // Only the next start is affected: it opens the career saved most recently.
      }
      return true;
    },
    [game, attempt, stopAdvance],
  );
  const leaveCareer = useCallback(() => setCareer(null), []);

  useEffect(() => {
    attempt(() => game.careers()).then((careers = []) => {
      let last: string | null = null;
      try {
        last = localStorage.getItem(lastCareerKey);
      } catch {}
      const { id } = careers.find(({ id }) => id === last) ?? careers[0] ?? {};
      if (id) openCareer(id);
      else setCareer(null);
    });
  }, [game, attempt, openCareer]);

  // While the game advances this changes every day, and only then does everything render again.
  const state = {
    game,
    career,
    failure,
    message: message?.text,
    openCareer,
    refresh,
    leaveCareer,
    attempt,
    say,
    dismiss,
    ...advance,
  };
  return <GameContext value={state}>{children}</GameContext>;
}
