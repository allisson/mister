// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readPack } from "../packages/data-packs/src";
import { testManifest as manifest, testPng } from "../packages/data-packs/src/testing";

describe("packs written outside the game", () => {
  it("reads the example of the specification", async () => {
    const spec = readFileSync("docs/spec.md", "utf8");
    const example = /```json\n([\s\S]+?)```/.exec(spec)?.[1] as string;
    const result = await readPack(new Blob([example]));
    expect(result).toMatchObject({
      ok: true,
      pack: { clubs: [{ id: "BRA-CLUB-0001", name: "Atlético da Guanabara" }] },
    });
  });

  it("reads a ZIP written by another tool, with folders and system files", async () => {
    const folder = mkdtempSync(join(tmpdir(), "mister-pack-"));
    mkdirSync(join(folder, "assets"));
    writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest));
    writeFileSync(
      join(folder, "clubs.json"),
      JSON.stringify([{ id: "BRA-CLUB-0001", badge: "assets/a.png" }]),
    );
    writeFileSync(join(folder, "assets/a.png"), testPng());
    writeFileSync(join(folder, ".DS_Store"), "x");
    execFileSync("zip", ["-qr", "pack.zip", "."], { cwd: folder });
    expect(await readPack(new Blob([readFileSync(join(folder, "pack.zip"))]))).toMatchObject({
      ok: true,
    });
  });
});
