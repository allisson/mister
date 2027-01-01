import { demoDatabase, generateWorld } from "@mister/generator";
import {
  chooseTeam,
  type MatchEvent,
  type MatchInput,
  type MatchRules,
  standardPitch,
  standardRules,
} from ".";

const world = generateWorld(demoDatabase.seed);

/** The players of a club of the demo database, by its number. */
export function testSquad(club: number) {
  const id = `BRA-CLUB-${String(club).padStart(4, "0")}`;
  const team = Object.values(world.teams).find((team) => team.clubId === id);
  return (team?.squad ?? []).flatMap((playerId) => world.players[playerId] ?? []);
}

/** A match between two clubs of the demo database. */
export function testInput(
  seed: string,
  home = 1,
  away = 2,
  rules: Partial<MatchRules> = {},
): MatchInput {
  return {
    id: "TEST",
    seed,
    pitch: standardPitch,
    homeAdvantage: 1,
    rules: { ...standardRules, ...rules },
    home: chooseTeam(testSquad(home)),
    away: chooseTeam(testSquad(away)),
  };
}

export const countEvents = (events: readonly MatchEvent[], type: MatchEvent["type"]) =>
  events.filter((event) => event.type === type).length;
