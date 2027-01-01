import { expect, type Page, test } from "@playwright/test";
import { createCareer, overflowing } from "./app";

function pack(id: string, name: string, clubs: object[]) {
  const manifest = {
    id,
    name,
    version: "1.0.0",
    schemaVersion: 1,
    baseId: "mister-br-2027",
    dependencies: [],
  };
  return {
    name: `${id}.json`,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ manifest, clubs })),
  };
}

const first = pack("teste.um", "Cores de Teste", [
  { id: "BRA-CLUB-0003", primaryColor: "#8C2F39", name: "Cafezal de Teste" },
]);
const second = pack("teste.dois", "Outras Cores", [
  { id: "BRA-CLUB-0003", primaryColor: "#6F4518" },
]);

const choose = (page: Page, file: typeof first) =>
  page.locator('input[type="file"]').setInputFiles(file);

test("previews, installs, orders and removes packs", async ({ page }) => {
  await page.goto("/pacotes");
  await choose(page, first);
  await expect(page.getByText("Nada foi instalado ainda.")).toBeVisible();
  await expect(page.getByText("1 item muda")).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByText("Nenhum pacote instalado.")).toBeVisible();

  for (const file of [first, second]) {
    await choose(page, file);
    if (file === second) await expect(page.getByText("1 conflito com outro pacote")).toBeVisible();
    expect(await overflowing(page)).toEqual([]);
    await expect(page.getByRole("button", { name: "Instalar" })).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Instalar" }).click();
    await expect(page.getByText("Pacote instalado.", { exact: true })).toBeVisible();
  }
  const packs = page.getByRole("main").getByRole("listitem");
  await expect(packs).toHaveText([/^Cores de Teste/, /^Outras Cores/]);
  await page.getByRole("button", { name: "Descer Cores de Teste" }).click();
  await expect(packs).toHaveText([/^Outras Cores/, /^Cores de Teste/]);
  expect(await overflowing(page)).toEqual([]);

  await page.getByRole("button", { name: "Remover Outras Cores" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remover" }).click();
  await expect(packs).toHaveText([/^Cores de Teste/]);

  await createCareer(page, { club: "Cafezal de Teste" });
  await page.goto("/pacotes");
  await page.getByRole("button", { name: "Remover Cores de Teste" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remover" }).click();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Cafezal de Teste" })).toBeVisible();
});

test("the message of success takes one row and leaves with the screen", async ({ page }) => {
  await page.goto("/pacotes");
  await choose(page, first);
  await page.getByRole("button", { name: "Instalar" }).click();
  const message = page.getByRole("status").filter({ hasText: "Pacote instalado." });
  expect((await message.boundingBox())?.height).toBeLessThanOrEqual(64);
  await page.getByRole("link", { name: "Início" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(message).toBeHidden();
});

test("explains why a pack is refused and changes nothing", async ({ page }) => {
  await page.goto("/pacotes");
  await choose(page, pack("teste.ruim", "Ruim", [{ id: "BRA-CLUB-0003", primaryColor: "marrom" }]));
  await expect(page.getByText("Este pacote não pode ser instalado")).toBeVisible();
  await expect(page.getByText("clubs · BRA-CLUB-0003 · primaryColor")).toBeVisible();
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Pacotes de dados" }).click();
  await expect(page.getByText("Nenhum pacote instalado.")).toBeVisible();
});

test("accepts a file dropped on the page", async ({ page }) => {
  await page.goto("/pacotes");
  const transfer = await page.evaluateHandle((text) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], "pack.json", { type: "application/json" }));
    return transfer;
  }, first.buffer.toString());
  await page.getByTestId("drop-area").dispatchEvent("drop", { dataTransfer: transfer });
  await expect(page.getByRole("heading", { level: 1, name: "Cores de Teste" })).toBeVisible();
});
