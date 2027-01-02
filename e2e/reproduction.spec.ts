import { expect, test } from "@playwright/test";
import { demoDatabase, generateWorld } from "../packages/generator/src";
import { playTestSequence } from "../packages/simulation/src/scenario";
import { load } from "./load";
import { playMatch } from "./match";
import { playSeason } from "./season";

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

test("the browser plays the same season of the league as Node", async ({ page }) => {
  // The season is played twice, once in the browser and once here.
  test.setTimeout(120_000);
  await load(page, "season.ts", "season");
  const inBrowser = await page.evaluate(() =>
    (globalThis as unknown as { season: typeof import("./season") }).season.playSeason(),
  );
  const inNode = playSeason();
  expect(JSON.parse(inNode).editions[0].final.championId).toBeTruthy();
  expect(inBrowser).toBe(inNode);
});

test("the browser plays the same match as Node", async ({ page }) => {
  await load(page, "match.ts", "match");
  const inBrowser = await page.evaluate(() =>
    (globalThis as unknown as { match: typeof import("./match") }).match.playMatch(),
  );
  expect(inBrowser).toBe(playMatch());
});
