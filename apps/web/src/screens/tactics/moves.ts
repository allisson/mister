import {
  canPlayRole,
  type EntityId,
  type FormationName,
  type Lineup,
  type Plan,
  type Position,
  positionOf,
  setPieces,
  slotsOf,
  type Tactic,
  type TacticSlot,
} from "@mister/core";
import type { PlanPlayer } from "@mister/simulation";

export type PersonId = EntityId<"person">;
export type Players = ReadonlyMap<PersonId, PlanPlayer>;

/** What the manager picked first: a slot of the formation or a player out of it. */
export type Picked = { slot: number } | { id: PersonId };

export const tacticOf = ({ tactics, current }: Plan): Tactic => tactics[current] as Tactic;

/** From 3, where the player is at home, to 0, where he never played. */
export function comfort(player: PlanPlayer | undefined, position: Position): 0 | 1 | 2 | 3 {
  const level = player?.positions.find((found) => found.position === position)?.level;
  return level === "natural" ? 3 : level === "adapted" ? 2 : level === "makeshift" ? 1 : 0;
}

export const isMisplaced = (
  players: Players,
  tactic: Tactic,
  starters: Lineup["starters"],
  slot: number,
) => {
  const id = starters[slot];
  const place = tactic.slots[slot];
  return !!id && !!place && comfort(players.get(id), positionOf(place, slot)) < 2;
};
export const countMisplaced = (players: Players, tactic: Tactic, starters: Lineup["starters"]) =>
  starters.filter((_, slot) => isMisplaced(players, tactic, starters, slot)).length;

/** Only who starts can be the captain or take set pieces. */
function tidy(lineup: Lineup, players: Players): Lineup {
  const starters = lineup.starters.filter((id) => id !== null);
  const leaders = [...starters].sort(
    (a, b) => (players.get(b)?.leadership ?? 0) - (players.get(a)?.leadership ?? 0),
  );
  const isHere = lineup.captainId && starters.includes(lineup.captainId);
  return {
    ...lineup,
    captainId: isHere ? lineup.captainId : (leaders[0] ?? null),
    takers: Object.fromEntries(
      setPieces.map((piece) => [piece, lineup.takers[piece].filter((id) => starters.includes(id))]),
    ) as Lineup["takers"],
  };
}

/** Puts a player in a slot. Whoever was there goes to where the player came from. */
export function putInSlot(lineup: Lineup, slot: number, id: PersonId, players: Players): Lineup {
  const starters = [...lineup.starters];
  let bench = [...lineup.bench];
  const before = starters[slot] ?? null;
  const from = starters.indexOf(id);
  const seat = bench.indexOf(id);
  if (from >= 0) starters[from] = before;
  else if (seat >= 0) bench = bench.flatMap((other) => (other === id ? (before ?? []) : other));
  else if (before) bench.push(before);
  starters[slot] = id;
  return tidy({ ...lineup, starters, bench }, players);
}

/** Changes two players who do not start, or sends one of them to the bench. */
export function swapOutside(lineup: Lineup, a: PersonId, b: PersonId): Lineup | undefined {
  const isIn = (id: PersonId) => lineup.bench.includes(id);
  if (isIn(a) === isIn(b)) return undefined;
  const [out, next] = isIn(a) ? [a, b] : [b, a];
  return { ...lineup, bench: lineup.bench.map((id) => (id === out ? next : id)) };
}

/** Takes a player to the bench or off it. */
export const toggleBench = (lineup: Lineup, id: PersonId): Lineup => ({
  ...lineup,
  bench: lineup.bench.includes(id)
    ? lineup.bench.filter((other) => other !== id)
    : [...lineup.bench, id],
});

/** Gives each player the slot of the new formation that is closest to what he was doing. */
export function rearrange(
  starters: Lineup["starters"],
  before: readonly TacticSlot[],
  after: readonly TacticSlot[],
  players: Players,
): Lineup["starters"] {
  const pairs = starters.flatMap((id, from) => {
    const old = before[from];
    if (!id || !old || from === 0) return [];
    return after.slice(1).map((next, index) => {
      const slot = index + 1;
      const away = Math.abs(next.x - old.x) + Math.abs(next.y - old.y);
      const ease = comfort(players.get(id), positionOf(next, slot));
      return { id, slot, cost: away + (3 - ease) * 0.35 };
    });
  });
  pairs.sort((a, b) => a.cost - b.cost);
  const result: Lineup["starters"] = after.map(() => null);
  result[0] = starters[0] ?? null;
  for (const { id, slot } of pairs) {
    if (result[slot] === null && !result.includes(id)) result[slot] = id;
  }
  return result;
}

export const withTactic = (plan: Plan, tactic: Tactic): Plan => ({
  ...plan,
  tactics: plan.tactics.map((other, index) => (index === plan.current ? tactic : other)),
});

export function changeFormation(plan: Plan, formation: FormationName, players: Players): Plan {
  const tactic = tacticOf(plan);
  const slots = slotsOf(formation);
  const starters = rearrange(plan.lineup.starters, tactic.slots, slots, players);
  return {
    ...withTactic(plan, { ...tactic, formation, slots }),
    lineup: { ...plan.lineup, starters },
  };
}

/** Puts another tactic in use, with the same players. */
export function chooseTactic(plan: Plan, current: number, players: Players): Plan {
  const next = plan.tactics[current];
  if (!next) return plan;
  const starters = rearrange(plan.lineup.starters, tacticOf(plan).slots, next.slots, players);
  return { ...plan, current, lineup: { ...plan.lineup, starters } };
}

export function addTactic(plan: Plan, tactic: Tactic): Plan {
  return { ...plan, tactics: [...plan.tactics, tactic] };
}

export function removeTactic(plan: Plan, players: Players): Plan {
  const { current } = plan;
  const next = chooseTactic(plan, current === 0 ? 1 : 0, players);
  return { ...next, tactics: plan.tactics.filter((_, index) => index !== current), current: 0 };
}

export const changeSlot = (tactic: Tactic, slot: number, change: Partial<TacticSlot>): Tactic => ({
  ...tactic,
  slots: tactic.slots.map((place, index) => (index === slot ? { ...place, ...change } : place)),
});

const within = (value: number, min: number, max: number) =>
  Math.round(Math.min(max, Math.max(min, value)) * 1000) / 1000;

/** The goalkeeper does not move. A role that the new position cannot have goes back to standard. */
export function moveSlot(tactic: Tactic, slot: number, x: number, y: number): Tactic {
  const place = tactic.slots[slot];
  if (!place || slot === 0) return tactic;
  const to = { x: within(x, 0.12, 0.9), y: within(y, 0, 1) };
  const canKeep = canPlayRole(place.role, positionOf(to, slot));
  return changeSlot(tactic, slot, {
    ...to,
    ...(canKeep ? {} : { role: "standard" as const, traits: {} }),
  });
}

/** Whether the manager moved any place of the formation. */
export const isAdjusted = ({ formation, slots }: Tactic) =>
  slotsOf(formation).some(({ x, y }, index) => slots[index]?.x !== x || slots[index]?.y !== y);
