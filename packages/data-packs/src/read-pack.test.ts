// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readHeader, readImage, readPack } from ".";
import { jsonFile, testManifest as manifest, testPng, zipFile } from "./testing";

async function problemsOf(file: Blob) {
  const result = await readPack(file);
  return result.ok ? [] : result.problems;
}

/** Changes the ZIP bytes in place, to forge what no ZIP tool would write. */
async function forge(file: Blob, change: (view: DataView, bytes: Uint8Array) => void) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  change(new DataView(bytes.buffer), bytes);
  return new Blob([bytes]);
}

function directoryOf(view: DataView) {
  return view.getUint32(view.byteLength - 22 + 16, true);
}

describe("readPack", () => {
  it("reads a ZIP and replaces image paths with the ID of the content", async () => {
    const badge = testPng();
    const result = await readPack(
      zipFile({
        "manifest.json": manifest,
        "clubs.json": [
          { id: "BRA-CLUB-0001", badge: "assets/badges/a.png" },
          { id: "BRA-CLUB-0002", badge: "assets/b.png" },
        ],
        "players.json": [{ id: "BRA-PERSON-00001", photo: "assets/São.png" }],
        "assets/badges/a.png": badge,
        "assets/b.png": badge,
        // As macOS writes the name, with the accent apart from the letter.
        "assets/São.png": testPng(10, 10),
      }),
    );
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const id = (await readImage(badge))?.id;
    expect(result.pack.clubs?.map((club) => club.badge)).toEqual([id, id]);
    expect(result.assets.size).toBe(2);
    expect(result.assets.get(id as never)?.bytes).toEqual(badge);
  });

  it.each([
    ["../manifest.json", "unsafePath"],
    ["/manifest.json", "unsafePath"],
    ["assets/../../x.png", "unsafePath"],
    ["assets\\x.png", "unsafePath"],
    ["C:/x.png", "unsafePath"],
    ["assets/run.js", "unexpectedFile"],
    ["assets/badge.svg", "unexpectedFile"],
    ["assets/more.zip", "unexpectedFile"],
    ["setup.exe", "unexpectedFile"],
    ["other.json", "unexpectedFile"],
  ])("refuses a file called %s", async (file, reason) => {
    const pack = zipFile({ "manifest.json": manifest, [file]: testPng() });
    expect(await problemsOf(pack)).toEqual([{ reason, file }]);
  });

  it("refuses two files with the same name", async () => {
    const pack = await forge(
      zipFile({ "assets/a.png": testPng(), "assets/b.png": testPng() }),
      (_, bytes) => {
        for (let i = 0; i < bytes.length - 12; i++) {
          const name = new TextDecoder().decode(bytes.subarray(i, i + 12));
          if (name === "assets/b.png") bytes[i + 7] = "a".charCodeAt(0);
        }
      },
    );
    expect(await problemsOf(pack)).toEqual([{ reason: "repeatedFile", file: "assets/a.png" }]);
  });

  it("refuses a declared size above the limit without extracting", async () => {
    const pack = zipFile({ "manifest.json": manifest, "assets/a.png": new Uint8Array(2_000_001) });
    expect(await problemsOf(pack)).toEqual([{ reason: "tooLarge", file: "assets/a.png" }]);
  });

  it("stops at the declared size when the content is larger", async () => {
    const pack = await forge(zipFile({ "clubs.json": new Uint8Array(5_000_000) }), (view) =>
      view.setUint32(directoryOf(view) + 24, 100, true),
    );
    expect(await problemsOf(pack)).toEqual([{ reason: "tooLarge", file: "clubs.json" }]);
  });

  it("refuses too many files and too much content", async () => {
    const names = Array.from({ length: 5001 }, (_, index) => `assets/${index}.png`);
    const empty = new Uint8Array();
    const many = zipFile(Object.fromEntries(names.map((name) => [name, empty])));
    expect(await problemsOf(many)).toEqual([{ reason: "tooLarge", file: undefined }]);

    // Only the declared sizes count here, and compressing 202 MB would take seconds.
    const some = zipFile(Object.fromEntries(names.slice(0, 101).map((name) => [name, empty])));
    const heavy = await forge(some, (view) => {
      let position = directoryOf(view);
      for (let i = 0; i < 101; i++) {
        view.setUint32(position + 24, 2_000_000, true);
        position += 46 + view.getUint16(position + 28, true);
      }
    });
    expect(await problemsOf(heavy)).toEqual([{ reason: "tooLarge", file: undefined }]);
  });

  it("refuses encrypted and damaged files", async () => {
    const valid = zipFile({ "manifest.json": manifest });
    const encrypted = await forge(valid, (view) => view.setUint16(directoryOf(view) + 8, 1, true));
    expect(await problemsOf(encrypted)).toMatchObject([{ reason: "invalidZip" }]);
    for (let size = 2; size < valid.size; size += 7) {
      expect(await problemsOf(valid.slice(0, size))).toMatchObject([{ reason: "invalidZip" }]);
    }
  });

  it.each([
    ["a script with an image name", new TextEncoder().encode("<script>alert(1)</script>")],
    ["an SVG with an image name", new TextEncoder().encode("<svg/>")],
    ["an image that is too wide", testPng(1025, 1)],
    ["an image without size", testPng(0, 1)],
    ["a truncated image", testPng().slice(0, 18)],
  ])("refuses %s", async (_, bytes) => {
    const pack = zipFile({ "manifest.json": manifest, "assets/a.png": bytes });
    expect(await problemsOf(pack)).toEqual([{ reason: "invalidImage", file: "assets/a.png" }]);
  });

  it("refuses a missing image, a remote one and one that nothing uses", async () => {
    const withBadge = (badge: string) =>
      problemsOf(jsonFile({ manifest, clubs: [{ id: "BRA-CLUB-0001", badge }] }));
    expect(await withBadge("assets/a.png")).toMatchObject([
      { reason: "missingFile", collection: "clubs", id: "BRA-CLUB-0001", field: "badge" },
    ]);
    expect(await withBadge("https://example.com/a.png")).toMatchObject([
      { reason: "invalidValue", collection: "clubs", id: "BRA-CLUB-0001", field: "badge" },
    ]);
    expect(
      await problemsOf(zipFile({ "manifest.json": manifest, "assets/a.png": testPng() })),
    ).toEqual([{ reason: "unusedFile", file: "assets/a.png" }]);
  });

  it.each<[string, object, object]>([
    ["no manifest", {}, { reason: "missingField", field: "manifest" }],
    [
      "a newer format",
      { manifest: { ...manifest, schemaVersion: 2 } },
      { reason: "newerVersion", field: "manifest.schemaVersion" },
    ],
    [
      "a collection that the game does not have yet",
      { manifest, competitions: [] },
      { reason: "unsupportedCollection", collection: "competitions" },
    ],
    ["an unknown collection", { manifest, kits: [] }, { reason: "unknownField", value: "kits" }],
    [
      "a field that does not exist",
      { manifest, clubs: [{ id: "A", colour: "#000000" }] },
      { reason: "unknownField", collection: "clubs", id: "A", value: "colour" },
    ],
    [
      "an invalid value",
      { manifest, clubs: [{ id: "A", facilities: { training: 5000 } }] },
      { reason: "invalidValue", collection: "clubs", id: "A", field: "facilities.training" },
    ],
    [
      "an ID reserved for careers",
      { manifest, clubs: [{ id: "career:CLUB-1" }] },
      { reason: "invalidValue", collection: "clubs", id: "career:CLUB-1", field: "id" },
    ],
    [
      "a record without an ID",
      { manifest, clubs: [{ id: "A" }, { name: "B" }] },
      { reason: "missingField", collection: "clubs", id: "#2", field: "id" },
    ],
    [
      "the same ID twice",
      { manifest, clubs: [{ id: "A" }, { id: "A" }] },
      { reason: "repeatedId", collection: "clubs", id: "A" },
    ],
  ])("refuses %s", async (_, data, problem) => {
    expect(await problemsOf(jsonFile(data))).toEqual([problem]);
  });

  it("refuses text that is not JSON, and a file above the limit", async () => {
    expect(await problemsOf(new Blob(["{"]))).toEqual([{ reason: "invalidJson", file: undefined }]);
    const large = new Blob([new Uint8Array(20_000_001)]);
    expect(await problemsOf(large)).toEqual([{ reason: "tooLarge", file: undefined }]);
  });
});

describe("readHeader", () => {
  const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
  it.each([
    [
      "JPEG",
      "image/jpeg",
      [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 11, 8, 0, 20, 0, 30],
    ],
    [
      "WebP VP8X",
      "image/webp",
      [...ascii("RIFF    WEBPVP8X"), 0, 0, 0, 0, 0, 0, 0, 0, 29, 0, 0, 19, 0, 0],
    ],
    [
      "WebP VP8L",
      "image/webp",
      // 14 bits for the width minus one, then 14 for the height minus one.
      [...ascii("RIFF    WEBPVP8L"), 0, 0, 0, 0, 0x2f, 29, 0b1100_0000, 4, 0],
    ],
    [
      "WebP VP8",
      "image/webp",
      [...ascii("RIFF    WEBPVP8 "), 0, 0, 0, 0, 0, 0, 0, 0x9d, 1, 0x2a, 30, 0, 20, 0],
    ],
  ])("reads the size of a %s", (_, type, bytes) => {
    expect(readHeader(Uint8Array.from(bytes))).toEqual({ type, width: 30, height: 20 });
  });
});
