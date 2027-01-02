import { expect, test } from "@playwright/test";
import { askResult, goToMatch, overflowing } from "./app";

test("a career in the Série D starts from the state, and shows its group and its rules", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/carreiras/nova");
  await page.getByLabel("Nome do técnico").fill("Ana");
  await page.getByRole("link", { name: "Escolher clube" }).click();
  const clubs = page.getByRole("main").getByRole("listitem");
  await expect(page.getByText("196 clubes")).toBeVisible();
  await page.getByRole("button", { name: "Série A" }).click();
  await expect(clubs).toHaveCount(20);
  // A state looks in every division, and then one of them narrows it.
  await page.getByRole("combobox", { name: "Estado" }).selectOption("Paraíba");
  await expect(clubs).toHaveCount(7);
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(4);
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Série D" }).click();
  await expect(clubs).toHaveCount(4);
  await page.getByRole("link", { name: /^Espinharas/ }).click();
  await page.getByRole("button", { name: "Revisar" }).click();
  await page.getByRole("button", { name: "Criar carreira" }).click();
  await expect(page.getByRole("heading", { name: "Liga Nacional Série D" })).toBeVisible();

  await goToMatch(page);
  await expect(page.getByText(/^Liga Nacional Série D · Rodada 1 · /)).toBeVisible();
  await askResult(page);
  await page.getByRole("tab", { name: "Rodada" }).click();
  await expect(page.getByRole("table", { name: "Classificação" }).locator("tbody tr")).toHaveCount(
    5,
  );

  await page.goto("/competicoes");
  await expect(clubs).toHaveCount(5);
  await page.getByRole("link", { name: /^Liga Nacional Série D .* a sua$/ }).click();
  const group = page.getByRole("combobox", { name: "Grupo" });
  await expect(group.locator("option:checked")).toHaveText(/^Grupo [A-P] \(o seu\)$/);
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(6);
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Mata-mata" }).click();
  await expect(page.getByText("Esta fase ainda não começou.")).toBeVisible();
  await page.getByRole("link", { name: /^Regulamento/ }).click();
  await expect(page.getByRole("heading", { name: "Regulamento da Série D" })).toBeVisible();
  await expect(page.getByText("Oficial", { exact: true })).toBeVisible();
  await expect(page.getByText("Aproximação", { exact: true })).toBeVisible();
  expect(await overflowing(page)).toEqual([]);
});
