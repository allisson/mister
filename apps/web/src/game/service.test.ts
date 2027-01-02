// @vitest-environment node
import "fake-indexeddb/auto";
import { gameHandlers } from "@mister/simulation";
import { MisterStorage } from "@mister/storage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testManifest, testPng, zipFile } from "../../../../packages/data-packs/src/testing";
import { testHandlers } from "../../../../packages/simulation/src/scenario";
import { connect, type Game, type GameError, type Port } from "./connection";
import { serve } from "./serve";
import { GameService } from "./service";

const choice = { manager: "Ana", birthDate: "1985-01-01", clubId: "BRA-CLUB-0001", seed: "s" };
const club = { id: "BRA-CLUB-0001", name: "Um", primaryColor: "#123456" };

let name = "";
let number = 0;
const opened: (() => unknown)[] = [];

/** A page connected to its own service, as one browser tab. */
function openTab(): Game {
  const storage = new MisterStorage(name);
  const service = new GameService(storage, new Map([...testHandlers, ...gameHandlers]));
  const page = { onmessage: null, addEventListener: vi.fn() } as unknown as Port & Worker;
  const worker = { onmessage: null } as unknown as Port;
  const send = (port: Port) => (data: unknown) =>
    queueMicrotask(() => port.onmessage?.({ data: structuredClone(data) } as MessageEvent));
  page.postMessage = send(worker);
  worker.postMessage = send(page);
  serve(worker, service);
  opened.push(() => service.close().then(() => storage.close()));
  return connect(page);
}

let game: Game;
beforeEach(() => {
  name = `game-${++number}`;
  game = openTab();
});
afterEach(async () => {
  for (const close of opened.splice(0)) await close();
});

const command = (careerId: string, expectedRevision: number, days = 1) => ({
  commandId: `00000000-0000-4000-8000-${String(++number).padStart(12, "0")}`,
  careerId,
  expectedRevision,
  type: "AdvanceDays",
  payload: { days },
});

const pack = (id: string, change: object = {}, manifest: object = {}) =>
  zipFile({
    "manifest.json": { ...testManifest, id, ...manifest },
    "clubs.json": [{ ...club, ...change }],
  });

const reasonOf = (promise: Promise<unknown>) =>
  promise.then(
    () => "no error",
    (error: GameError) => error.reason,
  );

describe("the open career", () => {
  it("applies a command once, stores it and resumes after it", async () => {
    const id = await game.createCareer(choice);
    await game.openCareer(id);
    const message = command(id, 0, 3);
    const response = await game.command(message);
    expect(response).toMatchObject({ status: "accepted", revision: 1 });
    expect(await game.command(message)).toEqual(response);
    expect(await game.command(command(id, 0))).toMatchObject({
      status: "rejected",
      error: { reason: "staleRevision" },
    });
    await game.close();
    expect(await openTab().openCareer(id)).toMatchObject({ revision: 1, readOnly: false });
  });

  it("answers calls in order, even when they are sent together", async () => {
    const id = await game.createCareer(choice);
    const [, first, second, view] = await Promise.all([
      game.openCareer(id),
      game.command(command(id, 0)),
      game.command(command(id, 1)),
      game.currentCareer(),
    ]);
    expect([first.revision, second.revision, view.revision]).toEqual([1, 2, 2]);
  });

  it("opens read-only in a second tab until the first lets go", async () => {
    const id = await game.createCareer(choice);
    await game.openCareer(id);
    const second = openTab();
    expect(await second.openCareer(id)).toMatchObject({ readOnly: true });
    expect(await reasonOf(second.saveAs("x"))).toBe("readOnly");
    expect(await reasonOf(second.deleteCareer(id))).toBe("careerInUse");
    await game.close();
    expect(await second.openCareer(id)).toMatchObject({ readOnly: false });
    // The second tab waits for the first twice.
  }, 15_000);

  it("goes back to a save and keeps the present as an automatic one", async () => {
    const id = await game.createCareer(choice);
    await game.openCareer(id);
    await game.saveAs("Antes");
    await game.command(command(id, 0));
    const [save] = await game.saves();
    expect(save).toMatchObject({ kind: "manual", name: "Antes" });
    await game.loadSave(save?.id ?? "");
    expect(await game.currentCareer()).toMatchObject({ revision: 0 });
    expect((await game.saves()).map(({ kind }) => kind).sort()).toEqual([
      "auto",
      "initial",
      "manual",
    ]);
  });

  it("moves to another device through a file", async () => {
    const id = await game.createCareer(choice);
    const file = await game.exportCareer(id);
    // Chrome on Android adds ".zip" to the name of a file with the ZIP type.
    expect(file.type).toBe("application/octet-stream");
    name = `game-${++number}`;
    const other = openTab();
    await other.openCareer(await other.importCareer(file));
    expect(await other.careers()).toMatchObject([{ manager: "Ana", club: { id: club.id } }]);
    expect((await other.club(club.id))?.squad).toHaveLength(26);
  });

  it("reports calls that need a career, and files that are not one", async () => {
    expect(await reasonOf(game.clubs())).toBe("notFound");
    expect(await reasonOf(game.importCareer(new Blob(["?"])))).toBe("invalidArchive");
    expect(await game.careers()).toEqual([]);
  });
});

