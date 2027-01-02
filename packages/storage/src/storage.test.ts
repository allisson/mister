// @vitest-environment node
import "fake-indexeddb/auto";
import {
  type AssetId,
  type Career,
  type CareerId,
  careerIdSchema,
  type Edition,
  engineVersion,
  entityIdSchemas,
  instantSchema,
  type Regulation,
  type World,
} from "@mister/core";
import { type Asset, digest, type Pack, readPack } from "@mister/data-packs";
import { demoCompetition, demoDatabase, generateWorld } from "@mister/generator";
import { firstMarket, processCommand, withEditions } from "@mister/simulation";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testManifest, testPng, zipFile } from "../../data-packs/src/testing";
import { chooseTeam } from "../../match-engine/src";
import { createTestCareer, testCommand, testHandlers } from "../../simulation/src/scenario";
import { type CareerSession, MisterStorage, type StorageError } from ".";
import { MisterDatabase } from "./database";

const { id, version, seed } = demoDatabase;
/** The first 20 clubs of the demo database. With all of them, each test would take seconds. */
function smallWorld(): World {
  const world = generateWorld(seed);
  const clubs = Object.values(world.clubs).slice(0, 20);
  const clubIds = new Set(clubs.map(({ id }) => id));
  const teams = Object.values(world.teams).filter(({ clubId }) => clubIds.has(clubId));
  const squads = new Set(teams.flatMap(({ squad }) => squad));
  const pick = <T>(items: Record<string, T>, isKept: (item: T) => boolean) =>
    Object.fromEntries(Object.entries(items).filter(([, item]) => isKept(item)));
  return {
    ...world,
    clubs: Object.fromEntries(
      clubs.map((club) => [
        club.id,
        { ...club, rivalIds: club.rivalIds.filter((id) => clubIds.has(id)) },
      ]),
    ),
    teams: pick(world.teams, ({ clubId }) => clubIds.has(clubId)),
    people: pick(world.people, ({ id }) => squads.has(id)),
    players: pick(world.players, ({ personId }) => squads.has(personId)),
    contracts: pick(world.contracts, ({ clubId }) => clubIds.has(clubId)),
  };
}
const base = { id, version, world: smallWorld() };
const clubId = entityIdSchemas.club.parse("BRA-CLUB-0001");

let name = "";
let number = 0;
let storage: MisterStorage;
let database: MisterDatabase;
const sessions: CareerSession[] = [];

beforeEach(() => {
  name = `test-${++number}`;
  storage = new MisterStorage(name);
  database = new MisterDatabase(name);
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const session of sessions.splice(0)) await session.close();
  storage.close();
  database.close();
});

async function open(careerId: CareerId, from = storage) {
  const session = await from.openCareer(careerId);
  sessions.push(session);
  return session;
}

/** Sends accepted commands until the career reaches `revision`. */
async function play(session: CareerSession, revision: number) {
  while (session.career.revision < revision) {
    const command = testCommand(session.career, ++number, "AdvanceDays", { days: 2 });
    await session.commit(processCommand(session.career, testHandlers, command).career);
  }
}

async function newCareer(change: Partial<Career> = {}): Promise<CareerId> {
  const careerId = careerIdSchema.parse(crypto.randomUUID());
  await storage.createCareer({ ...createTestCareer(), id: careerId, ...change });
  return careerId;
}

async function readTestPack(packId: string, badge?: Uint8Array, manifest: object = {}) {
  const result = await readPack(
    zipFile({
      "manifest.json": { ...testManifest, id: packId, ...manifest },
      "clubs.json": [{ id: clubId, name: packId, ...(badge && { badge: "assets/a.png" }) }],
      ...(badge && { "assets/a.png": badge }),
    }),
  );
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result;
}

/** Everything stored, to prove that a failure changed nothing. */
async function dump(): Promise<string> {
  const tables = database.tables.map(async (table) => [table.name, await table.toArray()]);
  return JSON.stringify(await Promise.all(tables));
}

