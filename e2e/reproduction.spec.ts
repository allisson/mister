import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build, type Rollup } from "vite";
import { playTestSequence } from "../packages/simulation/src/scenario";

const entry = fileURLToPath(new URL("../packages/simulation/src/scenario.ts", import.meta.url));

test("the browser reproduces the same career as Node", async ({ page }) => {
  const output = (await build({
    configFile: false,
    logLevel: "error",
    build: { write: false, lib: { entry, formats: ["iife"], name: "scenario" } },
  })) as Rollup.RollupOutput[];
  await page.addScriptTag({ content: output[0]?.output[0].code });
  const inBrowser = await page.evaluate(() =>
    (
      globalThis as unknown as { scenario: typeof import("../packages/simulation/src/scenario") }
    ).scenario.playTestSequence({ sendTwice: true }),
  );
  expect(inBrowser).toBe(playTestSequence());
});
