import type { Career, Player } from "@mister/core";
import {
  chooseTeam,
  type MatchInput,
  type MatchTeam,
  type Side,
  standardPitch,
  standardRules,
} from "@mister/match-engine";
import { teamFrom } from "./plan";
import { type MatchTeams, managerClubId, matchTeams } from "./season-match";
import { seniorTeam } from "./teams";

export interface ExhibitionChoice {
  opponentId: string;
  /** Where the manager's club plays. */
  venue: Side;
  seed: string;
}

/**
 * A match of the manager's club outside the calendar, with the squads and the plan as they are
 * today. The other club plays its best eleven in the usual way.
 */
export function exhibition(
  career: Career,
  { opponentId, venue, seed }: ExhibitionChoice,
): { input: MatchInput; teams: MatchTeams } {
  const { world, plan } = career;
  const teamOf = (clubId: string, choose: (squad: Player[]) => MatchTeam) => {
    const squad = seniorTeam(world, clubId)?.squad;
    if (!squad) throw new Error(`No team for ${clubId}`);
    return choose(squad.flatMap((id) => world.players[id] ?? []));
  };
  const ownId = managerClubId(career) ?? "";
  const own = teamOf(ownId, (squad) => teamFrom(plan, squad));
  const opponent = teamOf(opponentId, (squad) => chooseTeam(squad));
  const isHome = venue === "home";
  const input = {
    id: "exhibition",
    seed,
    pitch: standardPitch,
    homeAdvantage: 1,
    rules: standardRules,
    home: isHome ? own : opponent,
    away: isHome ? opponent : own,
  };
  const clubIds = { home: isHome ? ownId : opponentId, away: isHome ? opponentId : ownId };
  return { input, teams: matchTeams(career, input, venue, clubIds) };
}
