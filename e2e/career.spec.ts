import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createCareer, overflowing } from "./app";

const heading = (name: string) => ({ level: 1, name }) as const;

test("creates a career, explores the world and resumes after a reload", async ({ page }) => {
  await createCareer(page);
  await expect(page.getByRole("heading", heading("Anhangabaú Futebol Clube"))).toBeVisible();
  await expect(page.getByText("26,3 anos")).toBeVisible();
  expect(await overflowing(page)).toEqual([]);

  await page.getByRole("link", { name: "Elenco", exact: true }).click();
  const names = page.getByRole("rowheader");
  await expect(names).toHaveCount(26);
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: /^Ataque/ }).click();
  await expect(names).toHaveCount(5);
  await page.getByRole("button", { name: "Idade" }).click();
  await expect(names.first()).toHaveText("Fernando Xavier");
  await page.getByRole("searchbox", { name: "Buscar jogador" }).fill("XAVIÉR");
  await expect(names).toHaveCount(1);

  await page.getByRole("link", { name: "Fernando Xavier" }).click();
  await expect(page.getByText("17 anos (29/08/2009)")).toBeVisible();
  await expect(page.getByText("Reflexos")).toHaveCount(0);
  expect(await overflowing(page)).toEqual([]);
  await page.goBack();
  await expect(names).toHaveCount(1);

  await page.goto("/clubes");
  await page.getByRole("searchbox").fill("niteroi");
  await page.getByRole("link", { name: /^Enseada/ }).click();
  await expect(page.getByRole("heading", heading("Enseada Atlético Clube"))).toBeVisible();
  await expect(names).toHaveCount(26);
  expect(await overflowing(page)).toEqual([]);

  await page.goto("/");
  await expect(page.getByText("Técnico: Helena Prado")).toBeVisible();
});

test("asks for what is missing before the review", async ({ page }) => {
  await page.goto("/carreiras/nova?etapa=revisao");
  await page.getByLabel("Nome do técnico").fill("Ana");
  await page.getByRole("button", { name: "Revisar" }).click();
  await expect(page.getByRole("alert")).toHaveText("Escolha um clube para continuar.");
});

test("saves, exports, deletes and imports a career", async ({ page }, testInfo) => {
  await createCareer(page);
  await page.goto("/salvamentos");
  await page.getByLabel("Nome do salvamento").fill("Antes de tudo");
  await page.getByRole("button", { name: "Salvar agora" }).click();
  const save = page.getByRole("listitem").filter({ hasText: "Antes de tudo" });
  await save.getByRole("button", { name: "Carregar" }).click();
  await expect(page.getByText("Você voltou a este ponto.")).toBeVisible();
  await expect(page.getByText("Salvamento automático", { exact: true })).toBeVisible();
  expect(await overflowing(page)).toEqual([]);

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar como está agora" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("helena-prado-anhangabau-futebol-clube.mister");
  const file = testInfo.outputPath("career.mister");
  await download.saveAs(file);

  await page.goto("/carreiras");
  await page.getByRole("button", { name: "Apagar" }).click();
  const dialog = page.getByRole("dialog", { name: "Apagar esta carreira?" });
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Apagar" }).click();
  await dialog.getByRole("button", { name: "Apagar" }).click();
  await expect(page.getByText("Nenhuma carreira neste aparelho.")).toBeVisible();

  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByText("Técnico: Helena Prado")).toBeVisible();
  await expect(page.getByText("Carreira importada.")).toBeVisible();

  await page.goto("/carreiras");
  await page.locator('input[type="file"]').setInputFiles({
    name: "not-a-career.mister",
    mimeType: "application/octet-stream",
    buffer: readFileSync(new URL(import.meta.url)),
  });
  await expect(page.getByText("Este arquivo não é uma carreira do Mister")).toBeVisible();
  await expect(page.getByText("Aberta agora")).toBeVisible();
});

test("offers the state from before an update", async ({ page }) => {
  await createCareer(page);
  // Version 1 of the format had no queue or messages.
  await page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await done(indexedDB.open("mister"));
    const store = database.transaction("contents", "readwrite").objectStore("contents");
    for (const { id, json } of await done(store.getAll())) {
      const { queue, messages, ...career } = JSON.parse(json);
      await done(store.put({ id, json: JSON.stringify({ ...career, schemaVersion: 1 }) }));
    }
    database.close();
  });
  await page.goto("/salvamentos");
  const save = page.getByRole("listitem").filter({ hasText: "Antes da atualização" });
  const downloading = page.waitForEvent("download");
  await save.getByRole("button", { name: "Exportar" }).click();
  await downloading;
  await save.getByRole("button", { name: "Carregar" }).click();
  await expect(page.getByText("Você voltou a este ponto.")).toBeVisible();
  await expect(save).toBeVisible();
  expect(await overflowing(page)).toEqual([]);
});

test("a second tab only reads, and can take over after the first closes", async ({
  page,
  context,
}) => {
  await createCareer(page);
  const second = await context.newPage();
  await second.goto("/salvamentos");
  await expect(second.getByText("Somente leitura")).toBeVisible();
  await expect(second.getByRole("button", { name: "Salvar agora" })).toBeDisabled();
  await page.close();
  await expect(async () => {
    await second.getByRole("button", { name: "Tentar de novo" }).click();
    await expect(second.getByText("Somente leitura")).toBeHidden({ timeout: 500 });
  }).toPass();
  await expect(second.getByRole("button", { name: "Salvar agora" })).toBeEnabled();
});
