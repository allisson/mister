import { describe, expect, it } from "vitest";
import { checkWorld, type World, worldSchema } from ".";

const brl = { amount: 0, currency: "BRL" };
const rating = 1000;

/** Two clubs, each with one player. Invalid on purpose in places, so it skips worldSchema. */
function smallWorld() {
  const club = (id: string, rival: string) => ({
    id,
    cityId: "CITY",
    stadiumId: "STADIUM",
    name: id,
    primaryColor: "#000000",
    secondaryColor: "#FFFFFF",
    rivalIds: [rival],
    supporters: 0,
    reputation: rating,
    cash: brl,
    debt: brl,
    facilities: { training: rating, academy: rating, medical: rating, scouting: rating },
  });
  const person = (id: string) => ({
    id,
    name: id,
    birthDate: "2000-01-31",
    nationalities: ["BRA"],
  });
  const contract = { personId: "P1", clubId: "C1", start: "2027-01-01", end: "2027-12-31" };
  return {
    countries: {
      BRA: {
        id: "BRA",
        name: "Brasil",
        confederation: "A",
        association: "B",
        currency: "BRL",
        timeZone: "UTC",
      },
    },
    regions: { REGION: { id: "REGION", countryId: "BRA", name: "R" } },
    cities: { CITY: { id: "CITY", regionId: "REGION", name: "C", timeZone: "UTC" } },
    stadiums: { STADIUM: { id: "STADIUM", cityId: "CITY", name: "S", capacity: 1 } },
    clubs: { C1: club("C1", "C2"), C2: club("C2", "C1") },
    teams: {
      T1: { id: "T1", clubId: "C1", category: "senior", squad: ["P1"] },
      T2: { id: "T2", clubId: "C2", category: "senior", squad: ["P2"] },
    },
    people: { P1: person("P1"), P2: person("P2") },
    players: { P1: { personId: "P1" }, P2: { personId: "P2" } },
    contracts: { K1: { id: "K1", ...contract, monthlyWage: brl } },
  };
}
type SmallWorld = ReturnType<typeof smallWorld>;

function check(change: (world: SmallWorld) => void) {
  const world = smallWorld();
  change(world);
  return checkWorld(world as unknown as World);
}

describe("checkWorld", () => {
  it("accepts a world whose references all exist", () => {
    expect(check(() => {})).toEqual([]);
    // Guards the fixture: apart from the shortened players, it follows the schema.
    expect(worldSchema.safeParse({ ...smallWorld(), players: {} }).success).toBe(true);
  });

  it.each<[string, string, string, (world: SmallWorld) => void]>([
    ["regions", "REGION", "countryId", (w) => (w.regions.REGION.countryId = "X")],
    ["cities", "CITY", "regionId", (w) => (w.cities.CITY.regionId = "X")],
    ["stadiums", "STADIUM", "cityId", (w) => (w.stadiums.STADIUM.cityId = "X")],
    ["clubs", "C1", "cityId", (w) => (w.clubs.C1.cityId = "X")],
    ["clubs", "C1", "stadiumId", (w) => (w.clubs.C1.stadiumId = "X")],
    ["clubs", "C1", "rivalIds", (w) => (w.clubs.C1.rivalIds = ["X"])],
    ["teams", "T1", "clubId", (w) => (w.teams.T1.clubId = "X")],
    ["teams", "T1", "squad", (w) => (w.teams.T1.squad = ["X"])],
    ["people", "P1", "nationalities", (w) => (w.people.P1.nationalities = ["X"])],
    ["contracts", "K1", "personId", (w) => (w.contracts.K1.personId = "X")],
    ["contracts", "K1", "clubId", (w) => (w.contracts.K1.clubId = "X")],
  ])("reports a missing reference in %s.%s.%s", (collection, id, field, change) => {
    expect(check(change)).toEqual([
      { collection, id, field, reason: "missingReference", value: "X" },
    ]);
  });

  it("reports a player without a person", () => {
    const problems = check((world) => Reflect.deleteProperty(world.people, "P2"));
    expect(problems).toEqual([
      {
        collection: "players",
        id: "P2",
        field: "personId",
        reason: "missingReference",
        value: "P2",
      },
    ]);
  });

  it("reports an entity stored under the ID of another", () => {
    expect(check((world) => (world.clubs.C1.id = "C2"))).toEqual([
      { collection: "clubs", id: "C1", field: "id", reason: "keyMismatch", value: "C2" },
    ]);
  });

  it("reports a player in two squads", () => {
    expect(check((world) => world.teams.T2.squad.push("P1"))).toEqual([
      {
        collection: "teams",
        id: "T2",
        field: "squad",
        reason: "repeatedPlayer",
        value: "P1",
        otherId: "T1",
      },
    ]);
  });
});
