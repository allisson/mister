import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { build, type Rollup } from "vite";
import { demoDatabase, generateWorld } from "../packages/generator/src";
import { playTestSequence } from "../packages/simulation/src/scenario";

/** Bundles a module and makes its exports available in the page as a global called `name`. */
async function load(page: Page, path: string, name: string) {
  const entry = fileURLToPath(new URL(path, import.meta.url));
  const output = (await build({
    configFile: false,
    logLevel: "error",
    build: { write: false, lib: { entry, formats: ["iife"], name } },
  })) as Rollup.RollupOutput[];
  await page.addScriptTag({ content: output[0]?.output[0].code });
}

test("the browser reproduces the same career as Node", async ({ page }) => {
  await load(page, "../packages/simulation/src/scenario.ts", "scenario");
  const inBrowser = await page.evaluate(() =>
    (
      globalThis as unknown as { scenario: typeof import("../packages/simulation/src/scenario") }
    ).scenario.playTestSequence({ sendTwice: true }),
  );
  expect(inBrowser).toBe(playTestSequence());
});

test("the browser generates the same world as Node", async ({ page }) => {
  await load(page, "../packages/generator/src/index.ts", "generator");
  const inBrowser = await page.evaluate(
    (seed) =>
      JSON.stringify(
        (
          globalThis as unknown as { generator: typeof import("../packages/generator/src") }
        ).generator.generateWorld(seed),
      ),
    demoDatabase.seed,
  );
  expect(inBrowser).toBe(JSON.stringify(generateWorld(demoDatabase.seed)));
});
