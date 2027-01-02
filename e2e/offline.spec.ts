import { cp, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { preview } from "vite";
import { createCareer, waitUntilOffline } from "./app";

test("after setup, everything works without a network", async ({ page, context }) => {
  await waitUntilOffline(page);
  await context.setOffline(true);
  // A new page, as when the app is opened again in airplane mode.
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("/pacotes");
  await reopened.locator('input[type="file"]').setInputFiles({
    name: "pack.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        manifest: {
          id: "teste.offline",
          version: "1.0.0",
          schemaVersion: 1,
          baseId: "mister-br-2027",
          dependencies: [],
        },
        players: [{ id: "BRA-PERSON-00001", name: "Goleiro do Pacote" }],
      }),
    ),
  });
  await reopened.getByRole("button", { name: "Instalar" }).click();
  await expect(reopened.getByText("Pacote instalado.", { exact: true })).toBeVisible();
  await createCareer(reopened);
  await reopened.getByRole("link", { name: "Elenco", exact: true }).click();
  await expect(reopened.getByRole("rowheader")).toHaveCount(26);
  await reopened.getByRole("link", { name: "Goleiro do Pacote" }).click();
  await expect(reopened.getByText("Reflexos")).toBeVisible();
  await reopened.reload();
  await expect(
    reopened.getByRole("heading", { level: 1, name: "Goleiro do Pacote" }),
  ).toBeVisible();

  await reopened.goto("/exibicao");
  await reopened.getByRole("button", { name: "Começar partida" }).click();
  await expect(reopened.getByText("Carregando o 3D…")).toBeHidden();
  await expect(reopened.getByRole("button", { name: "Pausar" })).toBeVisible();
});

test("a new version waits for the user or for the game to close", async ({
  page,
  context,
}, testInfo) => {
  test.slow();
  // A copy of the built app, where the test can publish new versions.
  const outDir = testInfo.outputPath("dist");
  await cp(fileURLToPath(new URL("../apps/web/dist", import.meta.url)), outDir, {
    recursive: true,
  });
  const server = await preview({
    configFile: false,
    logLevel: "error",
    build: { outDir },
    preview: { port: 0 },
  });
  const origin = server.resolvedUrls?.local[0] ?? "";
  const worker = `${outDir}/sw.js`;
  const code = await readFile(worker, "utf8");
  /** The version becomes active on this message. Another one holds it back, as a slow browser. */
  async function publish(version: string, message = "SKIP_WAITING") {
    const html = `${outDir}/index.html`;
    const text = await readFile(html, "utf8");
    await writeFile(html, text.replace(/<html[^>]*>/, `<html lang="pt-BR" data-v="${version}">`));
    const entry = code.match(/\{[^{}]*url:"index.html"[^{}]*\}/)?.[0] ?? "";
    expect(entry).toContain("revision");
    expect(code).toContain('"SKIP_WAITING"');
    await writeFile(
      worker,
      code
        .replace(entry, `{url:"index.html",revision:"${version}"}`)
        .replace('"SKIP_WAITING"', JSON.stringify(message)),
    );
  }
  const html = page.locator("html");
  const notice = page.getByText("Versão nova disponível");

  try {
    await page.goto(origin);
    await expect(page.getByText("Pronto para uso offline")).toBeVisible();
    await createCareer(page, { origin });

    await publish("2");
    await page.reload();
    await expect(notice).toBeVisible();
    await expect(html).not.toHaveAttribute("data-v");
    await page.getByRole("button", { name: "Atualizar agora" }).click();
    await expect(html).toHaveAttribute("data-v", "2");
    await expect(page.getByText("Técnico: Helena Prado")).toBeVisible();
    await expect(notice).toBeHidden();

    // While the browser does not change the version, the user knows and keeps playing.
    await publish("3", "GO");
    await page.reload();
    await page.getByRole("button", { name: "Atualizar agora" }).click();
    await expect(page.getByText("Atualizando…")).toBeVisible();
    await expect(notice).toBeHidden();
    await page.getByRole("button", { name: "Continuar" }).click();
    const header = page.getByRole("banner");
    await expect(header).toContainText(/1[34] mar 2027/, { timeout: 60_000 });
    await expect(html).toHaveAttribute("data-v", "2");
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      registration?.waiting?.postMessage({ type: "GO" });
    });
    await expect(html).toHaveAttribute("data-v", "3");
    await expect(header).toContainText(/1[34] mar 2027/);

    await publish("4");
    await page.reload();
    await expect(notice).toBeVisible();
    await page.getByRole("button", { name: "Depois" }).click();
    await expect(notice).toBeHidden();
    await expect(html).toHaveAttribute("data-v", "3");
    await page.close();
    await expect(async () => {
      const reopened = await context.newPage();
      await reopened.goto(origin);
      const version = await reopened.locator("html").getAttribute("data-v");
      await expect(reopened.getByText("Técnico: Helena Prado")).toBeVisible();
      await reopened.close();
      expect(version).toBe("4");
    }).toPass();
  } finally {
    await server.close();
  }
});
