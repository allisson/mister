import { expect, type Page, test } from "@playwright/test";
import { createCareer, overflowing } from "./app";

test.beforeEach(async ({ page }) => {
  // The page names each match, so the same names give the same matches in every run.
  await page.addInitScript(() => {
    let count = 100;
    crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++count).padStart(12, "0")}`;
  });
});

async function startMatch(page: Page, mode: string) {
  await createCareer(page);
  await page.getByRole("link", { name: "Mais", exact: true }).click();
  await page.getByRole("link", { name: /Partida de exibição/ }).click();
  await page.getByRole("radio", { name: new RegExp(`^${mode}`) }).check();
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Começar partida" }).click();
  await expect(page.getByRole("button", { name: "Pausar" })).toBeVisible();
}

const match = (page: Page) => page.locator("body > div").last();
const clock = (page: Page) => match(page).locator("header b");

const choose = async (page: Page, mode: string) => {
  // A narrow screen has no room for that button, and the one over the field does the same.
  await page
    .getByRole("button", { name: /^(Opções da partida|Lances ampliados)$/ })
    .first()
    .click();
  await page.getByRole("radio", { name: new RegExp(`^${mode}`) }).click();
};

/** Who scored and when, from the top of the final screen. */
const scorers = (page: Page) =>
  page.locator("main li").filter({ hasText: /\d'$/ }).allTextContents();

test("modes, a lost picture and pauses do not change the goals or their order", async ({
  page,
}) => {
  test.slow();
  await startMatch(page, "Lances ampliados");
  const canvas = page.locator("canvas");
  const lost = page.getByText("O 3D parou neste aparelho");
  await expect(canvas.or(lost)).toBeVisible();
  // Some machines have no 3D at all, and then the match already goes on in commentary.
  const has3d = await canvas.isVisible();
  if (has3d) {
    await expect(page.getByText("Carregando o 3D…")).toBeHidden();
    await expect(clock(page)).not.toHaveText("0:00");
    await canvas.evaluate((element: HTMLCanvasElement) =>
      element.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext(),
    );
    await expect(lost).toBeVisible();
    const stopped = await clock(page).textContent();
    await page.waitForTimeout(700);
    await expect(clock(page)).toHaveText(stopped ?? "");
    expect(await overflowing(page)).toEqual([]);

    await page.getByRole("button", { name: "Voltar ao 3D" }).click();
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(700);
    await expect(clock(page)).toHaveText(stopped ?? "");
    await choose(page, "Narração");
    await page.getByRole("button", { name: "Fechar" }).click();
  }
  await page.getByLabel("Velocidade").selectOption("8");
  await match(page).getByRole("button", { name: "Continuar" }).click();
  const told = page.getByRole("tabpanel").getByText(/^Gol (de|contra)/);
  await expect(match(page).getByText("Intervalo", { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  const half = await told.allTextContents();
  await page.waitForTimeout(500);
  expect(await told.allTextContents()).toEqual(half);
  if (has3d) {
    await choose(page, "Lances ampliados");
    await page.getByRole("button", { name: "Fechar" }).click();
    // The button for the viewing mode stays over the picture, and covers nothing in the interval.
    const mode = await page.getByRole("button", { name: "Lances ampliados" }).boundingBox();
    const words = page.getByText("A partida espera por você.").locator("xpath=../*[not(self::h2)]");
    for (const word of await words.all()) {
      const box = await word.boundingBox();
      if (!mode || !box) throw new Error("Nothing on the screen");
      const isApart =
        box.y >= mode.y + mode.height ||
        box.x >= mode.x + mode.width ||
        box.y + box.height <= mode.y;
      expect(isApart, await word.innerText()).toBe(true);
    }
    await choose(page, "Narração");
    await page.getByRole("button", { name: "Fechar" }).click();
  }
  await match(page).getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fim de jogo" })).toBeVisible({
    timeout: 20_000,
  });
  const goals = await told.allTextContents();
  // The last one comes first, so the first half is at the end.
  expect(goals.slice(goals.length - half.length)).toEqual(half);
  const watched = await scorers(page);
  expect(watched.length).toBeGreaterThan(0);
  expect(watched).toHaveLength(goals.length);

  // The same match again, from its name, without watching it.
  await page.reload();
  await expect(page.getByRole("button", { name: "Começar partida" })).toBeVisible();
  await page.evaluate(() => {
    crypto.randomUUID = () => "00000000-0000-4000-8000-000000000101";
  });
  await page.getByRole("radio", { name: /^Resultado instantâneo/ }).check();
  await page.getByRole("button", { name: "Começar partida" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fim de jogo" })).toBeVisible({
    timeout: 20_000,
  });
  expect(await scorers(page)).toEqual(watched);
});

test("leaving asks first and brings back the game as it was", async ({ page }) => {
  await startMatch(page, "Narração");
  await expect(page.locator("#root")).toHaveAttribute("inert");
  await page.getByRole("button", { name: "Sair da partida" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Sair da partida" }).click();
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page.getByRole("button", { name: "Começar partida" })).toBeVisible();
  await page.getByRole("link", { name: "Início" }).click();
  await expect(page.getByText("Técnico: Helena Prado")).toBeVisible();
});
