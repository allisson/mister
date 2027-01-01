// @vitest-environment node
import { entityIdSchemas, worldSchema } from "@mister/core";
import { demoDatabase, generateWorld } from "@mister/generator";
import { describe, expect, it } from "vitest";
import { type Composition, composeWorld, type Pack, readPack } from ".";
import { jsonFile, testManifest } from "./testing";

const { id, version, seed } = demoDatabase;
const base = { id, version, world: generateWorld(seed) };
const before = JSON.stringify(base.world);

async function pack(packId: string, data: object = {}, manifest: object = {}): Promise<Pack> {
  const result = await readPack(
    jsonFile({ manifest: { ...testManifest, id: packId, ...manifest }, ...data }),
  );
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.pack;
}

function accepted(composition: Composition) {
  if (!composition.ok) throw new Error(JSON.stringify(composition.problems));
  return composition;
}
const problemsOf = (composition: Composition) => (composition.ok ? [] : composition.problems);

const club = entityIdSchemas.club.parse("BRA-CLUB-0001");
const team = entityIdSchemas.team.parse("BRA-TEAM-0001");
const person = (number: number) =>
  entityIdSchemas.person.parse(`BRA-PERSON-${String(number).padStart(5, "0")}`);
const contract = (number: number) => `BRA-CONTRACT-${String(number).padStart(5, "0")}`;
const squad = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, index) => person(first + index));

const contractOf = (personId: string, clubId: string = club) => ({
  personId,
  clubId,
  start: "2027-01-01",
  end: "2028-12-31",
  monthlyWage: { amount: 100_000, currency: "BRL" },
});

describe("composeWorld", () => {
  it("updates only the supplied fields and leaves the base untouched", async () => {
    const result = accepted(
      composeWorld(base, [
        await pack("a", {
          clubs: [{ id: club, name: "Novo Nome", rivalIds: [], facilities: { training: 2000 } }],
          players: [{ id: person(1), name: "Fulano", attributes: { passing: 100 } }],
        }),
      ]),
    );
    const old = base.world.clubs[club];
    expect(result.world.clubs[club]).toEqual({
      ...old,
      name: "Novo Nome",
      rivalIds: [],
      facilities: { ...old?.facilities, training: 2000 },
    });
    expect(result.world.people[person(1)]?.name).toBe("Fulano");
    expect(result.world.players[person(1)]?.attributes).toEqual({
      ...base.world.players[person(1)]?.attributes,
      passing: 100,
    });
    expect(result.changes).toEqual([
      {
        collection: "clubs",
        id: club,
        kind: "updated",
        fields: ["name", "rivalIds", "facilities"],
      },
      { collection: "people", id: person(1), kind: "updated", fields: ["name"] },
      { collection: "players", id: person(1), kind: "updated", fields: ["attributes"] },
    ]);
    expect(result.packs).toEqual([{ id: "a", version: "1.0.0" }]);
    expect(JSON.stringify(base.world)).toBe(before);
  });

  it("gives the base when there are no packs", () => {
    expect(accepted(composeWorld(base, []))).toMatchObject({ world: base.world, changes: [] });
  });

  it("lets the last pack win and shows the conflict", async () => {
    const named = (packId: string, name: string) => pack(packId, { clubs: [{ id: club, name }] });
    const [a, b, same] = [await named("a", "A"), await named("b", "B"), await named("c", "B")];
    const result = accepted(composeWorld(base, [a, b, same]));
    expect(result.world.clubs[club]?.name).toBe("B");
    expect(result.conflicts).toEqual([
      {
        collection: "clubs",
        id: club,
        field: "name",
        lost: { packId: "a", value: "A" },
        won: { packId: "b", value: "B" },
      },
    ]);
    expect(accepted(composeWorld(base, [b, a])).world.clubs[club]?.name).toBe("A");
  });

  it("applies dependencies first", async () => {
    const needsB = { dependencies: [{ id: "b", version: "1.2.0" }] };
    const a = await pack("a", { clubs: [{ id: club, name: "A" }] }, needsB);
    const b = (version: string) => pack("b", { clubs: [{ id: club, name: "B" }] }, { version });
    const result = accepted(composeWorld(base, [a, await b("1.10.0")]));
    expect(result.packs.map((entry) => entry.id)).toEqual(["b", "a"]);
    expect(result.world.clubs[club]?.name).toBe("A");

    expect(problemsOf(composeWorld(base, [a]))).toEqual([
      { reason: "missingDependency", packId: "a", value: "b" },
    ]);
    expect(problemsOf(composeWorld(base, [a, await b("1.1.9")]))).toEqual([
      { reason: "oldDependency", packId: "a", value: "b 1.2.0" },
    ]);
  });

  it("refuses cycles, another base and the same pack twice", async () => {
    const needs = (dependency: string) => ({
      dependencies: [{ id: dependency, version: "1.0.0" }],
    });
    const a = await pack("a", {}, needs("b"));
    const b = await pack("b", {}, needs("a"));
    expect(problemsOf(composeWorld(base, [a, b]))).toEqual([
      { reason: "dependencyCycle", packId: "a" },
    ]);
    const other = await pack("c", {}, { baseId: "other" });
    expect(problemsOf(composeWorld(base, [other, other]))).toEqual([
      { reason: "wrongBase", packId: "c", value: "other" },
      { reason: "repeatedPack", packId: "c" },
      { reason: "wrongBase", packId: "c", value: "other" },
    ]);
  });

  it("requires a complete record for a new ID and an existing target for references", async () => {
    const incomplete = await pack("a", { stadiums: [{ id: "NEW", name: "Novo", capacity: 1 }] });
    expect(problemsOf(composeWorld(base, [incomplete]))).toEqual([
      {
        reason: "missingField",
        packId: "a",
        collection: "stadiums",
        id: "NEW",
        field: "cityId",
      },
    ]);
    const broken = await pack("a", { clubs: [{ id: club, stadiumId: "NOWHERE" }] });
    expect(problemsOf(composeWorld(base, [broken]))).toEqual([
      {
        reason: "missingReference",
        packId: "a",
        collection: "clubs",
        id: club,
        field: "stadiumId",
        value: "NOWHERE",
      },
    ]);
  });

  it("names the field that is missing from a new player", async () => {
    const problems = problemsOf(
      composeWorld(base, [await pack("a", { players: [{ id: "NEW", name: "Novo" }] })]),
    );
    expect(problems).toContainEqual({
      reason: "missingField",
      packId: "a",
      collection: "players",
      id: "NEW",
      field: "birthDate",
    });
  });

  it("refuses a time zone that the simulation does not know", async () => {
    const [city = ""] = Object.keys(base.world.cities);
    const move = (timeZone: string) => pack("a", { cities: [{ id: city, timeZone }] });
    expect(problemsOf(composeWorld(base, [await move("Europe/Lisbon")]))).toEqual([
      {
        reason: "unknownTimeZone",
        packId: "a",
        collection: "cities",
        id: city,
        field: "timeZone",
        value: "Europe/Lisbon",
      },
    ]);
    expect(composeWorld(base, [await move("America/Noronha")]).ok).toBe(true);
  });

  it("refuses a contract that ends before it starts", async () => {
    const late = await pack("a", { contracts: [{ id: contract(1), end: "2020-01-01" }] });
    expect(problemsOf(composeWorld(base, [late]))).toMatchObject([
      { reason: "invalidValue", collection: "contracts", id: contract(1), field: "end" },
    ]);
  });
});

