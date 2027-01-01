import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { build, type Rollup } from "vite";

/** Bundles a module and makes its exports available in the page as a global called `name`. */
export async function load(page: Page, path: string, name: string) {
  const entry = fileURLToPath(new URL(path, import.meta.url));
  const output = (await build({
    configFile: false,
    logLevel: "error",
    build: { write: false, lib: { entry, formats: ["iife"], name } },
  })) as Rollup.RollupOutput[];
  await page.addScriptTag({ content: output[0]?.output[0].code });
}
