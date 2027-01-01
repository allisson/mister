import { Inflate } from "fflate";

export class InvalidFileError extends Error {
  override name = "InvalidFileError";
  constructor(
    readonly reason: "invalidZip" | "unsafePath" | "repeatedFile" | "unexpectedFile" | "tooLarge",
    readonly file?: string,
  ) {
    super(file ? `${reason}: ${file}` : reason);
  }
}

export interface ZipLimits {
  entries: number;
  /** Sum of the extracted sizes, in bytes. */
  extracted: number;
  /** Largest extracted size accepted for a file, or undefined when the file does not belong. */
  file(name: string): number | undefined;
}

const chunkSize = 65_536;

// Files that macOS and Windows add to folders without asking.
const systemFile = /^__MACOSX\/|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/;

/**
 * Extracts an untrusted ZIP. Names and declared sizes are checked before any extraction, and
 * extraction stops as soon as a file exceeds its declared size. fflate's own unzip ignores that
 * excess but keeps processing it, so a small file could freeze the game.
 */
export function readZip(bytes: Uint8Array, limits: ZipLimits): Map<string, Uint8Array> {
  try {
    const entries = readDirectory(bytes, limits);
    return new Map(entries.map((entry) => [entry.name, extract(bytes, entry)]));
  } catch (error) {
    if (error instanceof InvalidFileError) throw error;
    // A truncated or damaged file: fflate reports it, and DataView refuses to read past the end.
    throw new InvalidFileError("invalidZip");
  }
}

interface Entry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
}

function readDirectory(bytes: Uint8Array, limits: ZipLimits): Entry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  // The end record may be followed by a comment of up to 65535 bytes.
  const firstEnd = Math.max(0, end - 65_535);
  while (end >= firstEnd && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < firstEnd) throw new InvalidFileError("invalidZip");

  const count = view.getUint16(end + 10, true);
  if (count > limits.entries) throw new InvalidFileError("tooLarge");
  let position = view.getUint32(end + 16, true);
  let total = 0;
  const entries = new Map<string, Entry>();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(position, true) !== 0x02014b50) throw new InvalidFileError("invalidZip");
    const encrypted = (view.getUint16(position + 8, true) & 1) === 1;
    const nameLength = view.getUint16(position + 28, true);
    const name = new TextDecoder("utf-8", { fatal: true })
      .decode(bytes.subarray(position + 46, position + 46 + nameLength))
      .normalize();
    const entry = {
      name,
      method: view.getUint16(position + 10, true),
      compressedSize: view.getUint32(position + 20, true),
      size: view.getUint32(position + 24, true),
      offset: view.getUint32(position + 42, true),
    };
    position +=
      46 + nameLength + view.getUint16(position + 30, true) + view.getUint16(position + 32, true);

    if (!isSafePath(name)) throw new InvalidFileError("unsafePath", name);
    if (name.endsWith("/") || systemFile.test(name)) continue;
    if (entries.has(name)) throw new InvalidFileError("repeatedFile", name);
    const maximum = limits.file(name);
    if (maximum === undefined) throw new InvalidFileError("unexpectedFile", name);
    if (encrypted || (entry.method !== 0 && entry.method !== 8)) {
      throw new InvalidFileError("invalidZip", name);
    }
    total += entry.size;
    if (entry.size > maximum) throw new InvalidFileError("tooLarge", name);
    if (total > limits.extracted) throw new InvalidFileError("tooLarge");
    entries.set(name, entry);
  }
  return [...entries.values()];
}

function isSafePath(path: string): boolean {
  const folders = path.replace(/\/$/, "").split("/");
  return (
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are refused
    !/[\\:\u0000-\u001f]/.test(path) &&
    folders.every((part) => part !== "" && part !== "." && part !== "..")
  );
}

function extract(bytes: Uint8Array, { name, method, compressedSize, size, offset }: Entry) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(offset, true) !== 0x04034b50) throw new InvalidFileError("invalidZip", name);
  const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
  const compressed = bytes.subarray(start, start + compressedSize);
  if (method === 0) {
    if (compressed.length !== size) throw new InvalidFileError("invalidZip", name);
    return compressed.slice();
  }

  const output = new Uint8Array(size);
  let length = 0;
  const inflate = new Inflate((chunk) => {
    if (length + chunk.length > size) throw new InvalidFileError("tooLarge", name);
    output.set(chunk, length);
    length += chunk.length;
  });
  for (let i = 0; i < compressed.length; i += chunkSize) {
    inflate.push(compressed.subarray(i, i + chunkSize), i + chunkSize >= compressed.length);
  }
  if (length !== size) throw new InvalidFileError("invalidZip", name);
  return output;
}
