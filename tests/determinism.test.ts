import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// See docs/adr/0001-same-results-on-every-device.md.
const simulationPackages = "packages/{core,simulation,competitions,match-engine,generator}/src";

const exactMath = "abs|ceil|floor|imul|max|min|round|sign|sqrt|trunc";
const banned = new RegExp(
  [
    `\\bMath\\b(?!\\.(${exactMath})\\b)`,
    "(?<!/)\\*\\*(?!/)",
    "\\b(Date|Intl|performance|crypto)\\b",
    "\\b(localeCompare|toLocale\\w*)\\b",
  ].join("|"),
);

const files = globSync(`${simulationPackages}/**/*.ts`).filter((file) => !/\.test\.ts$/.test(file));

describe("simulation code gives the same results on every device", () => {
  it("finds the files to check", () => {
    expect(files).toContain("packages/core/src/random.ts");
    expect(files).toContain("packages/simulation/src/processor.ts");
    expect(files).toContain("packages/generator/src/world.ts");
  });

  it.each(files)("%s", (file) => {
    const lines = readFileSync(file, "utf8").split("\n");
    expect(lines.filter((line) => banned.test(line))).toEqual([]);
  });

  it.each([
    "Math.random()",
    "Math.sin(x)",
    "const { pow } = Math;",
    "x ** 0.5",
    "Date.now()",
    "new Intl.Collator()",
    "a.localeCompare(b)",
    "crypto.randomUUID()",
  ])("bans %s", (code) => {
    expect(code).toMatch(banned);
  });

  it.each(["Math.floor(x)", "/** A comment */", "calendarDate"])("allows %s", (code) => {
    expect(code).not.toMatch(banned);
  });
});
