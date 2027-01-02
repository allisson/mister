import { expect, type Page, test } from "@playwright/test";
import { createCareer, overflowing } from "./app";

/** The assistant plays the whole season of the club, each match in the full engine. */
const seasonTimeout = 150_000;

/** Goes past the league, which stops at each match of the club. */
async function holidayUntil(page: Page, date: string) {
  await page.goto("/calendario");
  await page.getByRole("button", { name: "Tirar férias" }).click();
  await page.getByLabel("Voltar em").fill(date);
  await page.getByRole("button", { name: "Sair de férias" }).click();
  await expect(page.getByText("Você voltou das férias")).toBeVisible({ timeout: seasonTimeout });
}

/** Presses Continue until that day. News of the market can stop the calendar before. */
async function continueTo(page: Page, date: string) {
  const header = page.getByRole("banner");
  const go = header.getByRole("button", { name: "Continuar" });
  await expect(async () => {
    if (!(await header.innerText()).includes(date)) await go.click({ timeout: 1000 });
    await expect(header).toContainText(date, { timeout: 2000 });
  }).toPass({ timeout: 60_000 });
}

test("Continue can be interrupted, resumes after a reload and stops before contracts end", async ({
  page,
}) => {
  test.setTimeout(seasonTimeout + 60_000);
  await createCareer(page);
  const header = page.getByRole("banner");
  const go = header.getByRole("button", { name: "Continuar" });
  await expect(go).toBeInViewport({ ratio: 1 });
  expect(await overflowing(page)).toEqual([]);

  await go.click();
  await expect(page.getByText(/Próxima parada: 3[01] jan 2027/)).toBeVisible();
  // Any later day will do: a whole month can go by between two looks at the page.
  await expect(header).not.toContainText(/\b1 jan 2027/);
  expect(await overflowing(page)).toEqual([]);
  await expect(async () => {
    // An offer can stop the calendar before the button is pressed.
    if (await go.isVisible()) await go.click({ timeout: 1000 });
    await header.getByRole("button", { name: "Parar" }).click({ timeout: 1000 });
  }).toPass();
  await expect(go).toBeVisible();
  const date = await header.innerText();
  await page.reload();
  await expect(go).toBeVisible();
  expect(await header.innerText()).toBe(date);

  await holidayUntil(page, "2027-11-29");
  await page.getByRole("link", { name: "Ver mensagens" }).click();
  await page.getByRole("button", { name: "Marcar todas como lidas" }).click();
  await expect(page.getByText("Nova", { exact: true })).toHaveCount(0);
  await page.goto("/");
  await continueTo(page, "1 dez 2027");
  await expect(page.getByRole("link", { name: "Ver mensagem" })).toBeVisible();
  expect(await overflowing(page)).toEqual([]);
  await page.reload();
  await expect(page.getByText("Nova", { exact: true })).not.toHaveCount(0);
  await page.getByRole("link", { name: /^Contratos perto do fim/ }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "até 31/12/2027" })).not.toHaveCount(0);
  expect(await overflowing(page)).toEqual([]);
  await page.goto("/");

  // Nobody asked the assistant to renew, so they leave.
  await continueTo(page, "31 dez 2027");
  await expect(page.getByText("Fim de contrato").first()).toBeVisible();
  await continueTo(page, "1 jan 2028");
  await expect(page.getByText("Começou 2028").first()).toBeVisible();
  await page.goto("/mensagens");
  await expect(page.getByText("Nova", { exact: true })).not.toHaveCount(0);
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Marcar todas como lidas" }).click();
  await expect(page.getByText("Nova", { exact: true })).toHaveCount(0);
});

test("a holiday goes past the notices and comes back on the chosen day", async ({ page }) => {
  test.setTimeout(seasonTimeout + 60_000);
  await createCareer(page);
  await page.getByRole("link", { name: "Calendário" }).click();
  await expect(page.getByText("4 jogadores do elenco").first()).toBeVisible();
  expect(await overflowing(page)).toEqual([]);
  await page.getByRole("button", { name: "Tirar férias" }).click();
  const dialog = page.getByRole("dialog", { name: "Tirar férias" });
  await expect(dialog).toBeInViewport({ ratio: 1 });
  const leave = dialog.getByRole("button", { name: "Sair de férias" });
  await expect(leave).toBeDisabled();
  await dialog.getByLabel("Voltar em").fill("2029-01-01");
  await expect(leave).toBeDisabled();
  await dialog.getByLabel("Voltar em").fill("2027-12-05");
  expect(await overflowing(page)).toEqual([]);
  await leave.click();
  await expect(page.getByText("Volta em 5 dez 2027")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tirar férias" })).toBeHidden();
  await expect(page.getByText("Você voltou das férias")).toBeVisible({ timeout: seasonTimeout });
  await expect(page.getByText(/^\d+ mensagens novas\.$/)).toBeVisible();
  await expect(page.getByRole("banner")).toContainText("5 dez 2027");

  await page.goto("/salvamentos");
  await expect(page.getByText("Salvamento automático", { exact: true })).toHaveCount(1);
});
