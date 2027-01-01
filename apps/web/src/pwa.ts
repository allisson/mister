import { useSyncExternalStore } from "react";

/** Chromium offers this event before the user can install. Others have no equivalent. */
type InstallPrompt = Event & { prompt: () => Promise<unknown> };

interface PwaState {
  /** Everything the game needs is on the device. */
  offlineReady: boolean;
  /** A new version is on the device, waiting for the user or for the game to close. */
  updateReady: boolean;
  installPrompt: InstallPrompt | undefined;
}

let state: PwaState = { offlineReady: false, updateReady: false, installPrompt: undefined };
const listeners = new Set<() => void>();
let registration: ServiceWorkerRegistration | undefined;

function change(next: Partial<PwaState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function usePwa(): PwaState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export async function startPwa(): Promise<void> {
  addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    change({ installPrompt: event as InstallPrompt });
  });
  addEventListener("appinstalled", () => change({ installPrompt: undefined }));

  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  // It is active only after every file of its version was stored.
  navigator.serviceWorker.ready.then(() => change({ offlineReady: true }));
  try {
    const found = await navigator.serviceWorker.register("/sw.js");
    registration = found;
    const check = () => {
      if (found.waiting && found.active) change({ updateReady: true });
    };
    check();
    found.addEventListener("updatefound", () => {
      found.installing?.addEventListener("statechange", check);
    });
  } catch (error) {
    // Offline use is an extra. The game still works, and the indicator says it is not ready.
    console.warn(error);
  }
}

/**
 * Changes to the waiting version and reloads only this tab. The browser can take minutes to
 * change, so the game stays usable until then and `beforeReload` runs only after it.
 */
export function applyUpdate(beforeReload: () => Promise<unknown>): void {
  const reload = () => beforeReload().finally(() => location.reload());
  const waiting = registration?.waiting;
  // Without one, the new version is already active, as after the same choice in another tab.
  if (!waiting) {
    reload();
    return;
  }
  navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
  waiting.postMessage({ type: "SKIP_WAITING" });
}

export async function install(): Promise<void> {
  const { installPrompt } = state;
  // The browser accepts each event only once.
  change({ installPrompt: undefined });
  await installPrompt?.prompt();
}