const reasonOf = (promise: Promise<unknown>) =>
  promise.then(
    () => "no error",
    (error: StorageError) => error.reason ?? error,
  );

function fillDiskAt(call: number) {
  let calls = 0;
  for (const method of ["put", "add"] as const) {
    const original = IDBObjectStore.prototype[method];
    vi.spyOn(IDBObjectStore.prototype, method).mockImplementation(function (this, ...args) {
      if (++calls >= call) throw new DOMException("Full", "QuotaExceededError");
      return original.apply(this, args);
    });
  }
}

describe("careers", () => {
  it("resumes after the last accepted command", async () => {
    const careerId = await newCareer();
    const session = await open(careerId);
    await play(session, 3);
    await session.close();
    const again = await open(careerId);
    expect(again.career).toEqual(session.career);
    expect(again).toMatchObject({ readOnly: false, rollback: undefined });
  });

  it("replays from the stored start and commands to the same career", async () => {
    const careerId = await newCareer();
    const session = await open(careerId);
    await play(session, 4);
    const [initial] = (await storage.saves(careerId)).filter(({ kind }) => kind === "initial");
    const content = await database.contents.get(initial?.id ?? "");
    let career: Career = JSON.parse(content?.json ?? "");
    for (const { command, clock } of await database.commands.toArray()) {
      expect(clock).toBe(career.clock);
      career = processCommand(career, testHandlers, JSON.parse(command)).career;
    }
    expect(career).toEqual(session.career);
  });

  it("refuses anything but the result of one accepted command", async () => {
    const session = await open(await newCareer());
    const { career } = session;
    await expect(session.commit(career)).rejects.toThrow(RangeError);
    await expect(session.commit({ ...career, revision: 1 })).rejects.toThrow(RangeError);
  });

  it("keeps careers apart, and deletes only the one requested", async () => {
    const [a, b] = [await newCareer(), await newCareer()];
    const [first, second] = [await open(a), await open(b)];
    await play(first, 2);
    await play(second, 1);
    expect(await reasonOf(storage.deleteCareer(a))).toBe("careerInUse");
    await first.close();
    await storage.deleteCareer(a);
    expect(await reasonOf(storage.openCareer(a))).toBe("notFound");
    expect((await storage.careers()).map((career) => career.id)).toEqual([b]);
    expect(await database.commands.count()).toBe(1);
    expect(await database.contents.count()).toBe(2);
    await second.close();
    expect((await open(b)).career).toEqual(second.career);
  });
});

describe("single writer", () => {
  it("opens the second session read-only until the first closes", async () => {
    const careerId = await newCareer();
    const writer = await open(careerId);
    await play(writer, 1);
    const reader = await open(careerId, new MisterStorage(name));
    expect(reader).toMatchObject({ readOnly: true, career: writer.career });
    expect(await reasonOf(play(reader, 2))).toBe("readOnly");
    expect(await reasonOf(reader.autosave())).toBe("readOnly");
    expect(await reasonOf(reader.load("any"))).toBe("notFound");
    await writer.close();
    expect((await open(careerId)).readOnly).toBe(false);
  });

  it("waits for a session that is closing, as after a reload", async () => {
    const careerId = await newCareer();
    const writer = await open(careerId);
    const next = open(careerId, new MisterStorage(name));
    await new Promise((resolve) => setTimeout(resolve, 100));
    await writer.close();
    expect((await next).readOnly).toBe(false);
  });

  it("refuses a writer whose revision is no longer the stored one", async () => {
    const careerId = await newCareer();
    const session = await open(careerId);
    await play(session, 1);
    await database.saves.update(careerId, { revision: 7 });
    const before = await dump();
    expect(await reasonOf(play(session, 2))).toBe("staleWriter");
    expect(await dump()).toBe(before);
  });
});

