import {
  checkWorld,
  createRandomState,
  databaseIdSchema,
  type Player,
  type Position,
  playerAbility,
  type Team,
} from "@mister/core";
import { describe, expect, it } from "vitest";
import { demoDatabase, generateWorld } from ".";

const world = generateWorld(demoDatabase.seed);
const clubs = Object.values(world.clubs);
const teams = Object.values(world.teams);
const players = Object.values(world.players);

function squadOf(team: Team): Player[] {
  return team.squad.map((id) => world.players[id] as Player);
}

function mainPosition(player: Player): Position {
  const [best] = Object.entries(player.positions).sort(([, a], [, b]) => b - a);
  return best?.[0] as Position;
}

function ability(player: Player): number {
  return playerAbility(player.attributes, mainPosition(player));
}

function age(player: Player): number {
  const birthDate = world.people[player.personId]?.birthDate as string;
  return 2027 - Number(birthDate.slice(0, 4)) - (birthDate.endsWith("-01-01") ? 0 : 1);
}

function average(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

/** Position counts of the formations in the specification, without the goalkeeper. */
const formations: Record<string, Partial<Record<Position, number>>> = {
  "4-4-2": {
    rightBack: 1,
    centerBack: 2,
    leftBack: 1,
    rightMidfield: 1,
    centralMidfield: 2,
    leftMidfield: 1,
    striker: 2,
  },
  "4-3-3": {
    rightBack: 1,
    centerBack: 2,
    leftBack: 1,
    defensiveMidfield: 1,
    centralMidfield: 2,
    rightWing: 1,
    leftWing: 1,
    striker: 1,
  },
  "4-2-3-1": {
    rightBack: 1,
    centerBack: 2,
    leftBack: 1,
    defensiveMidfield: 2,
    rightWing: 1,
    attackingMidfield: 1,
    leftWing: 1,
    striker: 1,
  },
  "3-5-2": {
    centerBack: 3,
    rightMidfield: 1,
    defensiveMidfield: 1,
    centralMidfield: 2,
    leftMidfield: 1,
    striker: 2,
  },
  "3-4-3": {
    centerBack: 3,
    rightMidfield: 1,
    centralMidfield: 2,
    leftMidfield: 1,
    rightWing: 1,
    leftWing: 1,
    striker: 1,
  },
  "4-1-4-1": {
    rightBack: 1,
    centerBack: 2,
    leftBack: 1,
    defensiveMidfield: 1,
    rightMidfield: 1,
    centralMidfield: 2,
    leftMidfield: 1,
    striker: 1,
  },
  "5-3-2": {
    rightBack: 1,
    centerBack: 3,
    leftBack: 1,
    centralMidfield: 3,
    striker: 2,
  },
};

describe("generateWorld", () => {
  it("has 196 clubs, each with its own stadium and one senior team", () => {
    expect(clubs).toHaveLength(196);
    expect(new Set(clubs.map((club) => club.name)).size).toBe(196);
    expect(new Set(clubs.map((club) => club.stadiumId)).size).toBe(196);
    expect(teams.map((team) => [team.clubId, team.category])).toEqual(
      clubs.map((club) => [club.id, "senior"]),
    );
  });

  it("has no broken reference or repeated player", () => {
    expect(checkWorld(world)).toEqual([]);
  });

  it("uses only IDs that packs can refer to", () => {
    const ids = Object.values(world).flatMap((collection) => Object.keys(collection));
    expect(ids.filter((id) => !databaseIdSchema.safeParse(id).success)).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length - players.length); // A player shares the person's ID.
  });

  it("makes every rivalry mutual", () => {
    for (const club of clubs) {
      for (const rival of club.rivalIds) {
        expect(rival).not.toBe(club.id);
        expect(world.clubs[rival]?.rivalIds).toContain(club.id);
      }
    }
  });

  it("gives every player a name of their own, and a contract to all but 200", () => {
    expect(players).toHaveLength(5296);
    expect(new Set(Object.values(world.people).map((person) => person.name)).size).toBe(5296);
    const contracts = Object.values(world.contracts).map((c) => `${c.personId} ${c.clubId}`);
    const expected = teams.flatMap((team) => team.squad.map((id) => `${id} ${team.clubId}`));
    expect(contracts.sort()).toEqual(expected.sort());
  });

  it("gives ages from 17 to 38, most of them from 22 to 30", () => {
    const ages = players.map(age);
    expect(Math.min(...ages)).toBeGreaterThanOrEqual(17);
    expect(Math.max(...ages)).toBeLessThanOrEqual(38);
    expect(ages.filter((value) => value >= 22 && value <= 30).length).toBeGreaterThan(
      players.length / 2,
    );
  });

  it("keeps potential at or above ability, with more room for the young", () => {
    const room = (player: Player) => player.hidden.potential - ability(player);
    expect(Math.min(...players.map(room))).toBeGreaterThanOrEqual(0);
    const young = players.filter((player) => age(player) <= 21);
    expect(average(young.map(room))).toBeGreaterThan(150);
    expect(average(players.filter((player) => age(player) > 28).map(room))).toBe(0);
  });

  it("makes players at their peak better than teenagers", () => {
    const level = (from: number, to: number) =>
      average(players.filter((p) => age(p) >= from && age(p) <= to).map(ability));
    expect(level(25, 29)).toBeGreaterThan(level(17, 20) + 50);
  });

  it("makes clubs with a higher reputation stronger, by about 3 points from top to bottom", () => {
    // The first division, which has the 20 strongest or nearly so.
    const levels = clubs
      .slice(0, 20)
      .sort((a, b) => b.reputation - a.reputation)
      .map((club) => {
        const team = teams.find(({ clubId }) => clubId === club.id) as Team;
        return average(squadOf(team).map(ability));
      });
    const [favorites, strong, medium, weak] = [
      average(levels.slice(0, 4)),
      average(levels.slice(4, 10)),
      average(levels.slice(10, 16)),
      average(levels.slice(16)),
    ] as [number, number, number, number];
    expect(favorites).toBeGreaterThan(strong + 50);
    expect(strong).toBeGreaterThan(medium + 50);
    expect(medium).toBeGreaterThan(weak + 50);
    expect(favorites - weak).toBeGreaterThan(250);
    expect(favorites - weak).toBeLessThan(350);
  });

  it("makes each division weaker than the one above it", () => {
    const level = (from: number, to: number) =>
      average(teams.slice(from, to).map((team) => average(squadOf(team).map(ability))));
    const levels = [level(0, 20), level(20, 40), level(40, 64), level(64, 160), level(160, 196)];
    for (const [index, value] of levels.slice(1).entries()) {
      expect(value).toBeLessThan((levels[index] as number) - 30);
    }
  });

  it("gives outfield players little goalkeeping skill", () => {
    const outfield = players.filter((player) => !player.positions.goalkeeper);
    expect(Math.max(...outfield.map((player) => player.attributes.reflexes))).toBeLessThan(500);
  });
});

