import { expect, type Page, test } from "@playwright/test";
import {
  askResult,
  createCareer,
  goToMatch,
  overflowing,
  reportedScore,
  waitUntilOffline,
} from "./app";

async function playMatchday(page: Page) {
  await goToMatch(page);
  return askResult(page);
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
  test.setTimeout(240_000);
  await waitUntilOffline(page);
  await context.setOffline(true);
  await createCareer(page);
  await expect(page.getByText("Próximo jogo · Rodada 1", { exact: true })).toBeVisible();

  for (let matchday = 1; matchday <= 19; matchday++) await playMatchday(page);
  const before = await page.getByRole("banner").innerText();
  await page.close();
  page = await context.newPage();
  await page.goto("/");
  await expect(page.getByText("Último jogo · Rodada 19", { exact: true })).toBeVisible();
  expect(await page.getByRole("banner").innerText()).toBe(before);

  for (let matchday = 20; matchday <= 37; matchday++) await playMatchday(page);
  await playMatchday(page);
  await expect(page.getByText("A Liga Nacional Série A 2027 terminou")).toBeVisible();
  await page.getByRole("link", { name: "Ver fim da temporada" }).click();
  const winner = page.getByRole("heading", { level: 1, name: /é o campeão$/ });
  const champion = await winner.innerText();
  await expect(
    page
      .getByText("Seu artilheiro")
      .or(page.getByText(/^Artilheiro, /))
      .first(),
  ).toBeVisible();
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("link", { name: "Histórico" }).click();
  await expect(page.getByRole("link", { name: /^2027 · .* campeão/ })).toBeVisible();
  await page.getByRole("link", { name: /^2027 · / }).click();
  await expect(winner).toHaveText(champion);
  await page.getByRole("link", { name: "Ver completa" }).click();

  const final = await standings(page);
  const column = (index: number) => final.map((cells) => Number(cells[index]));
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  expect(column(2)).toEqual(Array(20).fill(38));
  expect(sum(column(6))).toBe(sum(column(7)));
  expect(sum(column(6))).toBeGreaterThan(0);

  await page.reload();
  await expect(page.getByText("Campeão de 2027")).toBeVisible();
  expect(await standings(page)).toEqual(final);
  await page.getByRole("link", { name: "Artilheiros" }).click();
  await expect(page.getByRole("table", { name: "Artilheiros" }).locator("tbody tr")).toHaveCount(
    20,
  );
  expect(await overflowing(page)).toEqual([]);
});

test("the league fits every screen and is reached from Home, More and the calendar", async ({
  page,
}) => {
  await createCareer(page);
  expect(await overflowing(page)).toEqual([]);
  await playMatchday(page);
  await page.getByRole("tab", { name: "Rodada" }).click();
  await page.getByRole("link", { name: "Ver rodada" }).click();
  await expect(page.getByRole("combobox", { name: "Rodada", exact: true })).toHaveValue("1");
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Próxima rodada" }).click();
  await expect(page.getByRole("combobox", { name: "Rodada", exact: true })).toHaveValue("2");

  await page.getByRole("link", { name: "Mais", exact: true }).click();
  await page.getByRole("link", { name: /^Competições/ }).click();
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("link", { name: /^Liga Nacional Série A/ }).click();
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
  await expect(page.getByRole("combobox", { name: "Rodada", exact: true })).toHaveValue("2");
});

test("a match left halfway goes on from there, and ends as the instant result says", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await createCareer(page);
  await goToMatch(page);
  for (const width of [320, 390, 844, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await overflowing(page), `${width} px`).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByRole("radio", { name: /^Narração/ }).check();
  await page.getByRole("button", { name: "Jogar" }).click();
  const screen = page.locator("body > div").last();
  const clock = screen.locator("header b");
  await page.getByLabel("Velocidade").selectOption("8", { timeout: 30_000 });
  await expect(clock).toHaveText(/^2\d:/, { timeout: 20_000 });
  await page.getByRole("tab", { name: "Rodada" }).click();
  await expect(page.getByRole("heading", { name: "Classificação neste momento" })).toBeVisible();
  expect(await overflowing(page)).toEqual([]);

  // Closed without leaving: the last minute that was shown is there.
  await page.close();
  page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Continuar" })).toBeHidden();
  await page.getByRole("banner").getByRole("link", { name: "Voltar" }).click();
  await expect(page.getByRole("heading", { name: "Partida em andamento" })).toBeVisible();
  await expect(page.getByText(/^[123]\d:\d\d/)).toBeVisible();
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("radio", { name: /^Narração/ }).check();
  await page.getByRole("button", { name: "Voltar à partida" }).click();
  const again = page.locator("body > div").last();
  await page.getByLabel("Velocidade").selectOption("16", { timeout: 30_000 });
  await expect(again.locator("header b")).toHaveText(/^[123]\d:/);
  await again.getByRole("button", { name: "Continuar" }).click();
  await expect(again.getByText("Intervalo", { exact: true })).toBeVisible({ timeout: 20_000 });
  await again.getByRole("button", { name: "Continuar" }).click();
  const watched = await reportedScore(page);
  await expect(page.getByText(/^Próximo jogo em .+ contra \p{Lu}/u)).toBeVisible();
  for (const tab of [/^(Estatísticas|Números)$/, "Times", "Rodada", "Resumo"]) {
    await page.getByRole("tab", { name: tab }).click();
    for (const width of [320, 390, 844, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      expect(await overflowing(page), `${tab} ${width} px`).toEqual([]);
    }
  }

  // Back to the kickoff, the same match without watching it.
  await page.goto("/salvamentos");
  await page.getByRole("button", { name: "Carregar" }).nth(1).click();
  await expect(page.getByText(/^Você voltou a este ponto/)).toBeVisible();
  await page.goto("/jogo");
  expect(await askResult(page)).toBe(watched);
});