describe("saves", () => {
  it("keeps the three newest automatic saves and every manual one", async () => {
    const careerId = await newCareer();
    const session = await open(careerId);
    for (let revision = 1; revision <= 5; revision++) {
      await play(session, revision);
      await session.autosave();
      await session.saveAs(`Save ${revision}`);
    }
    const saves = await storage.saves(careerId);
    const revisions = (kind: string) =>
      saves
        .filter((save) => save.kind === kind)
        .map((save) => save.revision)
        .sort();
    expect(revisions("auto")).toEqual([3, 4, 5]);
    expect(revisions("manual")).toEqual([1, 2, 3, 4, 5]);
    expect(await database.contents.count()).toBe(saves.length);
  });

  it("goes back to an older save without losing the present", async () => {
    const careerId = await newCareer();
    const session = await open(careerId);
    await play(session, 2);
    const save = await session.saveAs("Before");
    const before = session.career;
    await play(session, 4);
    const present = session.career;

    await session.load(save.id);
    expect(session.career).toEqual(before);
    await play(session, 3);
    await session.close();
    const again = await open(careerId);
    expect(again.career).toEqual(session.career);

    const auto = (await storage.saves(careerId)).find(({ kind }) => kind === "auto");
    await again.load(auto?.id ?? "");
    expect(again.career).toEqual(present);
    await play(again, 5);
    await again.close();

    // The archive carries the commands of this line only, including the part before the detour.
    const copy = await open(await storage.importCareer(await storage.exportCareer(careerId)));
    expect(copy.career).toEqual({ ...again.career, id: copy.careerId });
  });

  it("does not delete what a career needs", async () => {
    const careerId = await newCareer();
    const session = await open(careerId);
    const manual = await session.saveAs("Mine");
    for (const save of await storage.saves(careerId)) {
      const reason = await reasonOf(storage.deleteSave(save.id));
      expect(reason).toBe(save.id === manual.id ? "no error" : "notFound");
    }
    expect(await storage.saves(careerId)).toHaveLength(2);
  });
});

describe("recovery", () => {
  it("returns to the newest valid save, says so and keeps the damaged one", async () => {
    const careerId = await newCareer();
    const session = await open(careerId);
    await play(session, 2);
    await session.autosave();
    const expected = session.career;
    await play(session, 4);
    await session.close();
    await database.contents.put({ id: careerId, json: '{"schemaVersion":1,' });

    const recovered = await open(careerId);
    expect(recovered.career).toEqual(expected);
    expect(recovered.rollback).toMatchObject({ lostRevision: 4, revision: 2 });
    await play(recovered, 3);
    await recovered.close();
    expect((await open(careerId)).rollback).toBeUndefined();
    const damaged = (await storage.saves(careerId)).find(({ kind }) => kind === "damaged");
    expect(await database.contents.get(damaged?.id ?? "")).toMatchObject({
      json: '{"schemaVersion":1,',
    });
  });

  it("prefers a save from the current line over a newer one that the user left", async () => {
    const careerId = await newCareer();
    const session = await open(careerId);
    await play(session, 1);
    const save = await session.saveAs("Before");
    await play(session, 5);
    await session.load(save.id);
    await play(session, 2);
    await session.close();
    await database.contents.put({ id: careerId, json: "" });
    expect((await open(careerId)).career.revision).toBe(1);
  });

  it("reports a career with no valid save, and deletes nothing", async () => {
    const careerId = await newCareer();
    await database.contents.toCollection().modify({ json: "{}" });
    const before = await dump();
    expect(await reasonOf(storage.openCareer(careerId))).toBe("damaged");
    expect(await dump()).toBe(before);
  });

  // A commit writes the command, the career and its description, in this order.
  it.each([1, 2, 3])("keeps the previous revision when space ends at write %i", async (call) => {
    const careerId = await newCareer();
    const session = await open(careerId);
    await play(session, 1);
    const { career } = session;
    const before = await dump();
    fillDiskAt(call);
    expect(await reasonOf(play(session, 2))).toBe("storageFull");
    expect(session.career).toBe(career);
    // Exporting still works, which is how the user frees space without losing the career.
    expect((await storage.exportCareer(careerId)).size).toBeGreaterThan(0);
    vi.restoreAllMocks();
    expect(await dump()).toBe(before);
    await play(session, 2);
  });
});

