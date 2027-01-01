import { expect, type Page, test } from "@playwright/test";
import { load } from "./load";

type StoragePage = typeof import("./storage-page");

// Storage does not depend on the size of the screen: one project per browser engine is enough.
test.beforeEach(({ page: _ }, { project }) => {
  test.skip(project.name === "chromium-portrait" || project.name === "chromium-landscape");
});

async function prepare(page: Page) {
  await page.goto("/");
  await load(page, "./storage-page.ts", "storagePage");
}

function call<Name extends keyof StoragePage>(
  page: Page,
  name: Name,
  ...args: Parameters<StoragePage[Name]>
): Promise<Awaited<ReturnType<StoragePage[Name]>>> {
  return page.evaluate(
    ([name, args]) =>
      (
        globalThis as unknown as { storagePage: Record<string, (...args: unknown[]) => unknown> }
      ).storagePage[name as string]?.(...(args as unknown[])),
    [name, args] as const,
  ) as never;
}

test("an exported career opens offline in a clean profile", async ({ page, browser }) => {
  await prepare(page);
  const { types } = await call(page, "start");
  expect(types).toContain("image/jpeg");
  expect(await call(page, "play", 3)).toBe("saved");
  const original = await call(page, "look");
  expect(Object.values(original.badges)).toHaveLength(3);
  expect(Object.values(original.badges)[0]).toMatch(/ 96x64$/);
  expect(original.squads[0]).toHaveLength(26);
  const file = await call(page, "exportBytes");

  const clean = await browser.newContext();
  const other = await clean.newPage();
  await prepare(other);
  await clean.setOffline(true);
  expect(await call(other, "importBytes", file)).toEqual({ readOnly: false, revision: 1 });
  expect(await call(other, "look")).toEqual(original);
  await clean.close();
});

test("a broken pack changes nothing", async ({ page }) => {
  await prepare(page);
  await call(page, "start");
  const before = await call(page, "look");
  expect(await call(page, "installBroken")).toEqual({ refused: true, unchanged: true });
  expect(await call(page, "look")).toEqual(before);
});

test("only one tab writes, and the next takes over when it closes", async ({ page, context }) => {
  await prepare(page);
  const { id } = await call(page, "start");
  expect(await call(page, "play", 1)).toBe("saved");

  const second = await context.newPage();
  await prepare(second);
  expect(await call(second, "open", id)).toEqual({ readOnly: true, revision: 1 });
  expect(await call(second, "play", 1)).toBe("readOnly");
  // Closed without warning, as in a crash.
  await page.close();
  await expect.poll(() => call(second, "open", id)).toEqual({ readOnly: false, revision: 1 });
  expect(await call(second, "play", 1)).toBe("saved");
});

test("a full disk refuses an import and stores nothing", async ({ page, browser, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chromium can simulate a full disk");
  await prepare(page);
  await call(page, "start");
  const file = await call(page, "exportBytes");

  const clean = await browser.newContext();
  const other = await clean.newPage();
  await prepare(other);
  // Chromium applies the simulated limit only to a profile that has not stored anything yet.
  const devtools = await clean.newCDPSession(other);
  const { origin } = new URL(other.url());
  await devtools.send("Storage.overrideQuotaForOrigin", { origin, quotaSize: 1 });
  expect(await call(other, "importBytes", file)).toBe("storageFull");
  expect(await call(other, "countCareers")).toBe(0);
  await clean.close();
});
