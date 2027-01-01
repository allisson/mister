import { type AssetId, careerIdSchema, entityIdSchemas } from "../packages/core/src";
import { readPack } from "../packages/data-packs/src";
import { testManifest, zipFile } from "../packages/data-packs/src/testing";
import { demoDatabase, generateWorld } from "../packages/generator/src";
import { processCommand } from "../packages/simulation/src";
import { createTestCareer, testCommand, testHandlers } from "../packages/simulation/src/scenario";
import { type CareerSession, MisterStorage } from "../packages/storage/src";

// Runs inside the page, for storage.spec.ts.

const base = { ...demoDatabase, world: generateWorld(demoDatabase.seed) };
const clubIds = Object.keys(base.world.clubs).map((id) => entityIdSchemas.club.parse(id));
const storage = new MisterStorage();
let session: CareerSession;

async function drawBadge(type: string, color: string): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [96, 64];
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  context.fillStyle = color;
  context.fillRect(0, 0, 96, 64);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type));
  return new Uint8Array(await (blob as Blob).arrayBuffer());
}

/** Installs a pack with real images and starts a career with it. */
export async function start() {
  const reading = await readPack(
    zipFile({
      "manifest.json": testManifest,
      "clubs.json": [
        { id: clubIds[0], name: "Um", badge: "assets/one.png" },
        { id: clubIds[1], name: "Dois", badge: "assets/two.jpg" },
        // Browsers that cannot write WebP give a PNG here, which is also accepted.
        { id: clubIds[2], name: "Três", badge: "assets/three.webp" },
      ],
      "assets/one.png": await drawBadge("image/png", "#ff0000"),
      "assets/two.jpg": await drawBadge("image/jpeg", "#00ff00"),
      "assets/three.webp": await drawBadge("image/webp", "#0000ff"),
    }),
  );
  if (!reading.ok) throw new Error(JSON.stringify(reading.problems));
  const composition = await storage.setPacks(base, [reading.pack], reading.assets);
  if (!composition.ok) throw new Error(JSON.stringify(composition.problems));
  const { world, packs } = composition;
  const id = careerIdSchema.parse(crypto.randomUUID());
  const { version } = demoDatabase;
  const database = { id: demoDatabase.id, version };
  await storage.createCareer({ ...createTestCareer(), id, world, packs, database });
  await open(id);
  return { id, types: [...reading.assets.values()].map(({ type }) => type) };
}

export async function open(id: string) {
  session = await storage.openCareer(careerIdSchema.parse(id));
  return { readOnly: session.readOnly, revision: session.career.revision };
}

/** The reason of a StorageError, or the result when nothing fails. */
async function attempt<T>(work: Promise<T>): Promise<T | string> {
  try {
    return await work;
  } catch (error) {
    return (error as { reason?: string }).reason ?? String(error);
  }
}

export function play(days: number) {
  const number = session.career.revision + 1;
  const command = testCommand(session.career, number, "AdvanceDays", { days });
  const { career } = processCommand(session.career, testHandlers, command);
  return attempt(session.commit(career).then(() => "saved"));
}

export async function exportBytes(): Promise<number[]> {
  const file = await storage.exportCareer(session.careerId);
  return [...new Uint8Array(await file.arrayBuffer())];
}

export async function importBytes(bytes: number[]) {
  return attempt(storage.importCareer(new Blob([Uint8Array.from(bytes)])).then(open));
}

export async function countCareers(): Promise<number> {
  return (await storage.careers()).length;
}

/** The squads and the decoded size of every badge in the open career. */
export async function look() {
  const { clubs, teams, people } = session.career.world;
  const badges: Record<string, string> = {};
  for (const { name, badge } of Object.values(clubs)) {
    if (!badge) continue;
    const asset = await storage.asset(badge as AssetId);
    if (!asset) throw new Error(`No image for ${name}`);
    const image = await createImageBitmap(new Blob([asset.bytes], { type: asset.type }));
    badges[name] = `${badge} ${image.width}x${image.height}`;
  }
  const squads = Object.values(teams).map(({ squad }) => squad.map((id) => people[id]?.name));
  return { revision: session.career.revision, badges, squads };
}

export async function installBroken() {
  const file = zipFile({ "manifest.json": testManifest, "setup.exe": new Uint8Array(9) });
  const reading = await readPack(file);
  const packs = await storage.packs();
  const wrong = { ...packs[0], replaceRoster: [{ teamId: "NOWHERE", squad: [] }] } as never;
  const composition = await storage.setPacks(base, [wrong]);
  const unchanged = JSON.stringify(await storage.packs()) === JSON.stringify(packs);
  return { refused: !reading.ok && !composition.ok, unchanged };
}
