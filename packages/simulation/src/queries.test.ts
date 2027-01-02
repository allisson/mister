import { careerIdSchema, careerSchema, checkWorld, hiddenAttributes } from "@mister/core";
import { demoCompetition, demoDatabase, generateWorld } from "@mister/generator";
import { describe, expect, it } from "vitest";
import { careerView, clubList, clubView, playerView, startCareer } from ".";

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
    const clubs = clubList(world);
    expect(clubs).toHaveLength(20);
    expect(clubs.every(({ playable }) => playable)).toBe(true);
    for (const club of clubs) expect(clubView(career, club.id)?.squad).toHaveLength(26);
  });

  it("shows ratings from 1 to 20 and nothing hidden", () => {
    for (const playerId of Object.keys(world.players)) {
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
