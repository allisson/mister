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

/** Presses Continue until the next match of the club. The market can stop the calendar before. */
export async function goToMatch(page: Page) {
  const go = page.getByRole("banner").getByRole("button", { name: "Continuar" });
  const day = page.getByRole("heading", { name: "Dia de jogo" });
  await go.click();
  await expect(async () => {
    if (await go.isVisible()) await go.click({ timeout: 1000 });
    await expect(day).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  const fix = page.getByRole("button", { name: "Auxiliar resolve" });
  const play = page.getByRole("button", { name: "Jogar" });
  await expect(play).toBeVisible();
  if (await fix.isVisible()) await fix.click();
  await expect(play).toBeEnabled();
}

/** Goes to the end of the match that waits, and returns its score. */
export async function askResult(page: Page): Promise<string> {
  await page.getByRole("button", { name: /instantâneo/i }).click();
  await page.getByRole("button", { name: "Ver resultado" }).click();
  return reportedScore(page);
}

export async function reportedScore(page: Page): Promise<string> {
  await expect(page.getByRole("tablist", { name: "Relatório da partida" })).toBeVisible({
    timeout: 60_000,
  });
  return (await page.getByRole("heading", { level: 1 }).textContent()) ?? "";
}