describe("advancing", () => {
  const advance = (careerId: string, expectedRevision: number, holidayUntil: string) => ({
    ...command(careerId, expectedRevision),
    type: "AdvanceDay",
    payload: { holidayUntil },
  });

  it("keeps an automatic save when the game stops, and only then", async () => {
    const id = await game.createCareer(choice);
    await game.openCareer(id);
    const autosaves = async () =>
      (await game.saves()).filter(({ kind }) => kind === "auto").map(({ clock }) => clock);
    await game.command(advance(id, 0, "2027-01-03"));
    expect(await autosaves()).toEqual([]);
    const last = advance(id, 1, "2027-01-03");
    await game.command(last);
    const { clock, revision } = await game.currentCareer();
    expect([new Date(clock).toISOString(), revision]).toEqual(["2027-01-03T12:00:00.000Z", 2]);
    // A retry is not another stop.
    await game.command(last);
    expect(await autosaves()).toEqual([clock]);
  });
});

describe("packs", () => {
  async function install(file: Blob) {
    const preview = await game.previewPack(file);
    if (!preview.ok) throw new Error(JSON.stringify(preview.problems));
    expect(await game.installPack()).toEqual({ ok: true, value: null });
    return preview.value;
  }
  const clubName = async () =>
    (await game.newCareerOptions()).clubs.find(({ id }) => id === club.id)?.name;

  it("previews without installing, and then changes only new careers", async () => {
    const id = await game.createCareer(choice);
    const preview = await game.previewPack(pack("um", {}, { name: "Pacote Um" }));
    expect(preview).toMatchObject({
      ok: true,
      value: {
        pack: { id: "um", name: "Pacote Um", version: "1.0.0" },
        conflicts: [],
        changes: [
          {
            name: "Um",
            kind: "updated",
            fields: [
              { field: "name", before: "Anhangabaú Futebol Clube", after: "Um" },
              { field: "primaryColor", before: "#7A1F2B", after: "#123456" },
            ],
          },
        ],
        totals: { conflicts: 0, changes: 1 },
      },
    });
    expect(await game.packs()).toEqual([]);
    await game.installPack();
    expect(await clubName()).toBe("Um");
    await game.openCareer(id);
    expect((await game.club(club.id))?.club.name).toBe("Anhangabaú Futebol Clube");
  });

  it("shows conflicts, and the order decides who wins", async () => {
    await install(pack("um"));
    const preview = await install(pack("dois", { name: "Dois" }));
    expect(preview.conflicts).toMatchObject([
      { field: "name", lost: { pack: "um", value: "Um" }, won: { pack: "dois", value: "Dois" } },
    ]);
    expect(await clubName()).toBe("Dois");
    await game.movePack("dois", -1);
    expect(await clubName()).toBe("Um");
    await game.movePack("dois", -1);
    expect((await game.packs()).map(({ id }) => id)).toEqual(["dois", "um"]);
  });

  it("updates a pack in its place and reports what it replaces", async () => {
    await install(pack("um"));
    await install(pack("dois", { name: "Dois" }));
    const preview = await install(pack("um", {}, { version: "2.0.0" }));
    expect(preview.replaces).toBe("1.0.0");
    expect((await game.packs()).map(({ id, version }) => `${id} ${version}`)).toEqual([
      "um 2.0.0",
      "dois 1.0.0",
    ]);
  });

  it("refuses a bad file and the removal of a pack that another needs", async () => {
    expect(await game.previewPack(new Blob(["{"]))).toMatchObject({
      ok: false,
      problems: [{ reason: "invalidJson" }],
    });
    expect(await reasonOf(game.installPack())).toBe("notFound");
    await install(pack("um"));
    const dependencies = [{ id: "um", version: "1.0.0" }];
    await install(pack("dois", { name: "Dois" }, { dependencies }));
    expect(await game.removePack("um")).toMatchObject({
      ok: false,
      problems: [{ reason: "missingDependency", packId: "dois" }],
    });
    expect(await game.packs()).toHaveLength(2);
  });

  it("never previews the values of hidden attributes", async () => {
    const preview = await install(
      zipFile({
        "manifest.json": { ...testManifest, id: "um" },
        "players.json": [{ id: "BRA-PERSON-00001", hidden: { potential: 1999 } }],
      }),
    );
    expect(preview.changes).toMatchObject([
      { name: "Wallace Aquino", fields: [{ field: "hidden" }] },
    ]);
    expect(JSON.stringify(preview)).not.toMatch(/1999|potential/);
  });

  it("keeps the images a career needs after its pack is gone", async () => {
    await install(
      zipFile({
        "manifest.json": { ...testManifest, id: "um" },
        "clubs.json": [{ ...club, badge: "assets/a.png" }],
        "assets/a.png": testPng(),
      }),
    );
    await game.openCareer(await game.createCareer(choice));
    await game.removePack("um");
    const badge = (await game.club(club.id))?.club.badge;
    expect(badge && (await game.image(badge))?.type).toBe("image/png");
  });
});

