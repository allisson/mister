import type { GameService } from "./service";

// The page's side of the Worker. It must not import the service itself, only its types.

type Method = keyof GameService;
export type Request = { id: number; method: Method; args: unknown[] };
export type Reply = { id: number } & (
  | { ok: true; result: unknown }
  | { ok: false; reason: string; detail: string | undefined }
);

export type Port = Pick<Worker, "postMessage"> & {
  onmessage: ((event: MessageEvent) => void) | null;
};

/** `reason` is a code that the interface translates. */
export class GameError extends Error {
  override name = "GameError";
  constructor(
    readonly reason: string,
    readonly detail: string | undefined,
  ) {
    super(detail ? `${reason}: ${detail}` : reason);
  }
}

/** The service as the page sees it: every call goes to the Worker and returns a promise. */
export type Game = Pick<GameService, Method>;

export function connect(worker: Port & Pick<Worker, "addEventListener">): Game {
  const waiting = new Map<number, PromiseWithResolvers<unknown>>();
  let lastId = 0;
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const call = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.ok) call?.resolve(data.result);
    else call?.reject(new GameError(data.reason, data.detail));
  };
  // The Worker failed to load or crashed outside a call, so nobody else will answer.
  worker.addEventListener("error", ({ message }) => {
    for (const call of waiting.values()) call.reject(new GameError("unexpected", message));
    waiting.clear();
  });
  return new Proxy({} as Game, {
    get:
      (_, method: Method) =>
      (...args: unknown[]) => {
        const call = Promise.withResolvers<unknown>();
        waiting.set(++lastId, call);
        worker.postMessage({ id: lastId, method, args } satisfies Request);
        return call.promise;
      },
  });
}
