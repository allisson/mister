import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { createCareer, overflowing } from "./app";

test.beforeEach(async ({ page }) => {
  // The page names each match, so the same names give the same matches in every run.
  await page.addInitScript(() => {
    let count = 100;
    crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++count).padStart(12, "0")}`;
  });
});

const slot = (page: Page, number: number) => page.locator(`[data-slot="${number}"]`);
const nameIn = async (place: Locator) =>
  (await place.getAttribute("aria-label"))?.split(/[:,] /)[1] ?? "";
const notice = (page: Page) => page.getByRole("status");

async function openTactics(page: Page) {
  await createCareer(page);
  await page.getByRole("link", { name: "Tática", exact: true }).click();
  await expect(slot(page, 10)).toBeVisible();
}

async function drag(page: Page, from: Locator, to: { x: number; y: number }) {
  const box = await from.boundingBox();
  if (!box) throw new Error("Nothing to drag");
  await page.mouse.move(box.x + box.width / 2, box.y + 22);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y - 30, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

test("the lineup changes by touch, keyboard and dragging, and is still there later", async ({
  page,
}) => {
  await openTactics(page);
  expect(await overflowing(page)).toEqual([]);
  const [striker, back] = [await nameIn(slot(page, 9)), await nameIn(slot(page, 1))];

  // Two taps, and back.
  await slot(page, 9).click();
  await slot(page, 1).click();
  await expect(slot(page, 1)).toHaveAttribute("aria-label", new RegExp(`${striker}, nunca jogou`));
  await expect(notice(page).first()).toContainText("fora de posição");
  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(slot(page, 1)).toHaveAttribute("aria-label", new RegExp(back));

  // The keyboard moves a place until it is another position.
  await slot(page, 5).focus();
  for (let count = 0; count < 6; count++) await page.keyboard.press("ArrowUp");
  await expect(slot(page, 5)).toHaveAttribute("aria-label", /^Ponta esquerda/);
  await expect(slot(page, 5)).toBeFocused();
  await expect(page.getByLabel("Formação", { exact: true })).toHaveValue("");

  // One shirt over another.
  await slot(page, 9).evaluate((element) => element.scrollIntoView({ block: "center" }));
  const other = await slot(page, 10).boundingBox();
  const second = await nameIn(slot(page, 10));
  if (!other) throw new Error("No place");
  await drag(page, slot(page, 9), { x: other.x + other.width / 2, y: other.y + 22 });
  await expect(slot(page, 10)).toHaveAttribute("aria-label", new RegExp(striker));
  await expect(slot(page, 9)).toHaveAttribute("aria-label", new RegExp(second));

  await page.getByLabel("Formação", { exact: true }).selectOption("3-5-2");
  await page.getByRole("button", { name: "Auxiliar escala" }).click();
  await expect(page.getByText("O auxiliar montou o time")).toBeVisible();
  const names = () => page.locator("[data-slot]").evaluateAll((all) => all.map((e) => e.ariaLabel));
  const chosen = await names();
  await page.getByRole("tab", { name: "Instruções" }).click();
  await page.getByRole("radio", { name: "Aberta" }).check();
  await expect(page.getByText("Estica o adversário.")).toBeVisible();
  expect(await overflowing(page)).toEqual([]);

  // Leaving the screen at once does not lose the last change.
  await page.getByRole("link", { name: "Início", exact: true }).click();
  await page.getByRole("link", { name: "Tática", exact: true }).click();
  await expect(slot(page, 10)).toBeVisible();
  await page.reload();
  await expect(slot(page, 10)).toBeVisible();
  expect(await names()).toEqual(chosen);
  await page.getByRole("tab", { name: "Instruções" }).click();
  await expect(page.getByRole("radio", { name: "Aberta" })).toBeChecked();
});

test("a lineup says why it cannot play, and then no match starts", async ({ page }) => {
  await openTactics(page);
  await page
    .getByRole("button", { name: /^Levar .* ao banco$/ })
    .first()
    .click();
  await expect(page.getByRole("alert")).toContainText("O banco tem 13 jogadores. O limite é 12.");
  await page.getByRole("link", { name: "Mais", exact: true }).click();
  await page.getByRole("link", { name: /Partida de exibição/ }).click();
  await expect(page.getByRole("alert")).toContainText("Esta escalação não pode jogar");
  await expect(page.getByRole("button", { name: "Começar partida" })).toBeDisabled();
  await page.getByRole("main").getByRole("link", { name: "Tática" }).click();
  await page
    .getByRole("button", { name: /^Tirar .* do banco$/ })
    .first()
    .click();
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a tactic goes to a file and comes back, and a wrong file changes nothing", async ({
  page,
}) => {
  await openTactics(page);
  await slot(page, 10).click();
  await page.getByRole("button", { name: "Função e instruções" }).click();
  await page.getByLabel("Função", { exact: true }).selectOption("falseNine");
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Pronto" }).click();

  const manage = () => page.getByRole("button", { name: "Gerenciar táticas" }).click();
  await manage();
  expect(await overflowing(page)).toEqual([]);
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar a atual" }).click();
  const file = await downloading;
  expect(file.suggestedFilename().normalize()).toBe("Padrão.mister-tactic");
  const text = await readFile(await file.path(), "utf8");
  expect(text).toContain("falseNine");
  expect(text).not.toContain("PERSON");

  const choose = (name: string, content: string) =>
    page
      .getByRole("dialog")
      .locator("input[type=file]")
      .setInputFiles({ name, mimeType: "application/octet-stream", buffer: Buffer.from(content) });
  await choose("x.mister-tactic", text.replace("falseNine", "goalHanger"));
  await expect(page.getByRole("alert")).toContainText("está incompleta ou foi alterada");
  await choose("padrao.mister-tactic", text.replace("Padrão", "De volta"));
  await expect(page.getByRole("dialog")).toContainText("De volta");
  await page.getByRole("button", { name: "Importar", exact: true }).click();
  const tactics = page.getByLabel("Tática em uso").locator("option");
  await expect(tactics).toHaveText(["Padrão · 4-4-2", "De volta · 4-4-2"]);

  await manage();
  await page.getByRole("button", { name: "Excluir a atual" }).click();
  await page.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(tactics).toHaveText(["De volta · 4-4-2"]);
  await expect(slot(page, 10)).toHaveAttribute("aria-label", /Falso nove/);
});

test("a change during the match keeps what happened and comes on once", async ({ page }) => {
  test.slow();
  await openTactics(page);
  await page.goto("/exibicao");
  await page.getByRole("radio", { name: /^Narração/ }).check();
  await page.getByRole("button", { name: "Começar partida" }).click();
  const match = page.locator("body > div").last();
  const clock = match.locator("header b");
  await expect(clock).toHaveText(/^1\d:/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Mudar o time" }).click();
  const dialog = page.getByRole("dialog");
  const team = dialog.getByRole("listitem").getByRole("button");
  await expect(team).toHaveCount(11);
  expect(await overflowing(page)).toEqual([]);
  const stopped = await clock.textContent();
  const told = page.getByRole("tabpanel").getByRole("listitem");
  const before = await told.allTextContents();

  await team.last().click();
  const name = await team.first().locator("span").first().textContent();
  await team.first().click();
  await expect(dialog.getByText("4 de 5 restantes")).toBeVisible();
  await dialog.getByRole("tab", { name: "Tática" }).click();
  await dialog.getByRole("button", { name: "Abrir formação e funções" }).click();
  await dialog.getByLabel("Formação", { exact: true }).selectOption("4-3-3");
  expect(await overflowing(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Pronto" }).click();
  await expect(clock).toHaveText(stopped ?? "");
  await dialog.getByRole("button", { name: "Aplicar e continuar" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  await page.getByLabel("Velocidade").selectOption("8");
  const interval = match.getByText("Intervalo", { exact: true });
  await expect(interval).toBeVisible({ timeout: 20_000 });
  const after = await told.allTextContents();
  expect(after.slice(-before.length)).toEqual(before);
  expect(after.filter((text) => text.includes(`entra ${name}`))).toHaveLength(1);

  // The tactic of the career is still the same.
  await page.getByRole("button", { name: "Sair da partida" }).click();
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page.getByText("Padrão · 4-4-2")).toBeVisible();
});
