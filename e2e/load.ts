import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { build, type Rollup } from "vite";

/** Bundles a module into one script that assigns its exports to a global called `name`. */
export async function bundle(path: string, name: string): Promise<string> {
  const entry = fileURLToPath(new URL(path, import.meta.url));
  const output = (await build({
    configFile: false,
    logLevel: "error",
    build: { write: false, lib: { entry, formats: ["iife"], name } },
  })) as Rollup.RollupOutput[];
  return output[0]?.output[0].code ?? "";
}

export async function load(page: Page, path: string, name: string) {
  await page.addScriptTag({ content: await bundle(path, name) });
}