describe("an exhibition match", () => {
  it("is played to the end and leaves the career as it was", async () => {
    const id = await game.createCareer(choice);
    await game.openCareer(id);
    const before = await (await game.exportCareer(id)).bytes();
    const asked = { opponentId: "BRA-CLUB-0002", venue: "away", seed: "exhibition" } as const;
    const teams = await game.startExhibition(asked);
    expect([teams.home.club.id, teams.away.club.id]).toEqual(["BRA-CLUB-0002", choice.clubId]);
    const numbers = [...teams.home.lineup, ...teams.home.bench].map(({ number }) => number);
    expect(numbers).toEqual(numbers.map((_, index) => index + 1));

    const play = async () => {
      const films = [await game.film()];
      while (!films.at(-1)?.isFinished) films.push(await game.film());
      return films.flatMap(({ events }) => events);
    };
    const events = await play();
    expect(events.at(-1)).toMatchObject({ type: "finished" });
    await game.startExhibition(asked);
    expect(await play()).toEqual(events);

    expect(await game.film()).toEqual({ events: [], reels: [], isFinished: true });
    expect((await game.currentCareer()).revision).toBe(0);
    expect(await (await game.exportCareer(id)).bytes()).toHaveLength(before.length);
  });
});

describe("a match of the season", () => {
  it("goes on in another visit from where it was left, with the changes, to the same end", async () => {
    const id = await game.createCareer(choice);
    await game.openCareer(id);
    const send = async (type: string, payload: object = {}) => {
      const { revision } = await game.currentCareer();
      const response = await game.command({ ...command(id, revision), type, payload });
      expect(response.status).toBe("accepted");
    };
    while (!(await game.currentCareer()).match) await send("AdvanceDay", { holidayUntil: null });
    expect(await game.watchMatch()).toBeNull();
    const autosaves = async () =>
      (await game.saves()).filter(({ kind }) => kind === "auto").map(({ id }) => id);
    const atKickoff = await autosaves();
    await send("StartMatch");

    const film = async () => {
      const films = [await game.film()];
      while (!films.at(-1)?.isFinished) films.push(await game.film());
      return films.flatMap(({ events }) => events);
    };
    const first = await game.watchMatch();
    expect(first).toMatchObject({ watched: null, assistantSubstitutes: true });
    const plain = await film();

    const moment = { period: "secondHalf", time: 300_000, isBreak: false } as const;
    const team = await game.liveTeam(moment);
    const { tactic, starters, substitutions } = team;
    const change = {
      tactic: { ...tactic, instructions: { ...tactic.instructions, mentality: 2 as const } },
      starters,
      substitutions,
      assistantSubstitutes: false,
    };
    expect(await game.changeTeam(moment, change)).toEqual({ ok: true });
    const later = await film();
    const isBefore = ({ period, time }: (typeof plain)[number]) =>
      period === "firstHalf" || (period === "secondHalf" && time <= moment.time);
    const seen = [...plain.filter(isBefore), ...later];
    const left = { period: "secondHalf", time: 1_234_567, isBreak: false } as const;
    await game.keepMoment(left, { home: 1, away: 0 });
    const { revision } = await game.currentCareer();
    await game.close();

    game = openTab();
    expect(await game.openCareer(id)).toMatchObject({ match: "open", revision });
    expect(await game.preMatch()).toMatchObject({
      open: { moment: left, score: { home: 1, away: 0 } },
    });
    const again = await game.watchMatch();
    expect(again).toMatchObject({ watched: left, assistantSubstitutes: false });
    expect(await film()).toEqual(seen);

    await send("PlayMatch", { changes: await game.matchChanges() });
    const league = await game.league();
    const goals = (side: string) =>
      seen.filter((event) => event.type === "goal" && event.side === side).length;
    expect(league?.last?.score).toEqual({ home: goals("home"), away: goals("away") });
    expect(await game.currentCareer()).toMatchObject({ match: null });
    // The day of the match has one, and another comes right after the match.
    expect(atKickoff).not.toHaveLength(0);
    expect((await autosaves()).filter((id) => !atKickoff.includes(id))).toHaveLength(1);
    // What arrives late changes nothing.
    await game.keepMoment(left, { home: 9, away: 9 });
    expect(await game.preMatch()).toBeNull();
    const { id: leagueId, last } = league ?? {};
    const report = await game.report(leagueId ?? "", last?.season ?? 0, last?.matchday ?? 0);
    expect(report?.incidents.filter(({ type }) => type === "goal")).toHaveLength(
      goals("home") + goals("away"),
    );
  }, 30_000);
});
