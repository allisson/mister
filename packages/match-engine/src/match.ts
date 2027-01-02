import { type Attribute, createRandomState, nextFraction, type Player } from "@mister/core";
import {
  type Agent,
  type Decision,
  type MatchEvent,
  type MatchInput,
  type MatchState,
  matchInputSchema,
  matchStateSchema,
  type PersonId,
  type Place,
  type Side,
  stepMs,
  stepsPerSecond,
} from "./model";
import { ordersFrom } from "./tactics";

/** A match being played. `state` changes in place, and everything else derives from `input`. */
export interface Match {
  readonly input: MatchInput;
  readonly state: MatchState;
  readonly players: ReadonlyMap<PersonId, Player>;
  /** Events that `advanceMatch` has not returned yet. */
  events: MatchEvent[];
  /** Receives every decision on the ball. Listening does not change the match. */
  onDecision?: (decision: Decision) => void;
}

export const goalWidth = 7.32;
export const goalHeight = 2.44;
export const sides: readonly Side[] = ["home", "away"];
export const other = (side: Side): Side => (side === "home" ? "away" : "home");
export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
export const distance = (ax: number, ay: number, bx: number, by: number) =>
  Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));

export const random = (match: Match) => nextFraction(match.state.random);
/** Close to a normal distribution with a deviation of 1, without the functions ADR 0001 bans. */
export const noise = (match: Match) =>
  (random(match) + random(match) + random(match) + random(match) - 2) * 1.73;

export function createAgent(match: Match, side: Side, playerId: PersonId, place: Place): Agent {
  const player = match.players.get(playerId) as Player;
  const { consistency } = player.hidden;
  const luck = nextFraction(match.state.random) + nextFraction(match.state.random) - 1;
  const day = luck * 0.11 * (1 - consistency / 2500);
  const morale = (player.morale / 10_000 - 0.5) * 0.06;
  const home = side === "home" ? match.input.homeAdvantage * 0.06 : 0;
  const agent: Agent = {
    playerId,
    side,
    place,
    x: match.input.pitch.length / 2,
    y: 0,
    vx: 0,
    vy: 0,
    faceX: 1,
    faceY: 0,
    intent: "shape",
    targetX: 0,
    targetY: 0,
    effort: 0,
    energy: player.fitness / 10_000,
    speed: 0,
    burst: 0,
    drain: 0,
    form: 1 + day + morale + home,
    wait: 0,
    run: 0,
    booked: false,
    injured: false,
  };
  refreshLegs(match, agent);
  return agent;
}

const indexPlayers = ({ home, away }: MatchInput) =>
  new Map([...home.players, ...away.players].map((player) => [player.personId, player]));

export function createMatch(given: MatchInput): Match {
  const input = matchInputSchema.parse(given);
  const randomState = createRandomState(input.seed, `match:${input.id}`);
  const state: MatchState = {
    random: randomState,
    phase: "interval",
    period: "firstHalf",
    clock: 0,
    sequence: 0,
    score: { home: 0, away: 0 },
    firstKickOff: nextFraction(randomState) < 0.5 ? "home" : "away",
    homeDirection: nextFraction(randomState) < 0.5 ? 1 : -1,
    lostSeconds: 0,
    addedMinutes: null,
    agents: [],
    bench: { home: [...input.home.bench], away: [...input.away.bench] },
    orders: {
      home: ordersFrom(input.home.instructions),
      away: ordersFrom(input.away.instructions),
    },
    automatic: {
      home: input.home.automaticSubstitutions,
      away: input.away.automaticSubstitutions,
    },
    won: null,
    substitutions: {
      used: { home: 0, away: 0 },
      windows: { home: 0, away: 0 },
      opened: { home: false, away: false },
      asked: [],
    },
    ball: {
      x: input.pitch.length / 2,
      y: input.pitch.width / 2,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      ownerId: null,
      held: false,
      lastId: null,
      lastSide: "home",
      passerId: null,
      shooterId: null,
      kick: null,
    },
    restart: null,
    advantage: null,
    cards: [],
    shootout: null,
  };
  const match: Match = { input, state, players: indexPlayers(input), events: [] };
  for (const side of sides) {
    for (const { playerId, ...place } of input[side].lineup) {
      state.agents.push(createAgent(match, side, playerId, place));
    }
  }
  return match;
}

/** Goes on from a saved state, which is left unchanged. */
export function resumeMatch(given: MatchInput, state: unknown): Match {
  const input = matchInputSchema.parse(given);
  return {
    input,
    state: matchStateSchema.parse(state),
    players: indexPlayers(input),
    events: [],
  };
}