describe("migration", () => {
  // Version 1 had no queue or messages, version 2 no competitions or editions, 3 no plan, 4 no match, 5 no
  // stages, and 6 no market.
  const old = ({
    queue,
    messages,
    competitions,
    editions,
    plan,
    match,
    market,
    ...career
  }: Career) => JSON.stringify({ ...career, schemaVersion: 1, engineVersion: 1 });
  const second = ({ competitions, editions, plan, match, market, ...career }: Career) =>
    JSON.stringify({ ...career, schemaVersion: 2, engineVersion: 1 });

  /** An edition as it was before version 6, with its only stage taken for granted. */
  const withoutStages = ({ stages, matches, final, ...edition }: Edition) => ({
    ...edition,
    matches: matches.map(({ stageId, ...match }) => match),
    ...(final && {
      final: {
        championId: final.championId,
        standings: stages[0]?.order?.[0]?.map((clubId) => ({ clubId, points: 1 })),
      },
    }),
  });

  const oneStage = ({ stages, lots }: Edition) =>
    stages.map((stage) => ({ ...stage, groups: [lots] }));

  it("promotes a migrated copy and keeps the original", async () => {
    const clock = instantSchema.parse(Date.parse("2027-01-01T09:00-03:00"));
    const careerId = await newCareer({ clock });
    const career = { ...createTestCareer(), id: careerId, clock };
    const notice = { type: "leagueNotHeld", personIds: [], read: false };
    await database.contents.put({ id: careerId, json: old(career) });
    const session = await open(careerId);
    const at = (date: string) => Date.parse(`${date}T09:00-03:00`);
    const migrated = {
      ...career,
      nextEntityNumber: 7,
      market: firstMarket(career.world, true),
      queue: [
        { id: 1, at: at("2027-12-01"), type: "contractsEnding" },
        { id: 2, at: at("2027-12-31"), type: "contractsRenewed" },
        { id: 3, at: at("2028-01-01"), type: "newYear" },
        { id: 4, at: at("2027-07-01"), type: "contractsHalfway" },
        { id: 5, at: at("2027-01-02"), type: "market" },
      ],
      // This world has no clubs.
      messages: [{ id: 6, at: clock, ...notice }],
      competitions: [demoCompetition],
    };
    expect(session.career).toEqual(migrated);
    expect(session.rollback).toBeUndefined();
    await session.close();
    expect((await open(careerId)).career).toEqual(migrated);
    const original = (await storage.saves(careerId)).find(({ kind }) => kind === "outdated");
    expect((await database.contents.get(original?.id ?? ""))?.json).toBe(old(career));
  });

  it.each([
    ["2027-03-12", 1],
    ["2027-03-15", 0],
  ])("a career on %s joins %i edition of its year", async (date, count) => {
    const clock = instantSchema.parse(Date.parse(`${date}T09:00-03:00`));
    const world = base.world;
    const careerId = await newCareer({ clock, world });
    const career = { ...createTestCareer(), id: careerId, clock, world };
    await database.contents.put({ id: careerId, json: second(career) });
    const session = await open(careerId);
    expect(session.career).toMatchObject({ schemaVersion: 7, engineVersion, messages: [] });
    expect(session.career.editions).toHaveLength(count);
    expect(session.career.queue.map(({ type }) => type)).toEqual([
      ...(count ? ["matches"] : []),
      "contractsEnding",
      "contractsRenewed",
      "newYear",
      "contractsHalfway",
      "market",
    ]);
    expect(session.career.editions.every(({ matches }) => !matches[0]?.score)).toBe(true);
    const original = (await storage.saves(careerId)).find(({ kind }) => kind === "outdated");
    expect((await database.contents.get(original?.id ?? ""))?.json).toBe(second(career));
  });

  it("gives a career without tactics the team that was being picked for it", async () => {
    const { world } = base;
    const team = Object.values(world.teams)[0];
    if (!team) throw new Error("No team");
    const careerId = await newCareer({ world });
    const {
      plan: _,
      match: __,
      market: ___,
      ...career
    } = { ...createTestCareer(), id: careerId, world, teamId: team.id };
    const json = JSON.stringify({ ...career, schemaVersion: 3 });
    await database.contents.put({ id: careerId, json });
    const { plan } = (await open(careerId)).career;
    const picked = chooseTeam(team.squad.flatMap((id) => world.players[id] ?? []));
    expect(plan.tactics.map(({ formation }) => formation)).toEqual(["4-4-2"]);
    expect(new Set(plan.lineup.starters)).toEqual(
      new Set(picked.lineup.map(({ playerId }) => playerId)),
    );
    expect(plan.lineup.bench).toEqual(picked.bench);
    expect(plan.assistantSubstitutes).toBe(true);
  });

  it("gives a season in progress the next match of the manager, and keeps the old scores", async () => {
    const { world } = base;
    const team = Object.values(world.teams)[0];
    if (!team) throw new Error("No team");
    const clock = instantSchema.parse(Date.parse("2027-04-01T09:00-03:00"));
    const careerId = await newCareer({ world });
    const begun = withEditions({
      ...createTestCareer(),
      id: careerId,
      clock: instantSchema.parse(Date.parse("2027-01-01T09:00-03:00")),
      world,
      teamId: team.id,
      competitions: [demoCompetition],
    });
    const edition = begun.editions[0];
    if (!edition) throw new Error("No edition");
    const ruleless = ({ cautionLimit, forfeitGoals, ...rules }: Regulation) => rules;
    const { match: _, market: __, ...career } = begun;
    const matches = edition.matches.map((match) =>
      match.kickoff < clock ? { ...match, score: { home: 2, away: 1 } } : match,
    );
    const json = JSON.stringify({
      ...career,
      schemaVersion: 4,
      engineVersion: 2,
      clock,
      queue: begun.queue.filter(({ type }) => type !== "kickoff"),
      messages: Array.from({ length: 230 }, (_, index) => ({
        id: 1000 + index,
        at: clock,
        type: "newYear",
        personIds: [],
        read: true,
      })),
      competitions: [
        { ...demoCompetition, regulations: demoCompetition.regulations.map(ruleless) },
      ],
      editions: [
        {
          ...withoutStages({ ...edition, players: {}, matches }),
          regulation: ruleless(edition.regulation),
          players: undefined,
        },
      ],
    });
    await database.contents.put({ id: careerId, json });
    const session = await open(careerId);
    expect(session.career).toMatchObject({ schemaVersion: 7, engineVersion, match: null });
    expect(session.career.editions).toEqual([{ ...edition, matches, stages: oneStage(edition) }]);
    expect(session.career.competitions).toEqual([demoCompetition]);
    expect(session.career.messages).toHaveLength(200);
    const next = matches.find(
      ({ score, homeId, awayId }) => !score && [homeId, awayId].includes(team.clubId),
    );
    const kickoffs = session.career.queue.filter(({ type }) => type === "kickoff");
    expect(kickoffs.map(({ at }) => at)).toEqual([next?.kickoff]);
  });

  it("gives the seasons of a league their only stage, and keeps the league", async () => {
    const { world } = base;
    const careerId = await newCareer({ world });
    const clock = instantSchema.parse(Date.parse("2027-01-01T09:00-03:00"));
    const begun = withEditions({
      ...createTestCareer(),
      id: careerId,
      clock,
      world,
      competitions: [demoCompetition],
    });
    const [open2027] = begun.editions;
    if (!open2027) throw new Error("No edition");
    const order = [open2027.lots.toReversed()];
    const closed: Edition = {
      ...open2027,
      id: entityIdSchemas.edition.parse("career:DEMO-LIGA-2026"),
      season: 2026,
      stages: open2027.stages.map((stage) => ({ ...stage, order })),
      matches: open2027.matches.map((match) => ({ ...match, score: { home: 1, away: 0 } })),
      final: { championId: order[0]?.[0] as never },
    };
    const career = { ...begun, editions: [closed, open2027] };
    const json = JSON.stringify({
      ...career,
      market: undefined,
      schemaVersion: 5,
      editions: career.editions.map(withoutStages),
    });
    await database.contents.put({ id: careerId, json });
    const editions = career.editions.map((found) => ({ ...found, stages: oneStage(found) }));
    const migrated = (await open(careerId)).career;
    expect(migrated).toMatchObject({ editions });
    expect(migrated.queue.slice(0, career.queue.length)).toEqual(career.queue);
    expect(migrated.competitions).toEqual(career.competitions);
  });

  it("gives an older career the market, with the assistant renewing contracts as before", async () => {
    const { world } = base;
    const careerId = await newCareer({ world });
    const { market, ...career } = { ...createTestCareer(), id: careerId, world };
    const queue = [
      { id: 1, at: career.clock + 1000, type: "contractsEnding" },
      { id: 2, at: career.clock + 2000, type: "newYear" },
      { id: 3, at: career.clock + 3000, type: "contractsRenewed" },
    ];
    const json = JSON.stringify({ ...career, queue, nextEntityNumber: 4, schemaVersion: 6 });
    await database.contents.put({ id: careerId, json });
    const migrated = (await open(careerId)).career;
    expect(migrated.queue.slice(0, 3)).toEqual(queue);
    expect(migrated.queue.slice(3).map(({ id, type }) => [id, type])).toEqual([
      [4, "contractsHalfway"],
      [5, "market"],
    ]);
    expect(migrated.nextEntityNumber).toBe(6);
    expect(migrated.market).toMatchObject({ deals: [], assistantRenews: true });
    // 15% above what the club pays now.
    const paid = Object.values(world.contracts)
      .filter((contract) => contract.clubId === clubId)
      .reduce((total, { monthlyWage }) => total + monthlyWage.amount, 0);
    expect(migrated.market.wageCeilings[clubId]?.amount).toBe(Math.round(paid * 1.15));
    expect(migrated.world).toEqual(world);
  });

  it("goes back to the original and exports it, migrating a copy again", async () => {
    const careerId = await newCareer();
    const career = { ...createTestCareer(), id: careerId };
    await database.contents.put({ id: careerId, json: old(career) });
    const session = await open(careerId);
    const migrated = session.career;
    await play(session, 2);
    const original = (await storage.saves(careerId)).find(({ kind }) => kind === "outdated");
    const file = await storage.exportCareer(careerId, original?.id);
    await session.load(original?.id ?? "");
    expect(session.career).toEqual(migrated);
    expect((await database.contents.get(original?.id ?? ""))?.json).toBe(old(career));
    const imported = await storage.importCareer(file);
    expect((await open(imported)).career).toEqual({ ...migrated, id: imported });
  });

  it("does not touch the career when the migration gives an invalid one", async () => {
    const careerId = await newCareer();
    await database.contents.toCollection().modify({ json: old(createTestCareer()) });
    const before = await dump();
    const broken = new MisterStorage(name, {
      current: 7,
      migrations: Object.fromEntries([1, 2, 3, 4, 5, 6].map((step) => [step, (career) => career])),
    });
    expect(await reasonOf(broken.openCareer(careerId))).toBe("damaged");
    expect(await dump()).toBe(before);
  });

  it.each([
    ["schemaVersion", 8],
    ["engineVersion", engineVersion + 1],
  ])("refuses a newer %s, without rollback", async (field, version) => {
    const careerId = await newCareer();
    const json = JSON.stringify({ ...createTestCareer(), id: careerId, [field]: version });
    await database.contents.put({ id: careerId, json });
    const before = await dump();
    expect(await reasonOf(storage.openCareer(careerId))).toBe("newerVersion");
    expect(await dump()).toBe(before);
  });
});

