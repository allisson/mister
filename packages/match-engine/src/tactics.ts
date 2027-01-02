import {
  neutralInstructions,
  type PlayerInstruction,
  type Role,
  type TeamInstructions,
} from "@mister/core";
import type { Match } from "./match";
import { type Agent, type PersonId, type Place, type Side, stepsPerSecond } from "./model";

/** Zero in everything plays as if there were no instructions. */
export const ordersOf = ({ state }: Match, side: Side): TeamInstructions => state.orders[side];

export const trait = ({ place }: Agent, name: PlayerInstruction): number =>
  place.traits?.[name] ?? 0;

/**
 * Meters that a role moves a player with the ball in the team, ahead and away from the middle, and
 * ahead without it.
 */
const movements: Partial<Record<Role, readonly [ahead: number, out: number, behind: number]>> = {
  attackingFullBack: [9, 2, 2],
  holdingMidfielder: [-5, 0, -2],
  deepPlaymaker: [-4, 0, 0],
  attackingPlaymaker: [4, 0, 3],
  boxToBox: [6, 0, -3],
  winger: [2, 5, 0],
  insideForward: [3, -9, 0],
  targetForward: [2, 0, 4],
  falseNine: [-11, 0, -2],
};
const still = [0, 0, 0] as const;
export const movementOf = ({ place }: Agent) => (place.role && movements[place.role]) || still;

/** How long a team that won the ball can find the other one out of place. */
const surprise = 8 * stepsPerSecond;

/** Notices when the ball changes sides in open play. After a restart everyone is in place. */
export function noticeTurnover({ state }: Match, side: Side) {
  if (state.won?.side === side) return;
  state.won = { side, until: state.won ? state.clock + surprise : 0 };
}

/** What the transition of a team asks for now: zero, except just after winning the ball. */
export function transition(match: Match, side: Side): number {
  const { won, clock } = match.state;
  return won?.side === side && clock < won.until ? ordersOf(match, side).transition : 0;
}

export interface TacticalChange {
  side: Side;
  instructions?: TeamInstructions;
  /** New places of players on the pitch. The others keep theirs. */
  places?: readonly { playerId: PersonId; place: Place }[];
  automaticSubstitutions?: boolean;
}

/** Changes how a team plays from the next step on. */
export function changeTactics(
  { state }: Match,
  { side, instructions, places = [], automaticSubstitutions }: TacticalChange,
) {
  if (instructions) state.orders[side] = { ...instructions };
  if (automaticSubstitutions !== undefined) state.automatic[side] = automaticSubstitutions;
  for (const { playerId, place } of places) {
    const agent = state.agents.find((found) => found.side === side && found.playerId === playerId);
    // Whoever had to go in goal stays there, and nobody else joins him.
    const isGoalkeeper = agent?.place.position === "goalkeeper";
    if (agent && isGoalkeeper === (place.position === "goalkeeper")) agent.place = { ...place };
  }
}

export const ordersFrom = (given: TeamInstructions | undefined): TeamInstructions => ({
  ...(given ?? neutralInstructions),
});
