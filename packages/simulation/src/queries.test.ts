import { careerIdSchema, careerSchema, checkWorld, hiddenAttributes } from "@mister/core";
import { demoCompetition, demoDatabase, generateWorld, pyramid } from "@mister/generator";
import { describe, expect, it } from "vitest";
import { careerView, clubList, clubView, firstDivisions, playerView, startCareer } from ".";

const world = generateWorld(demoDatabase.seed);
const id = careerIdSchema.parse("00000000-0000-4000-8000-000000000001");
const database = { id: demoDatabase.id, version: demoDatabase.version };
const choice = {
  manager: " Helena Prado ",
  birthDate: "1985-01-01",
  clubId: "BRA-CLUB-0001",
  seed: "k7m2",
};
const start = (change: object = {}) =>
  startCareer(
    { ...choice, ...change },
    { id, database, packs: [], competitions: [demoCompetition], world },
  );

describe("starting a career", () => {
  it("puts the manager in charge of the club, in a valid world", () => {
    const career = start();
    expect(careerSchema.parse(career)).toEqual(career);
    expect(checkWorld(career.world)).toEqual([]);
    expect(careerView(career)).toMatchObject({
      manager: "Helena Prado",
      club: { id: "BRA-CLUB-0001", city: "São Paulo" },
      revision: 0,
    });
    expect(world.people).not.toHaveProperty(career.managerId);
  });

  it.each([
    ["an empty name", { manager: " " }],
    ["a child", { birthDate: "2015-01-01" }],
    ["a date that does not exist", { birthDate: "1985-02-30" }],
    ["an unknown club", { clubId: "BRA-CLUB-9999" }],
    ["an empty seed", { seed: "" }],
  ])("refuses %s", (_, change) => {
    expect(() => start(change)).toThrow();
  });
});

describe("queries", () => {
  const career = start();
  it("lists every club and its squad", () => {
    const { clubs, divisions } = clubList(world, firstDivisions(pyramid));
    expect(clubs).toHaveLength(196);
    expect(clubs.every(({ playable }) => playable)).toBe(true);
    const sizes = divisions.map(
      ({ id, name }) => `${name} ${clubs.filter(({ divisionId }) => divisionId === id).length}`,
    );
    expect(sizes).toEqual(["Série A 20", "Série B 20", "Série C 24", "Série D 96", "Regional 36"]);
    const ofParaiba = clubs.filter(({ region }) => region.name === "Paraíba");
    expect(ofParaiba.filter(({ city }) => city === "Campina Grande")).toHaveLength(2);
    expect(ofParaiba.filter(({ city }) => city === "João Pessoa")).toHaveLength(2);
    expect(new Set(clubs.map(({ region }) => region.name)).size).toBe(27);
    for (const club of clubs) expect(clubView(career, club.id)?.squad).toHaveLength(26);
  });

  it("shows ratings from 1 to 20 and nothing hidden", () => {
    // One in ten, because each view looks for the player among all of them.
    for (const playerId of Object.keys(world.players).filter((_, index) => index % 10 === 0)) {
      const player = playerView(career, playerId);
      const values = player?.attributes.flatMap(({ values }) => values.map(([, value]) => value));
      expect(values?.every((value) => value >= 1 && value <= 20)).toBe(true);
      const text = JSON.stringify(player);
      for (const name of [...hiddenAttributes, "hidden"]) expect(text).not.toContain(`"${name}"`);
    }
    expect(JSON.stringify(clubView(career, "BRA-CLUB-0001"))).not.toContain("potential");
  });

  it("shows goalkeeping only for goalkeepers", () => {
    const groups = (playerId: string) =>
      playerView(career, playerId)?.attributes.map(({ group }) => group);
    expect(groups("BRA-PERSON-00001")).toContain("goalkeeping");
    expect(groups("BRA-PERSON-00026")).toEqual(["technical", "mental", "physical"]);
  });

  it("finds nothing for an unknown ID", () => {
    expect(playerView(career, "constructor")).toBeNull();
    expect(clubView(career, "constructor")).toBeNull();
  });
});