describe("packs", () => {
  it("installs, reorders and removes packs, and deletes unused images", async () => {
    const a = await readTestPack("a", testPng(1, 1));
    const b = await readTestPack("b", testPng(2, 2));
    await storage.setPacks(base, [a.pack], a.assets);
    await storage.setPacks(base, [a.pack, b.pack], b.assets);
    expect((await storage.packs()).map(({ manifest }) => manifest.id)).toEqual(["a", "b"]);
    await storage.setPacks(base, [b.pack, a.pack]);
    expect((await storage.packs()).map(({ manifest }) => manifest.id)).toEqual(["b", "a"]);
    await storage.setPacks(base, [b.pack]);
    expect(await database.assets.toCollection().primaryKeys()).toEqual([...b.assets.keys()]);
  });

  it("changes nothing when the packs do not work together", async () => {
    const a = await readTestPack("a", testPng());
    const b = await readTestPack("b", undefined, { dependencies: [{ id: "a", version: "1.0.0" }] });
    await storage.setPacks(base, [a.pack, b.pack], a.assets);
    const before = await dump();
    expect(await storage.setPacks(base, [b.pack])).toEqual({
      ok: false,
      problems: [{ reason: "missingDependency", packId: "b", value: "a" }],
    });
    const invalid = { ...b.pack, clubs: [{ id: clubId, cityId: "NOWHERE" }] } as unknown as Pack;
    expect(await storage.setPacks(base, [a.pack, invalid])).toMatchObject({ ok: false });
    const c = await readTestPack("c", testPng(3, 3));
    expect(await reasonOf(storage.setPacks(base, [a.pack, c.pack]))).toBe("missingAsset");
    fillDiskAt(3);
    expect(await reasonOf(storage.setPacks(base, [a.pack, c.pack], c.assets))).toBe("storageFull");
    vi.restoreAllMocks();
    expect(await dump()).toBe(before);
  });
});