describe("replaceRoster", () => {
  it("ends the contract of whoever leaves and accepts newcomers with a contract", async () => {
    const { id: _, ...known } = {
      ...base.world.people[person(1)],
      ...base.world.players[person(1)],
    };
    const { personId: __, ...player } = known;
    const result = accepted(
      composeWorld(base, [
        await pack("a", {
          players: [{ ...player, id: "NEW-1", name: "Novato" }],
          contracts: [{ id: "NEW-K1", ...contractOf("NEW-1") }],
          replaceRoster: [{ teamId: team, squad: [...squad(2, 26), "NEW-1"] }],
        }),
      ]),
    );
    expect(result.world.teams[team]?.squad).toEqual([...squad(2, 26), "NEW-1"]);
    expect(Object.keys(result.world.contracts)).not.toContain(contract(1));
    expect(Object.keys(result.world.people)).toContain(person(1));
    expect(result.changes).toContainEqual({
      collection: "contracts",
      id: contract(1),
      kind: "removed",
      fields: [],
    });
    expect(worldSchema.safeParse(result.world).success).toBe(true);
  });

  it("moves a player between two clubs in one operation", async () => {
    const moved = person(27);
    const result = accepted(
      composeWorld(base, [
        await pack("a", {
          contracts: [{ id: contract(27), clubId: club }],
          replaceRoster: [
            { teamId: team, squad: [...squad(1, 26), moved] },
            { teamId: "BRA-TEAM-0002", squad: squad(28, 52) },
          ],
        }),
      ]),
    );
    expect(result.world.teams[team]?.squad).toContain(moved);
    expect(Object.values(result.world.contracts).filter((c) => c.personId === moved)).toMatchObject(
      [{ clubId: club }],
    );
  });

  it.each<[string, object, object]>([
    [
      "a player who stays in another squad, and names that team",
      { replaceRoster: [{ teamId: team, squad: [person(27)] }] },
      { reason: "repeatedPlayer", value: person(27), id: "BRA-TEAM-0002", otherId: team },
    ],
    [
      "a player without a contract",
      {
        replaceRoster: [
          { teamId: team, squad: [...squad(1, 26), person(27)] },
          { teamId: "BRA-TEAM-0002", squad: squad(28, 52) },
        ],
      },
      { reason: "missingContract", id: team, field: "squad", value: person(27) },
    ],
    [
      "a second contract",
      { contracts: [{ id: "NEW-K1", ...contractOf(person(1)) }] },
      { reason: "repeatedContract", id: "NEW-K1", value: person(1) },
    ],
    [
      "a contract for someone the same pack leaves out",
      {
        contracts: [{ id: contract(1), clubId: club }],
        replaceRoster: [{ teamId: team, squad: squad(2, 26) }],
      },
      { reason: "contractWithoutTeam", id: contract(1), value: person(1) },
    ],
    [
      "a squad changed without replaceRoster",
      { teams: [{ id: team, squad: squad(1, 20) }] },
      { reason: "useReplaceRoster", id: team, field: "squad" },
    ],
    [
      "a team that does not exist",
      { replaceRoster: [{ teamId: "NOWHERE", squad: [] }] },
      { reason: "missingReference", collection: "replaceRoster", value: "NOWHERE" },
    ],
  ])("refuses %s", async (_, data, problem) => {
    expect(problemsOf(composeWorld(base, [await pack("a", data)]))).toMatchObject([
      { packId: "a", ...problem },
    ]);
  });

  it("shows two packs that replace the same squad as a conflict", async () => {
    const roster = (packId: string, last: number) =>
      pack(packId, { replaceRoster: [{ teamId: team, squad: squad(1, last) }] });
    const result = accepted(composeWorld(base, [await roster("a", 20), await roster("b", 24)]));
    expect(result.world.teams[team]?.squad).toHaveLength(24);
    expect(result.conflicts).toMatchObject([{ collection: "teams", id: team, field: "squad" }]);
    expect(Object.values(result.world.contracts).filter((c) => c.clubId === club)).toHaveLength(24);
  });
});
