import { StorageError } from "@mister/storage";
import type { Port, Reply, Request } from "./connection";
import type { GameService } from "./service";

/** Answers the page one call at a time, so that two calls never change the career together. */
export function serve(port: Port, service: GameService): void {
  let queue = Promise.resolve();
  port.onmessage = ({ data }: MessageEvent<Request>) => {
    queue = queue.then(async () => port.postMessage(await answer(service, data)));
  };
}

async function answer(service: GameService, { id, method, args }: Request): Promise<Reply> {
  try {
    const call = service[method] as (...args: unknown[]) => Promise<unknown>;
    return { id, ok: true, result: await call.apply(service, args) };
  } catch (error) {
    if (error instanceof StorageError) {
      return { id, ok: false, reason: error.reason, detail: error.detail };
    }
    console.error(error);
    return { id, ok: false, reason: "unexpected", detail: String(error) };
  }
}