describe("archives", () => {
  it("refuses a career whose manager has a team that does not exist", async () => {
    const careerId = await newCareer({ teamId: entityIdSchemas.team.parse("NOWHERE") });
    const file = await storage.exportCareer(careerId);
    expect(await reasonOf(storage.importCareer(file))).toBe("invalidArchive");
  });

  let careerId: CareerId;
  let session: CareerSession;
  let assets: Map<AssetId, Asset>;

  beforeEach(async () => {
    const a = await readTestPack("a", testPng());
    assets = a.assets;
    const composition = await storage.setPacks(base, [a.pack], assets);
    if (!composition.ok) throw new Error("Invalid pack");
    const { world, packs } = composition;
    careerId = await newCareer({ world, packs, database: { id, version } });
    session = await open(careerId);
    await play(session, 3);
  });

  it("opens in a clean profile with images and squads, as a new career", async () => {
    const clean = new MisterStorage(`${name}-clean`);
    const file = await storage.exportCareer(careerId);
    const copy = await open(await clean.importCareer(file), clean);
    expect(copy.careerId).not.toBe(careerId);
    expect(copy.career).toEqual({ ...session.career, id: copy.careerId });
    const badge = copy.career.world.clubs[clubId]?.badge as AssetId;
    expect(await clean.asset(badge)).toEqual(assets.get(badge));
    expect(await clean.packs()).toEqual([]);
    await play(copy, 4);
    // A second import does not replace the first.
    expect(await clean.importCareer(file)).not.toBe(copy.careerId);
    expect(await clean.careers()).toHaveLength(2);
    clean.close();
  });

  it("keeps the images of a career after its pack is removed", async () => {
    await storage.setPacks(base, []);
    const badge = session.career.world.clubs[clubId]?.badge as AssetId;
    expect(await storage.asset(badge)).toBeDefined();
    await session.close();
    await storage.deleteCareer(careerId);
    expect(await storage.asset(badge)).toBeUndefined();
  });

  it("exports an older save with only the commands that led to it", async () => {
    const save = await session.saveAs("Old");
    await play(session, 5);
    const copyId = await storage.importCareer(await storage.exportCareer(careerId, save.id));
    expect((await open(copyId)).career.revision).toBe(3);
    expect(await database.commands.where({ careerId: copyId }).count()).toBe(3);
    const other = await newCareer();
    expect(await reasonOf(storage.exportCareer(other, save.id))).toBe("notFound");
  });

  async function change(edit: (files: Record<string, Uint8Array>) => void, rehash = true) {
    const file = await storage.exportCareer(careerId);
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
    edit(files);
    if (rehash) {
      const { "manifest.json": manifest, ...others } = files;
      const hashes: Record<string, string> = {};
      for (const [file, bytes] of Object.entries(others)) {
        hashes[file] = await digest(new Uint8Array(bytes));
      }
      const data = { ...JSON.parse(strFromU8(manifest as Uint8Array)), files: hashes };
      files["manifest.json"] = strToU8(JSON.stringify(data));
    }
    return new Blob([zipSync(files)]);
  }
  const edit =
    (name: string, update: (data: never) => unknown) => (files: Record<string, Uint8Array>) => {
      const data = JSON.parse(strFromU8(files[name] as Uint8Array)) as never;
      files[name] = strToU8(JSON.stringify(update(data) ?? data));
    };
  const removeAsset = (files: Record<string, Uint8Array>) => {
    for (const file of Object.keys(files)) if (file.startsWith("assets/")) delete files[file];
  };

  it.each<[string, string, (files: Record<string, Uint8Array>) => void, boolean]>([
    [
      "a file that does not match its hash",
      "invalidArchive",
      edit("career.json", (career: Career) => ({ ...career, seed: "other" })),
      false,
    ],
    ["a listed file that is missing", "invalidArchive", removeAsset, false],
    [
      "a file that is not listed",
      "invalidArchive",
      (f) => (f[`assets/${"0".repeat(64)}`] = testPng()),
      false,
    ],
    ["an image that is missing", "missingAsset", removeAsset, true],
    [
      "an image that is not one",
      "invalidArchive",
      (f) => (f[`assets/${"0".repeat(64)}`] = strToU8("x")),
      true,
    ],
    ["a file that does not belong", "invalidArchive", (f) => (f["run.js"] = strToU8("x")), true],
    ["a missing career", "invalidArchive", (f) => delete f["career.json"], true],
    [
      "an invalid career",
      "damaged",
      edit("career.json", (c: Career) => ({ ...c, clock: "now" })),
      true,
    ],
    [
      "a career from a newer version",
      "newerVersion",
      edit("career.json", (c: Career) => ({ ...c, schemaVersion: 8 })),
      true,
    ],
    [
      "a broken reference",
      "invalidArchive",
      edit("career.json", (c: Career) => ({ ...c, world: { ...c.world, cities: {} } })),
      true,
    ],
    [
      "an edition with a club that does not exist",
      "invalidArchive",
      edit("career.json", (c: Career) => {
        const { editions } = withEditions({ ...c, competitions: [demoCompetition] });
        return { ...c, editions: editions.map((edition) => ({ ...edition, lots: ["NOWHERE"] })) };
      }),
      true,
    ],
    [
      "missing commands",
      "invalidArchive",
      edit("commands.json", (c: unknown[]) => c.slice(1)),
      true,
    ],
  ])("refuses %s", async (_, reason, update, rehash) => {
    const file = await change(update, rehash);
    const before = await dump();
    expect(await reasonOf(storage.importCareer(file))).toBe(reason);
    expect(await dump()).toBe(before);
  });

  it("refuses a newer archive, a truncated one and another kind of file", async () => {
    const newer = await change(
      edit("manifest.json", (manifest: object) => ({ ...manifest, formatVersion: 2 })),
      false,
    );
    expect(await reasonOf(storage.importCareer(newer))).toBe("newerVersion");
    const file = await storage.exportCareer(careerId);
    expect(await reasonOf(storage.importCareer(file.slice(0, file.size / 2)))).toBe(
      "invalidArchive",
    );
    expect(await reasonOf(storage.importCareer(new Blob(["x"])))).toBe("invalidArchive");
  });

  it("imports nothing when space ends", async () => {
    const file = await storage.exportCareer(careerId);
    const before = await dump();
    fillDiskAt(5);
    expect(await reasonOf(storage.importCareer(file))).toBe("storageFull");
    vi.restoreAllMocks();
    expect(await dump()).toBe(before);
  });
});
