import { expect, type Page, test } from "@playwright/test";
import { createCareer, overflowing } from "./app";

const players = (page: Page) => page.getByRole("main").getByRole("link", { name: /anos/ });

test("the market is searched, filtered, watched and compared", async ({ page }) => {
  await createCareer(page);
  await page.goto("/mercado");
  await expect(players(page).first()).toBeVisible();
  expect(await overflowing(page)).toEqual([]);

  const stars = page.getByRole("button", { name: /^Observar / });
  for (const index of [0, 1]) {
    await stars.nth(index).click();
    await expect(stars.nth(index)).toHaveAttribute("aria-pressed", "true");
  }
  await page.getByRole("link", { name: "Observados" }).click();
  await expect(stars).toHaveCount(2);
  await page.getByRole("link", { name: "Comparar observados" }).click();
  await expect(page.getByRole("columnheader")).not.toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Tirar / })).toHaveCount(2);
  expect(await overflowing(page)).toEqual([]);

  await page.goto("/mercado/filtros");
  await page.getByLabel("Situação").selectOption({ label: "Livres, sem clube" });
  await page.getByLabel("Posição").selectOption({ label: "Goleiro" });
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("link", { name: /^Ver \d+ jogador/ }).click();
  await expect(players(page).first()).toContainText("GOL");
  await expect(players(page).first()).toContainText("Sem clube");
  const filtered = page.url();
  await page.reload();
  await expect(players(page).first()).toContainText("Sem clube");
  expect(page.url()).toBe(filtered);
});

test("an offer holds the money until it is given up", async ({ page }) => {
  await createCareer(page);
  await page.goto("/mercado");
  await players(page).first().click();
  await page.getByRole("link", { name: "Fazer proposta" }).click();
  const fee = page.getByLabel("Valor da proposta", { exact: true });
  const send = page.getByRole("button", { name: "Enviar proposta" });
  await fee.fill("900000000");
  await expect(page.getByText("Passa da sua verba")).toBeVisible();
  await expect(send).toBeDisabled();
  await fee.fill("1000000");
  expect(await overflowing(page)).toEqual([]);
  await send.click();
  await expect(page.getByText("Esperando resposta")).toBeVisible();
  await expect(page.getByText(/−\s*R\$\s*1\s*mi/)).toBeVisible();
  expect(await overflowing(page)).toEqual([]);
  await page
    .getByRole("main")
    .getByRole("link", { name: /Compra/ })
    .click();
  await page.getByRole("button", { name: "Desistir" }).click();
  await expect(page.getByText("Nenhuma negociação em andamento.")).toBeVisible();
});

test("a free player gets terms and answers, and another player is let go", async ({ page }) => {
  await createCareer(page);
  await page.goto("/mercado/filtros");
  await page.getByLabel("Situação").selectOption({ label: "Livres, sem clube" });
  await page.getByRole("link", { name: /^Ver \d+ jogador/ }).click();
  await players(page).first().click();
  await page.getByRole("link", { name: "Oferecer contrato" }).click();
  await expect(page.getByText(/Deve aceitar|Está em dúvida|Deve recusar/)).toBeVisible();
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Enviar termos" }).click();
  await expect(page.getByText("Jogador decide")).toBeVisible();
  await page.getByRole("banner").getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("link", { name: "Ver mensagem" })).toBeVisible();
  await expect(page.getByRole("banner")).toContainText(/[234] jan 2027/);

  await page.goto("/contratos");
  const assistant = page.getByRole("checkbox", { name: /Auxiliar renova contratos/ });
  await expect(assistant).not.toBeChecked();
  await assistant.click();
  await expect(assistant).toBeChecked();
  expect(await overflowing(page)).toEqual([]);

  const first = players(page).first();
  const path = await first.getAttribute("href");
  await first.click();
  await expect(page.getByRole("link", { name: "Dispensar" })).toBeVisible();
  const name = (await page.getByRole("heading", { level: 1 }).textContent()) ?? "";
  const forSale = page.getByRole("button", { name: "À venda" });
  await forSale.click();
  await expect(forSale).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Dispensar" }).click();
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Dispensar" }).click();
  await expect(page.getByText(`${name} foi dispensado.`)).toBeVisible();
  await page.goto(path ?? "");
  await expect(page.getByRole("link", { name: "Oferecer contrato" })).toBeVisible();
});
