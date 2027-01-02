import {
  type Attribute,
  benchLimit,
  type Career,
  createTactic,
  type EntityId,
  type Lineup,
  type Plan,
  type Player,
  type Position,
  planSchema,
  positionOf,
  type Role,
  roles,
  type SetPiece,
  setPieces,
  type Tactic,
  type TacticSlot,
  type Takers,
  traitsOf,
} from "@mister/core";
import { type MatchTeam, type Place, pickPlayers, sortLineup } from "@mister/match-engine";
import { defineCommand } from "./processor";

type PersonId = EntityId<"person">;

export const takerAttributes = {
  penalty: "penalties",
  freeKick: "freeKicks",
  leftCorner: "corners",
  rightCorner: "corners",
} as const satisfies Record<SetPiece, Attribute>;
const takersPerPiece = 3;

/** What a slot of a tactic means to the match engine. */
export const placeOf = (slot: TacticSlot, index: number): Place => ({
  position: positionOf(slot, index),
  x: slot.x,
  y: slot.y,
  role: slot.role,
  traits: traitsOf(slot),
  attacking: slot.attacking,
  defending: slot.defending,
  slot: index,
});

const best = (players: readonly Player[], attribute: Attribute) =>
  [...players].sort((a, b) => b.attributes[attribute] - a.attributes[attribute]);

/**
 * Who the assistant would play. Slots stay empty only when the squad is too small. The ones in
 * `chosen` already have a player, who is not in `squad`.
 */
export function suggestLineup(
  squad: readonly Player[],
  { slots }: Tactic,
  chosen: readonly (PersonId | null)[] = [],
): Lineup {
  const open = slots.map(placeOf).filter((_, slot) => !chosen[slot]);
  const picked = pickPlayers(squad, open);
  const { bench } = picked;
  const starters = slots.map((_, slot) =>
    chosen[slot] ? undefined : picked.starters[open.findIndex((place) => place.slot === slot)],
  );
  const outfield = starters.slice(1).flatMap((player) => player ?? []);
  const takers = Object.fromEntries(
    setPieces.map((piece) => [
      piece,
      best(outfield, takerAttributes[piece])
        .slice(0, takersPerPiece)
        .map(({ personId }) => personId),
    ]),
  ) as Takers;
  return {
    starters: starters.map((player, slot) => player?.personId ?? chosen[slot] ?? null),
    bench: bench.map(({ personId }) => personId),
    captainId:
      best(
        starters.flatMap((player) => player ?? []),
        "leadership",
      )[0]?.personId ?? null,
    takers,
  };
}

/** The players of the team in charge. */
export const squadOf = ({ world, teamId }: Pick<Career, "world" | "teamId">): Player[] =>
  (teamId ? (world.teams[teamId]?.squad ?? []) : []).flatMap((id) => world.players[id] ?? []);

/** What a team starts with: the tactic every team used before there were others. */
export function firstPlan(career: Pick<Career, "world" | "teamId">, name: string): Plan {
  const tactic = createTactic(name);
  return {
    tactics: [tactic],
    current: 0,
    lineup: suggestLineup(squadOf(career), tactic),
    assistantSubstitutes: true,
  };
}

export const tacticInUse = ({ tactics, current }: Plan): Tactic => tactics[current] as Tactic;

/** Why a lineup cannot play. Later phases add injuries and quotas. */
export type LineupProblem =
  | { reason: "noKeeper" }
  | { reason: "missing"; count: number }
  | { reason: "benchFull"; count: number; limit: number }
  | { reason: "notInSquad"; id: PersonId }
  | { reason: "suspended"; id: PersonId }
  | { reason: "unregistered"; id: PersonId };

export function lineupProblems(
  { starters, bench }: Lineup,
  squad: ReadonlySet<string>,
  suspended: ReadonlySet<string> = new Set(),
  unregistered: ReadonlySet<string> = new Set(),
): LineupProblem[] {
  const [keeper, ...others] = starters;
  const chosen = starters.filter((id) => id !== null);
  const problems: LineupProblem[] = [];
  // A squad with too few players goes on with the ones it has.
  const hasSpare = [...squad].some(
    (id) => !suspended.has(id) && !unregistered.has(id) && !chosen.some((other) => other === id),
  );
  if (!keeper && (hasSpare || chosen.length > 0)) problems.push({ reason: "noKeeper" });
  if (others.includes(null) && hasSpare) problems.push({ reason: "missing", count: chosen.length });
  if (bench.length > benchLimit) {
    problems.push({ reason: "benchFull", count: bench.length, limit: benchLimit });
  }
  for (const id of [...chosen, ...bench]) {
    if (!squad.has(id)) problems.push({ reason: "notInSquad", id });
    else if (suspended.has(id)) problems.push({ reason: "suspended", id });
    else if (unregistered.has(id)) problems.push({ reason: "unregistered", id });
  }
  return problems;
}

