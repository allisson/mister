import { expect, test } from "@playwright/test";
import { overflowing } from "./app";

const screens = [
  { path: "/", title: "Início", heading: "Assuma um clube" },
  { path: "/elenco", title: "Elenco" },
  { path: "/tatica", title: "Tática" },
  { path: "/calendario", title: "Calendário" },
  { path: "/mais", title: "Mais" },
  { path: "/carreiras", title: "Carreiras" },
  { path: "/carreiras/nova", title: "Nova carreira" },
  { path: "/exibicao", title: "Partida de exibição" },
  { path: "/pacotes", title: "Pacotes de dados" },
  { path: "/configuracoes", title: "Configurações" },
  { path: "/nao-existe", title: "Página não encontrada" },
];

for (const { path, title, heading = title } of screens) {
  test(`${path} opens directly without horizontal scrolling`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page).toHaveTitle(`${title} · Mister`);

    expect(await overflowing(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("navigation reaches every destination with touch-sized targets", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Navegação principal" });

  for (const { path, title, heading = title } of screens.slice(0, 5)) {
    const link = nav.getByRole("link", { name: title });
    await expect(link).toBeInViewport({ ratio: 1 });
    const box = await link.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await link.click();
    await expect(page).toHaveURL(path);
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
});

test("keyboard reaches the content and navigation with visible focus", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "webkit", "Safari skips links on Tab by default");
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skipLink = page.getByRole("link", { name: "Pular para o conteúdo" });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeInViewport();

  await page.keyboard.press("Tab");
  const home = page.getByRole("link", { name: "Início", exact: true });
  await expect(home).toBeFocused();
  await expect(home).toHaveCSS("outline-style", "solid");

  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/elenco");
});

test("theme follows the system, can be overridden and survives a reload", async ({ page }) => {
  const light = "rgb(243, 246, 250)";
  const dark = "rgb(10, 19, 34)";
  const body = page.locator("body");

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/configuracoes");
  await expect(body).toHaveCSS("background-color", dark);

  await page.getByRole("radio", { name: "Claro" }).check();
  await expect(body).toHaveCSS("background-color", light);
  await page.reload();
  await expect(body).toHaveCSS("background-color", light);
  await expect(page.getByRole("radio", { name: "Claro" })).toBeChecked();

  await page.getByRole("radio", { name: "Sistema" }).check();
  await expect(body).toHaveCSS("background-color", dark);
});

test("manifest and its icons are served", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href ?? "")).json();
  expect(manifest).toMatchObject({ name: "Mister", lang: "pt-BR", display: "standalone" });

  for (const icon of manifest.icons) {
    const response = await request.get(icon.src);
    expect(response.headers()["content-type"]).toBe("image/png");
    const png = await response.body();
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
  }
});
