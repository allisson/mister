import { type Career, type ClubCard, clubCard, type EntityId } from "@mister/core";
import {
  chooseTeam,
  type MatchInput,
  type Side,
  standardPitch,
  standardRules,
} from "@mister/match-engine";
import { seniorTeam } from "./teams";

export interface ExhibitionChoice {
  opponentId: string;
  /** Where the manager's club plays. */
  venue: Side;
  seed: string;
}

export interface ExhibitionPlayer {
  id: EntityId<"person">;
  name: string;
  /** Only for this match: 1 to 11 start, and the bench goes on from 12. */
  number: number;
  isKeeper: boolean;
}

export interface ExhibitionTeam {
  club: ClubCard;
  lineup: ExhibitionPlayer[];
  bench: ExhibitionPlayer[];
}

export interface Exhibition {
  pitch: MatchInput["pitch"];
  home: ExhibitionTeam;
  away: ExhibitionTeam;
}

/** A match of the manager's club outside the calendar, with the squads as they are today. */
export function exhibition(
  { world, teamId }: Career,
  { opponentId, venue, seed }: ExhibitionChoice,
): { input: MatchInput; teams: Exhibition } {
  const teamOf = (clubId: string) => {
    const club = Object.values(world.clubs).find(({ id }) => id === clubId);
    const squad = seniorTeam(world, clubId)?.squad;
    if (!club || !squad) throw new Error(`No team for ${clubId}`);
    const team = chooseTeam(squad.flatMap((id) => world.players[id] ?? []));
    const starters = team.lineup.length;
    const player = (id: EntityId<"person">, index: number) => ({
      id,
      name: world.people[id]?.name ?? id,
      number: index + 1,
      // Whoever takes the place of the goalkeeper wears the shirt.
      isKeeper: index === 0 || (index >= starters && !!world.players[id]?.positions.goalkeeper),
    });
    return {
      team,
      view: {
        club: clubCard(world, club),
        lineup: team.lineup.map(({ playerId }, index) => player(playerId, index)),
        bench: team.bench.map((id, index) => player(id, starters + index)),
      },
    };
  };
  const own = teamOf((teamId && world.teams[teamId]?.clubId) ?? "");
  const opponent = teamOf(opponentId);
  const [home, away] = venue === "home" ? [own, opponent] : [opponent, own];
  const pitch = standardPitch;
  return {
    input: {
      id: "exhibition",
      seed,
      pitch,
      homeAdvantage: 1,
      rules: standardRules,
      home: home.team,
      away: away.team,
    },
    teams: { pitch, home: home.view, away: away.view },
  };
}
