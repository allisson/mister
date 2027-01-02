import { createTactic, type Plan, positionOf } from "@mister/core";
import { demoDatabase, generateWorld } from "@mister/generator";
import { firstPlan, type PlanPlayer, planView } from "@mister/simulation";
import { describe, expect, it } from "vitest";
import {
  addTactic,
  changeFormation,
  changeSlot,
  countMisplaced,
  moveSlot,
  type PersonId,
  putInSlot,
  removeTactic,
  swapOutside,
  tacticOf,
} from "./moves";

const world = generateWorld(demoDatabase.seed);
const team = Object.values(world.teams)[0];
if (!team) throw new Error("No team");
const plan = firstPlan({ world, teamId: team.id }, "Padrão");
type Seen = Parameters<typeof planView>[0];
const { squad } = planView({ world, teamId: team.id, plan } as Seen);
const players = new Map<PersonId, PlanPlayer>(squad.map((player) => [player.id, player]));
const everyone = ({ lineup }: Plan) => [...lineup.starters, ...lineup.bench].sort();
const at = (ids: readonly (PersonId | null)[], index: number) => ids[index] as PersonId;

describe("moving players", () => {
  const { lineup } = plan;
  const outside = squad.map(({ id }) => id).filter((id) => !everyone(plan).includes(id));

  it("swaps two starters", () => {
    const next = putInSlot(lineup, 2, at(lineup.starters, 9), players);
    expect(next.starters[2]).toBe(lineup.starters[9]);
    expect(next.starters[9]).toBe(lineup.starters[2]);
    expect(next.bench).toEqual(lineup.bench);
  });

  it("gives the seat on the bench to who leaves the team", () => {
    const next = putInSlot(lineup, 9, at(lineup.bench, 3), players);
    expect(next.starters[9]).toBe(lineup.bench[3]);
    expect(next.bench[3]).toBe(lineup.starters[9]);
    expect(next.bench).toHaveLength(12);
  });

  it("fills an empty slot from the bench", () => {
    const open = { ...lineup, starters: lineup.starters.map((id, i) => (i === 9 ? null : id)) };
    const next = putInSlot(open, 9, at(lineup.bench, 3), players);
    expect(next.starters).not.toContain(null);
    expect(next.bench).toHaveLength(11);
  });

  it("only swaps people out of the team when one of them is on the bench", () => {
    const [spare] = outside;
    if (!spare) throw new Error("Nobody is out");
    expect(swapOutside(lineup, at(lineup.bench, 0), at(lineup.bench, 1))).toBeUndefined();
    const next = swapOutside(lineup, spare, at(lineup.bench, 1));
    expect(next?.bench[1]).toBe(spare);
  });

  it("finds another captain and drops takers who leave the team", () => {
    const { captainId, starters, bench } = lineup;
    const slot = starters.indexOf(captainId);
    const next = putInSlot(lineup, slot, at(bench, 2), players);
    expect(next.captainId).not.toBe(captainId);
    expect(next.starters).toContain(next.captainId);
    expect(Object.values(next.takers).flat()).not.toContain(captainId);
  });
});

describe("changing the formation", () => {
  it.each(["4-3-3", "4-2-3-1", "3-5-2", "3-4-3", "4-1-4-1", "5-3-2"] as const)(
    "keeps the eleven and the bench in %s",
    (formation) => {
      const next = changeFormation(plan, formation, players);
      expect(everyone(next)).toEqual(everyone(plan));
      expect(next.lineup.starters).not.toContain(null);
      expect(next.lineup.starters[0]).toBe(plan.lineup.starters[0]);
      expect(tacticOf(next).formation).toBe(formation);
      // Whoever fits goes to where he fits.
      expect(countMisplaced(players, tacticOf(next), next.lineup.starters)).toBeLessThan(5);
    },
  );

  it("turns a place into another position, and drops a role it cannot have", () => {
    const winger = changeSlot(tacticOf(plan), 5, { role: "winger", traits: { runs: 1 } });
    const wing = moveSlot(winger, 5, 0.75, 0.1);
    expect(wing.slots[5]).toMatchObject({ role: "winger", traits: { runs: 1 } });
    const back = moveSlot(winger, 5, 0.25, 0.1);
    expect(positionOf(back.slots[5] as { x: number; y: number }, 5)).toBe("leftBack");
    expect(back.slots[5]).toMatchObject({ role: "standard", traits: {} });
    expect(moveSlot(winger, 0, 0.5, 0.5)).toBe(winger);
  });

  it("removes the tactic in use and goes on with another", () => {
    const two = addTactic(plan, createTactic("Outra", "3-5-2"));
    const next = removeTactic(two, players);
    expect(next.tactics.map(({ name }) => name)).toEqual(["Outra"]);
    expect(next.current).toBe(0);
    expect(everyone(next)).toEqual(everyone(plan));
  });
});