type Detail<T> = T extends MatchEvent ? Omit<T, "sequence" | "period" | "time"> : never;

export function emit(match: Match, detail: Detail<MatchEvent>) {
  const { state } = match;
  match.events.push({
    sequence: ++state.sequence,
    period: state.period,
    time: state.clock * stepMs,
    ...detail,
  } as MatchEvent);
}

export const actor = ({ side, playerId, x, y }: Agent) => ({ side, playerId, x, y });

export function findAgent(match: Match, id: PersonId | null): Agent | undefined {
  return id === null ? undefined : match.state.agents.find((agent) => agent.playerId === id);
}

export const isKeeper = (agent: Agent) => agent.place.position === "goalkeeper";

/** 1 when the side attacks towards growing `x`. */
export const direction = ({ state }: Match, side: Side) =>
  side === "home" ? state.homeDirection : -state.homeDirection;

/**
 * Meters from the goal line of `side`, and back. Together with `across` it turns the pitch so that
 * the side attacks forward, with its left at 0.
 */
export const forward = (match: Match, side: Side, x: number) =>
  direction(match, side) > 0 ? x : match.input.pitch.length - x;
export const across = (match: Match, side: Side, y: number) =>
  direction(match, side) > 0 ? y : match.input.pitch.width - y;

/** Where play is or, in a stoppage, where it goes on: the ball can still be rolling away. */
export const playSpot = ({ state }: Match) => state.restart ?? state.ball;

/** The goal that `side` attacks. */
export const goalX = (match: Match, side: Side) =>
  direction(match, side) > 0 ? match.input.pitch.length : 0;

export function inBox(match: Match, defending: Side, x: number, y: number): boolean {
  return forward(match, defending, x) <= 16.5 && Math.abs(y - match.input.pitch.width / 2) <= 20.16;
}

const physical = new Set<Attribute>(["acceleration", "pace", "strength", "agility", "jumping"]);

/** An attribute from 0 to about 1.1, with the day, the tiredness and the tension of the moment. */
export function skill(match: Match, agent: Agent, attribute: Attribute): number {
  const player = match.players.get(agent.playerId) as Player;
  // Flatter than the attribute, so that the weaker team of a league still has a chance.
  const rating = 0.1 + (0.83 * (player.attributes[attribute] - 100)) / 1900;
  const tired = physical.has(attribute) ? 0.75 + 0.25 * agent.energy : 0.88 + 0.12 * agent.energy;
  return (
    rating * agent.form * tired * (isTense(match) ? nerve(player) * lead(match, agent.side) : 1)
  );
}

export const hidden = (match: Match, agent: Agent, name: keyof Player["hidden"]) =>
  ((match.players.get(agent.playerId) as Player).hidden[name] - 100) / 1900;

const nerve = (player: Player) => 0.88 + 0.12 * (player.hidden.pressureHandling / 2000);

/** A captain on the pitch steadies the team in those moments, or unsettles it. */
function lead({ input, state, players }: Match, side: Side): number {
  const { captainId } = input[side];
  const captain = captainId && players.get(captainId);
  if (!captain || !state.agents.some(({ playerId }) => playerId === captainId)) return 1;
  return 1 + ((captain.attributes.leadership - 1000) / 1000) * 0.03;
}

/** Penalties and the last minutes of a close match. */
function isTense({ state, input }: Match): boolean {
  if (state.period === "shootout" || state.restart?.kind === "penalty") return true;
  if (state.period === "firstHalf" || Math.abs(state.score.home - state.score.away) > 1) {
    return false;
  }
  return state.clock > (input.rules.halfMinutes - 10) * 60 * stepsPerSecond;
}

/** Sets what the legs of a player can do now. It changes too slowly to work out at every step. */
export function refreshLegs(match: Match, agent: Agent) {
  agent.speed = 6.4 + 2.9 * skill(match, agent, "pace");
  agent.burst = 3.6 + 3.4 * skill(match, agent, "acceleration");
  const { tempo, pressing } = match.state.orders[agent.side];
  const haste = 1 + 0.05 * tempo + 0.22 * pressing;
  agent.drain = (0.05 / (0.65 + 0.7 * skill(match, agent, "stamina"))) * haste;
}

/** How closely opponents surround a point, from 0 to 1. */
export function pressure(match: Match, side: Side, x: number, y: number): number {
  let total = 0;
  for (const agent of match.state.agents) {
    if (agent.side === side) continue;
    const near = 1 - distance(agent.x, agent.y, x, y) / 4;
    if (near > 0) total += near;
  }
  return Math.min(1, total);
}
