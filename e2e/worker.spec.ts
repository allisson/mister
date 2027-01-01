import { expect, test } from "@playwright/test";
import { createCareer } from "./app";
import { bundle, load } from "./load";

type Connection = typeof import("../apps/web/src/game/connection");

test("a command sent twice to the Worker is applied and stored once", async ({ page }, {
  project,
}) => {
  test.skip(project.name === "chromium-portrait" || project.name === "chromium-landscape");
  await createCareer(page);
  // Any address of the site without the game, which would keep the career for itself.
  await page.goto("/icon.svg");
  await page.goto("/manifest.webmanifest");
  await page.evaluate(() => document.documentElement.append(document.createElement("body")));
  await load(page, "../apps/web/src/game/connection.ts", "connection");
  const code = await bundle("./test-worker.ts", "testWorker");
  const result = await page.evaluate(async (code) => {
    const { connect } = (globalThis as unknown as { connection: Connection }).connection;
    const worker = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
    const game = connect(worker);
    const [career] = await game.careers();
    const careerId = career?.id ?? "";
    await game.openCareer(careerId);
    const command = {
      commandId: crypto.randomUUID(),
      careerId,
      expectedRevision: 0,
      type: "AdvanceDays",
      payload: { days: 3 },
    };
    const replies = await Promise.all([game.command(command), game.command(command)]);
    const { revision } = await game.currentCareer();
    await game.close();
    return { replies, revision };
  }, code);
  expect(result.replies[0]).toMatchObject({ status: "accepted", revision: 1 });
  expect(result.replies[1]).toEqual(result.replies[0]);
  expect(result.revision).toBe(1);

  await page.goto("/");
  await expect(page.getByRole("banner")).toContainText("4 jan 2027");
});

test("a damaged career is recovered and the user is told", async ({ page }) => {
  await createCareer(page);
  await page.goto("/salvamentos");
  await page.getByRole("button", { name: "Salvar agora" }).click();
  await expect(page.getByText("Salvamento guardado.")).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("mister");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const transaction = opening.result.transaction(["saves", "contents"], "readwrite");
          const saves = transaction.objectStore("saves").getAll();
          saves.onsuccess = () => {
            const current = saves.result.find(({ kind }) => kind === "current");
            transaction.objectStore("contents").put({ id: current.id, json: "{" });
          };
          transaction.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  const dialog = page.getByRole("dialog", { name: "Recuperamos a carreira" });
  await expect(dialog).toContainText("nenhuma ação foi perdida");
  await dialog.getByRole("button", { name: "Continuar daqui" }).click();
  await expect(page.getByText("Estado danificado")).toBeVisible();
});
