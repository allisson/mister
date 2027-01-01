import { expect, type Page } from "@playwright/test";

/** Everything wider than its place. Inner scrollers and clipped labels count, not only the page. */
export function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll("header, main, nav, nav a, dialog")]
      .filter((element) => element.scrollWidth > element.clientWidth)
      .map((element) => element.tagName),
  );
}

export async function createCareer(
  page: Page,
  { manager = "Helena Prado", club = "Anhangabaú", origin = "/" } = {},
) {
  await page.goto(`${origin}carreiras/nova`);
  await page.getByLabel("Nome do técnico").fill(manager);
  await page.getByRole("link", { name: "Escolher clube" }).click();
  await page.getByRole("searchbox").fill(club);
  await page.getByRole("link", { name: club }).click();
  await page.getByRole("button", { name: "Revisar" }).click();
  await page.getByRole("button", { name: "Criar carreira" }).click();
  await expect(page.getByText(`Técnico: ${manager}`)).toBeVisible();
}

export async function waitUntilOffline(page: Page) {
  await page.goto("/");
  await expect(page.getByText("Pronto para uso offline")).toBeVisible();
}
