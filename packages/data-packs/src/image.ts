import { type AssetId, assetIdSchema } from "@mister/core";

export interface Asset {
  id: AssetId;
  type: "image/png" | "image/jpeg" | "image/webp";
  bytes: Uint8Array<ArrayBuffer>;
}

export const imageLimits = { bytes: 2_000_000, side: 1024 };

/** SHA-256 in hexadecimal. */
export async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Identifies an image by its content, never by its name. Returns undefined for anything else. */
export async function readImage(source: Uint8Array): Promise<Asset | undefined> {
  const bytes = new Uint8Array(source);
  const header = readHeader(bytes);
  if (!header || bytes.length > imageLimits.bytes) return undefined;
  const { type, width, height } = header;
  if (Math.min(width, height) < 1 || Math.max(width, height) > imageLimits.side) return undefined;
  return { id: assetIdSchema.parse(await digest(bytes)), type, bytes };
}

/** Type and size in pixels, read without decoding the image. */
export function readHeader(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  try {
    if (text(0, 8) === "\x89PNG\r\n\x1a\n" && text(12, 16) === "IHDR") {
      return { type: "image/png", width: view.getUint32(16), height: view.getUint32(20) } as const;
    }
    if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") {
      return { type: "image/webp", ...webpSize(view, text(12, 16)) } as const;
    }
    if (text(0, 3) === "\xff\xd8\xff") return { type: "image/jpeg", ...jpegSize(view) } as const;
  } catch {
    // The file ends before its dimensions.
  }
  return undefined;
}

function webpSize(view: DataView, format: string) {
  if (format === "VP8X") {
    const uint24 = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
    return { width: uint24(24) + 1, height: uint24(27) + 1 };
  }
  if (format === "VP8L") {
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (format === "VP8 ") {
    return {
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    };
  }
  throw new RangeError("Unknown WebP format");
}

function jpegSize(view: DataView) {
  let position = 2;
  for (;;) {
    if (view.getUint8(position) !== 0xff) throw new RangeError("Invalid JPEG");
    const marker = view.getUint8(position + 1);
    // Padding before a marker.
    if (marker === 0xff) position++;
    // Start of frame, except C4, C8 and CC, which mean something else.
    else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: view.getUint16(position + 5), width: view.getUint16(position + 7) };
    } else position += 2 + view.getUint16(position + 2);
  }
}