/** The team of the manager, ready for the match engine. */
export function teamFrom(plan: Plan, squad: readonly Player[]): MatchTeam {
  const { lineup, assistantSubstitutes } = plan;
  const { slots, instructions } = tacticInUse(plan);
  const places = slots.flatMap((slot, index) => {
    const playerId = lineup.starters[index];
    return playerId ? [{ ...placeOf(slot, index), playerId }] : [];
  });
  return {
    players: [...squad],
    lineup: sortLineup(places),
    bench: [...lineup.bench],
    automaticSubstitutions: assistantSubstitutes,
    instructions,
    ...(lineup.captainId && { captainId: lineup.captainId }),
    takers: lineup.takers,
  };
}

/** The plan without whoever left the squad. The same one when everybody is still there. */
export function withoutStrangers({
  world,
  teamId,
  plan,
}: Pick<Career, "world" | "teamId" | "plan">): Plan {
  const squad = new Set<string>(teamId ? world.teams[teamId]?.squad : []);
  const { starters, bench, captainId, takers } = plan.lineup;
  const isHere = (id: PersonId | null): id is PersonId => id !== null && squad.has(id);
  const named = [...starters, ...bench, captainId, ...Object.values(takers).flat()];
  if (named.every((id) => id === null || isHere(id))) return plan;
  const lineup: Lineup = {
    starters: starters.map((id) => (isHere(id) ? id : null)),
    bench: bench.filter(isHere),
    captainId: isHere(captainId) ? captainId : null,
    takers: Object.fromEntries(
      setPieces.map((piece) => [piece, takers[piece].filter(isHere)]),
    ) as Takers,
  };
  return { ...plan, lineup };
}

/** Takes the whole plan, because every change on the screen can touch several parts of it. */
export const setPlan = defineCommand({
  payload: planSchema,
  execute(career, plan) {
    if (!career.teamId) return { error: { reason: "noTeam" } };
    const squad = new Set(squadOf(career).map(({ personId }) => personId));
    const { starters, bench, captainId, takers } = plan.lineup;
    const named = [...starters, ...bench, captainId, ...Object.values(takers).flat()];
    if (named.some((id) => id !== null && !squad.has(id))) {
      return { error: { reason: "notInSquad", field: "payload.lineup" } };
    }
    return { plan, changes: [{ entity: "plan", id: career.teamId }] };
  },
});

export type Familiarity = "natural" | "adapted" | "makeshift";
export const familiarity = (rating: number): Familiarity =>
  rating >= 1700 ? "natural" : rating >= 1300 ? "adapted" : "makeshift";

export type Proficiency = "high" | "fair" | "low";
function proficiency(player: Player, role: Role): Proficiency | undefined {
  const { attributes } = roles[role];
  if (attributes.length === 0) return undefined;
  const total = attributes.reduce((sum, name) => sum + player.attributes[name], 0);
  const level = total / attributes.length;
  return level >= 1350 ? "high" : level >= 1150 ? "fair" : "low";
}

/** What the tactics screen needs to know about a player. */
export interface PlanPlayer {
  id: PersonId;
  name: string;
  /** Best first. Without one, the player never played there. */
  positions: { position: Position; level: Familiarity }[];
  proficiency: Partial<Record<Role, Proficiency>>;
  /** From 0 to 100. */
  fitness: number;
  isSuspended: boolean;
  /** Came too recently, or already played for two clubs this season. */
  isUnregistered: boolean;
  /** From 1 to 20. */
  leadership: number;
}

export interface PlanView {
  plan: Plan;
  squad: PlanPlayer[];
  problems: LineupProblem[];
}

const roleNames = Object.keys(roles) as Role[];

/** `suspended` and `unregistered` are the ones who miss the next match. */
export function planView(
  career: Career,
  suspended: ReadonlySet<string> = new Set(),
  unregistered: ReadonlySet<string> = new Set(),
): PlanView {
  const players = squadOf(career);
  const squad = players.map((player): PlanPlayer => {
    const positions = (Object.entries(player.positions) as [Position, number][])
      .sort(([, a], [, b]) => b - a)
      .map(([position, rating]) => ({ position, level: familiarity(rating) }));
    return {
      id: player.personId,
      name: career.world.people[player.personId]?.name ?? player.personId,
      positions,
      fitness: Math.round(player.fitness / 100),
      isSuspended: suspended.has(player.personId),
      isUnregistered: unregistered.has(player.personId),
      leadership: Math.round(player.attributes.leadership / 100),
      proficiency: Object.fromEntries(
        roleNames.flatMap((role) => {
          const level = proficiency(player, role);
          return level ? [[role, level]] : [];
        }),
      ),
    };
  });
  const ids = new Set<string>(squad.map(({ id }) => id));
  const problems = lineupProblems(career.plan.lineup, ids, suspended, unregistered);
  return { plan: career.plan, squad, problems };
}
