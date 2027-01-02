import {
  type AssetId,
  type Career,
  careerSchema,
  checkWorld,
  isKnownTimeZone,
  worldAssets,
} from "@mister/core";
import {
  type Asset,
  digest,
  InvalidFileError,
  imageLimits,
  readImage,
  readZip,
  type ZipLimits,
} from "@mister/data-packs";
import { type Zippable, zipSync } from "fflate";
import { z } from "zod";
import type { CommandRow } from "./database";
import { StorageError } from "./errors";
import { type CareerFormats, readCareer } from "./formats";

export const archiveLimits = { file: 200_000_000, entries: 20_000, extracted: 500_000_000 };

const zipLimits: ZipLimits = {
  ...archiveLimits,
  file(name) {
    if (/^(manifest|initial|career|commands)\.json$/.test(name)) return archiveLimits.extracted;
    return /^assets\/[0-9a-f]{64}$/.test(name) ? imageLimits.bytes : undefined;
  },
};

const manifestSchema = z.object({
  format: z.literal("mister-career"),
  formatVersion: z.int().positive(),
  /** SHA-256 of every other file, by name. */
  files: z.record(z.string(), z.string()),
});

const commandsSchema = z.array(
  careerSchema.pick({ revision: true, clock: true }).extend({ command: z.string() }),
);

/** One point of a career, with all it takes to open it and to replay it from the beginning. */
export interface CareerContent {
  /** JSON of the career before any command. */
  initial: string;
  /** JSON of the career after the last command. */
  career: string;
  /** From revision 1 to the career's revision. */
  commands: Pick<CommandRow, "revision" | "clock" | "command">[];
  assets: Asset[];
}

export async function writeArchive(content: CareerContent): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  const files: Record<string, Uint8Array<ArrayBuffer>> = {
    "initial.json": encoder.encode(content.initial),
    "career.json": encoder.encode(content.career),
    "commands.json": encoder.encode(JSON.stringify(content.commands)),
  };
  for (const { id, bytes } of content.assets) files[`assets/${id}`] = bytes;

  const hashes: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) hashes[name] = await digest(bytes);
  const { schemaVersion, engineVersion, database, packs } = JSON.parse(content.career) as Career;
  files["manifest.json"] = encoder.encode(
    JSON.stringify({
      format: "mister-career",
      formatVersion: 1,
      schemaVersion,
      engineVersion,
      database,
      packs,
      files: hashes,
    }),
  );

  const contents: Zippable = {};
  let extracted = 0;
  for (const [name, bytes] of Object.entries(files)) {
    extracted += bytes.length;
    // Images are already compressed.
    contents[name] = [bytes, { level: name.startsWith("assets/") ? 0 : 6 }];
  }
  const archive = zipSync(contents);
  // Better to fail now than to hand over a file that the game would refuse to open.
  if (
    extracted > archiveLimits.extracted ||
    archive.length > archiveLimits.file ||
    Object.keys(files).length > archiveLimits.entries
  ) {
    throw new StorageError("archiveTooLarge");
  }
  return archive;
}

/** Reads one untrusted .mister file. The hashes reveal damage, not deliberate changes. */
export async function readArchive(
  file: Blob,
  formats: CareerFormats,
): Promise<{ initial: Career; career: Career } & Pick<CareerContent, "commands" | "assets">> {
  if (file.size > archiveLimits.file) throw new StorageError("archiveTooLarge");
  const files = unzip(new Uint8Array(await file.arrayBuffer()));

  const manifest = parse(files, "manifest.json", manifestSchema);
  if (manifest.formatVersion > 1) throw new StorageError("newerVersion");
  const names = [...files.keys()].filter((name) => name !== "manifest.json");
  for (const name of new Set([...names, ...Object.keys(manifest.files)])) {
    const bytes = files.get(name);
    if (!bytes || (await digest(new Uint8Array(bytes))) !== manifest.files[name]) {
      throw new StorageError("invalidArchive", name);
    }
  }

  const initial = readCareer(readText(files, "initial.json"), formats).career;
  const career = readCareer(readText(files, "career.json"), formats).career;
  const commands = parse(files, "commands.json", commandsSchema);
  if (
    initial.id !== career.id ||
    initial.revision !== 0 ||
    commands.length !== career.revision ||
    commands.some(({ revision }, index) => revision !== index + 1)
  ) {
    throw new StorageError("invalidArchive", "commands.json");
  }

  const assets = new Map<AssetId, Asset>();
  for (const name of names.filter((name) => name.startsWith("assets/"))) {
    const image = await readImage(files.get(name) as Uint8Array);
    if (!image || name !== `assets/${image.id}`) throw new StorageError("invalidArchive", name);
    assets.set(image.id, image);
  }
  for (const [name, content] of Object.entries({
    "initial.json": initial,
    "career.json": career,
  })) {
    const { world, teamId } = content;
    if (checkWorld(world).length > 0 || (teamId && !world.teams[teamId]) || !hasValidRules(content))
      throw new StorageError("invalidArchive", name);
    const missing = worldAssets(world).find((id) => !assets.has(id));
    if (missing) throw new StorageError("missingAsset", missing);
  }
  return { initial, career, commands, assets: [...assets.values()] };
}

/** Whether the editions only name clubs of the world and their own stages, in known time zones. */
function hasValidRules({ world, competitions, editions }: Career): boolean {
  const regulations = [...competitions, ...editions].flatMap((holder) =>
    "regulation" in holder ? [holder.regulation] : holder.regulations,
  );
  const clubIds = editions.flatMap(({ lots, stages, matches, final }) => [
    ...lots,
    ...stages.flatMap(({ groups, order }) => [...groups, ...(order ?? [])].flat()),
    ...matches.flatMap(({ homeId, awayId }) => [homeId, awayId]),
    ...(final?.championId ? [final.championId] : []),
  ]);
  const hasKnownStages = editions.every(({ regulation, stages, matches }) => {
    const known = new Set(regulation.stages.map(({ id }) => id));
    const started = new Set(stages.map(({ id }) => id));
    return (
      stages.every(({ id }) => known.has(id)) &&
      matches.every(({ stageId }) => started.has(stageId))
    );
  });
  return (
    hasKnownStages &&
    regulations.every(({ timeZone }) => isKnownTimeZone(timeZone)) &&
    clubIds.every((id) => Object.hasOwn(world.clubs, id))
  );
}

function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  try {
    return readZip(bytes, zipLimits);
  } catch (error) {
    if (!(error instanceof InvalidFileError)) throw error;
    throw new StorageError(
      error.reason === "tooLarge" ? "archiveTooLarge" : "invalidArchive",
      error.message,
    );
  }
}

function readText(files: Map<string, Uint8Array>, name: string): string {
  const bytes = files.get(name);
  if (!bytes) throw new StorageError("invalidArchive", name);
  return new TextDecoder().decode(bytes);
}

function parse<T extends z.ZodType>(
  files: Map<string, Uint8Array>,
  name: string,
  schema: T,
): z.output<T> {
  try {
    return schema.parse(JSON.parse(readText(files, name)));
  } catch {
    throw new StorageError("invalidArchive", name);
  }
}
