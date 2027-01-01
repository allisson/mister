import { advanceMatch, createMatch, type MatchEvent } from "../packages/match-engine/src";
import { testInput } from "../packages/match-engine/src/scenario";

/** A whole match with extra time and kicks, as JSON. */
export function playMatch(): string {
  const match = createMatch(testInput("everywhere", 1, 2, { extraTime: true, shootout: true }));
  const events: MatchEvent[] = [];
  while (match.state.phase !== "finished") events.push(...advanceMatch(match));
  return JSON.stringify({ events, state: match.state });
}