describe("playable squads", () => {
  it.each(Object.entries(formations))("every club can field a %s and a bench", (_, formation) => {
    expect(Object.values(formation).reduce((total, count) => total + count, 0)).toBe(10);
    const lineup: [string, number][] = Object.entries({ goalkeeper: 1, ...formation });
    for (const team of teams) {
      const bench = squadOf(team).map(mainPosition);
      for (const [position, count] of lineup) {
        for (let i = 0; i < count; i++) {
          const index = bench.indexOf(position as Position);
          expect(index, `${team.id} lacks a ${position}`).toBeGreaterThanOrEqual(0);
          bench.splice(index, 1);
        }
      }
      expect(bench.length).toBeGreaterThanOrEqual(12);
      expect(bench).toContain("goalkeeper");
    }
  });
});

describe("reproduction", () => {
  it("gives the same world for the same seed", () => {
    expect(JSON.stringify(generateWorld(demoDatabase.seed))).toBe(JSON.stringify(world));
  });

  it("gives other players but the same IDs for another seed", () => {
    const other = generateWorld("another seed");
    expect(other.people).not.toEqual(world.people);
    expect(Object.keys(other.people)).toEqual(Object.keys(world.people));
    expect(checkWorld(other)).toEqual([]);
  });

  // If this fails on purpose, raise demoDatabase.version and update both values.
  it("still gives the world of the published version", () => {
    const fingerprint = createRandomState(JSON.stringify(world), "fingerprint");
    expect([demoDatabase.version, fingerprint]).toEqual([
      "1.2.0",
      [1631402568, 3922427451, 1908254013, 3732981556],
    ]);
  });
});
