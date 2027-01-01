import { type Zippable, zipSync } from "fflate";

// Synthetic files for tests.

/** The header of a PNG, which is all that the game reads. `seed` makes its content unique. */
export function testPng(width = 64, height = 64, seed = 0): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes[33] = seed;
  return bytes;
}

export const testManifest = {
  id: "test.pack",
  version: "1.0.0",
  schemaVersion: 1,
  baseId: "mister-br-2027",
  dependencies: [] as { id: string; version: string }[],
};

export function jsonFile(data: unknown): Blob {
  return new Blob([JSON.stringify(data)]);
}

/** Objects become JSON files, and bytes stay as they are. */
export function zipFile(files: Record<string, unknown>): Blob {
  const contents: Zippable = {};
  for (const [name, content] of Object.entries(files)) {
    contents[name] =
      content instanceof Uint8Array ? content : new TextEncoder().encode(JSON.stringify(content));
  }
  return new Blob([zipSync(contents)]);
}
