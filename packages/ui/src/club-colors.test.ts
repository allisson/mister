import { expect, test } from "vitest";
import { clubCode, textOn } from "./club-colors";

test("picks light text on dark colors and dark text on light ones", () => {
  expect(textOn("#7A1F2B")).toBe("#ffffff");
  expect(textOn("#111111")).toBe("#ffffff");
  expect(textOn("#F2B705")).toBe("#0b1f3a");
  expect(textOn("#ffffff")).toBe("#0b1f3a");
});

test("shortens a name to three letters, without hyphens", () => {
  expect(["Pé-Vermelho", "Anhangabaú", "É"].map(clubCode)).toEqual(["PÉV", "ANH", "É"]);
});
