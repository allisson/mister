import { expect, type Page, test } from "@playwright/test";
import { createCareer, overflowing, waitUntilOffline } from "./app";

const advance = (page: Page) =>
  page.getByRole("banner").getByRole("button", { name: "Continuar" }).click();

async function playMatchday(page: Page, matchday: number) {
  await advance(page);
  const notice = page.getByRole("status").filter({ hasText: `Liga Nacional · Rodada ${matchday}` });
  await expect(notice).toBeVisible({ timeout: 60_000 });
  return notice;
}

/** The cells of the standings, one row per club. */
async function standings(page: Page): Promise<string[][]> {
  const rows = page.getByRole("table", { name: "Classificação" }).locator("tbody tr");
  await expect(rows).toHaveCount(20);
  return rows.evaluateAll((rows) =>
    rows.map((row) => [...row.children].map((cell) => cell.textContent ?? "")),
  );
}

test("38 matchdays offline, closed halfway, end with a champion that survives reopening", async ({
  page,
  context,
}) => {
  test.slow();
  await waitUntilOffline(page);
  await context.setOffline(true);
  await createCareer(page);
  await expect(page.getByText("Próximo jogo · Rodada 1", { exact: true })).toBeVisible();

  for (let matchday = 1; matchday <= 19; matchday++) await playMatchday(page, matchday);
  const before = await page.getByRole("banner").innerText();
  await page.close();
  page = await context.newPage();
  await page.goto("/");
  await expect(page.getByText("Último jogo · Rodada 19", { exact: true })).toBeVisible();
  expect(await page.getByRole("banner").innerText()).toBe(before);

  for (let matchday = 20; matchday <= 37; matchday++) await playMatchday(page, matchday);
  const last = await playMatchday(page, 38);
  await expect(last).toContainText("A Liga Nacional terminou");
  await last.getByRole("link", { name: "Ver mensagem" }).click();
  const winner = page.getByText("Campeão de 2027").locator("+ p");
  const champion = await winner.innerText();
  await page.getByRole("link", { name: "Ver classificação final" }).click();
  await expect(winner).toHaveText(champion);

  const final = await standings(page);
  const column = (index: number) => final.map((cells) => Number(cells[index]));
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  expect(column(2)).toEqual(Array(20).fill(38));
  expect(sum(column(6))).toBe(sum(column(7)));
  expect(sum(column(6))).toBeGreaterThan(0);

  await page.reload();
  await expect(winner).toHaveText(champion);
  expect(await standings(page)).toEqual(final);
});

test("the league fits every screen and is reached from Home, More and the calendar", async ({
  page,
}) => {
  await createCareer(page);
  expect(await overflowing(page)).toEqual([]);
  const notice = await playMatchday(page, 1);
  await expect(notice).toContainText(/(Vitória|Empate|Derrota)\. O clube está em \d+º lugar/);
  expect(await overflowing(page)).toEqual([]);
  await notice.getByRole("link", { name: "Ver rodada" }).click();
  await expect(page.getByLabel("Rodada", { exact: true })).toHaveValue("1");
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Próxima rodada" }).click();
  await expect(page.getByLabel("Rodada", { exact: true })).toHaveValue("2");

  await page.getByRole("link", { name: "Mais", exact: true }).click();
  await page.getByRole("link", { name: /^Liga Nacional/ }).click();
  await standings(page);
  const table = page.getByRole("table", { name: "Classificação" });
  for (const width of [320, 360, 390, 667, 844, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await overflowing(page), `${width} px`).toEqual([]);
    const cut = await table.evaluate((table) =>
      [table.parentElement as HTMLElement, ...table.querySelectorAll<HTMLElement>("th, td, a")]
        .filter((element) => element.scrollWidth > element.clientWidth + 1)
        .map((element) => element.textContent),
    );
    expect(cut, `${width} px`).toEqual([]);
    // A name of one word stays in one line.
    const name = page.getByRole("link", { name: "Anhangabaú", exact: true }).locator("span");
    expect((await name.boundingBox())?.height, `${width} px`).toBeLessThan(25);
  }

  await page.goto("/calendario");
  await page.getByRole("link", { name: /Rodada 2(?!\d)/ }).click();
  await expect(page.getByLabel("Rodada", { exact: true })).toHaveValue("2");
});
