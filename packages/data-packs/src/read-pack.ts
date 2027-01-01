import type { AssetId } from "@mister/core";
import { type Asset, imageLimits, readImage } from "./image";
import {
  futureCollections,
  type Pack,
  type PackProblem,
  packCollections,
  packSchema,
} from "./pack";
import { InvalidFileError, readZip, type ZipLimits } from "./zip";

export const packLimits = { file: 100_000_000, json: 20_000_000 };

const dataFiles = new Set(
  ["manifest", ...packCollections, "replaceRoster", ...futureCollections].map(
    (name) => `${name}.json`,
  ),
);
const zipLimits: ZipLimits = {
  entries: 5000,
  extracted: 200_000_000,
  file(name) {
    if (dataFiles.has(name)) return packLimits.json;
    return /^assets\/.+\.(png|jpe?g|webp)$/i.test(name) ? imageLimits.bytes : undefined;
  },
};

export type PackReading =
  { ok: true; pack: Pack; assets: Map<AssetId, Asset> } | { ok: false; problems: PackProblem[] };

class ProblemsError extends Error {
  constructor(readonly problems: PackProblem[]) {
    super();
  }
}

/** Reads one untrusted JSON or ZIP file, and changes nothing. */
export async function readPack(file: Blob): Promise<PackReading> {
  try {
    if (file.size > packLimits.file) throw new InvalidFileError("tooLarge");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!isZip && bytes.length > packLimits.json) throw new InvalidFileError("tooLarge");
    const files = isZip ? readZip(bytes, zipLimits) : new Map<string, Uint8Array>();
    const pack = parsePack(isZip ? joinFiles(files) : parseJson(bytes));
    return { ok: true, pack, assets: await resolveImages(pack, files) };
  } catch (error) {
    if (error instanceof ProblemsError) return { ok: false, problems: error.problems };
    if (error instanceof InvalidFileError) {
      return { ok: false, problems: [{ reason: error.reason, file: error.file }] };
    }
    throw error;
  }
}

function parseJson(bytes: Uint8Array, file?: string): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new ProblemsError([{ reason: "invalidJson", file }]);
  }
}

function joinFiles(files: Map<string, Uint8Array>) {
  const json = [...files].filter(([name]) => dataFiles.has(name));
  return Object.fromEntries(
    json.map(([name, bytes]) => [name.replace(/\.json$/, ""), parseJson(bytes, name)]),
  );
}

function parsePack(data: unknown): Pack {
  const version = at(data, ["manifest", "schemaVersion"]);
  if (typeof version === "number" && version > 1) {
    throw new ProblemsError([{ reason: "newerVersion", field: "manifest.schemaVersion" }]);
  }
  const unsupported = futureCollections.filter((name) => at(data, [name]) !== undefined);
  if (unsupported.length > 0) {
    throw new ProblemsError(
      unsupported.map((collection) => ({ reason: "unsupportedCollection", collection })),
    );
  }
  const parsed = packSchema.safeParse(data);
  if (!parsed.success) {
    throw new ProblemsError(
      parsed.error.issues.map(({ path, code, ...issue }) => {
        const [collection, index, ...field] = path;
        const reason = at(data, path) === undefined ? "missingField" : "invalidValue";
        if (code === "unrecognized_keys" && "keys" in issue) {
          const keys = (issue.keys as string[]).join(", ");
          return { reason: "unknownField", ...locate(data, path), value: keys };
        }
        if (typeof index !== "number") return { reason, field: path.join(".") };
        return { reason, ...locate(data, [collection as string, index, ...field]) };
      }),
    );
  }

  const problems: PackProblem[] = [];
  for (const collection of [...packCollections, "replaceRoster"] as const) {
    const seen = new Set<string>();
    for (const entity of parsed.data[collection] ?? []) {
      const id = "teamId" in entity ? entity.teamId : entity.id;
      if (seen.has(id)) problems.push({ reason: "repeatedId", collection, id });
      seen.add(id);
    }
  }
  if (problems.length > 0) throw new ProblemsError(problems);
  return parsed.data;
}

function at(data: unknown, path: readonly PropertyKey[]): unknown {
  return path.reduce<unknown>(
    (value, key) =>
      typeof value === "object" && value !== null && Object.hasOwn(value, key)
        ? (value as Record<PropertyKey, unknown>)[key]
        : undefined,
    data,
  );
}

function locate(data: unknown, path: readonly PropertyKey[]): Partial<PackProblem> {
  const [collection, index, ...field] = path;
  if (collection === undefined) return {};
  if (typeof index !== "number") return { field: path.join(".") };
  const id = at(data, [collection, index, "id"]) ?? at(data, [collection, index, "teamId"]);
  return {
    collection: String(collection),
    // Without an ID, the position in the list is the only way to find the record.
    id: typeof id === "string" ? id : `#${index + 1}`,
    ...(field.length > 0 && { field: field.join(".") }),
  };
}

/** Replaces each image path in the pack with the ID of its content. */
async function resolveImages(pack: Pack, files: Map<string, Uint8Array>) {
  const problems: PackProblem[] = [];
  const images = new Map<string, Asset>();
  for (const [name, bytes] of files) {
    if (dataFiles.has(name)) continue;
    const image = await readImage(bytes);
    if (image) images.set(name, image);
    else problems.push({ reason: "invalidImage", file: name });
  }
  if (problems.length > 0) throw new ProblemsError(problems);

  const assets = new Map<AssetId, Asset>();
  const used = new Set<string>();
  function resolve(collection: string, entity: object, field: string) {
    const record = entity as Record<string, string | undefined>;
    const path = record[field]?.normalize();
    if (path === undefined) return;
    const image = images.get(path);
    if (!image) {
      problems.push({ reason: "missingFile", collection, id: record.id, field, value: path });
      return;
    }
    used.add(path);
    assets.set(image.id, image);
    record[field] = image.id;
  }
  for (const club of pack.clubs ?? []) resolve("clubs", club, "badge");
  for (const player of pack.players ?? []) resolve("players", player, "photo");
  for (const file of images.keys()) {
    if (!used.has(file)) problems.push({ reason: "unusedFile", file });
  }
  if (problems.length > 0) throw new ProblemsError(problems);
  return assets;
}
