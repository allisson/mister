import type { MatchEvent, Period } from "@mister/match-engine";
import type { Footage } from "./footage";

export const viewingModes = ["full", "extended", "key", "goals", "text", "instant"] as const;
export type ViewingMode = (typeof viewingModes)[number];

export interface Highlight {
  from: number;
  to: number;
}

const leadUp = 10_000;
/** Before a kick of a shootout there is no move to follow, only the walk to the spot. */
const kickLeadUp = 5_000;
/** How long a goal is celebrated before its replay. */
export const aftermath = 5_000;

const isKey = (event: MatchEvent) =>
  event.type === "goal" ||
  event.type === "shootoutKick" ||
  event.type === "woodwork" ||
  (event.type === "shot" && (event.xg >= 0.1 || event.style === "penalty")) ||
  (event.type === "card" && event.card !== "yellow");

const chosen: Record<"extended" | "key" | "goals", (event: MatchEvent) => boolean> = {
  extended: (event) =>
    isKey(event) || event.type === "shot" || event.type === "card" || event.type === "injury",
  key: isKey,
  goals: (event) => event.type === "goal" || event.type === "shootoutKick",
};

/** What a viewing mode shows of a period. Stretches that touch each other become one. */
export function highlightsOf(footage: Footage, period: Period, mode: ViewingMode): Highlight[] {
  const end = footage.endOf(period);
  if (mode === "full") return [{ from: 0, to: end }];
  if (mode === "text" || mode === "instant") return [];
  const highlights: Highlight[] = [];
  for (const event of footage.events) {
    if (event.period !== period || !chosen[mode](event)) continue;
    const from = Math.max(0, event.time - (event.type === "shootoutKick" ? kickLeadUp : leadUp));
    const to = Math.min(end, event.time + aftermath);
    const last = highlights.at(-1);
    if (last && from <= last.to) last.to = to;
    else highlights.push({ from, to });
  }
  return highlights;
}
