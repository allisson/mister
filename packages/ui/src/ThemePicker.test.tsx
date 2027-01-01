import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { initI18n } from "./i18n";
import { ThemePicker } from "./ThemePicker";
import { themeStorageKey } from "./theme";

beforeAll(() => initI18n());
beforeEach(() => localStorage.clear());

const isChecked = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name }).checked;

test("follows the system until a theme is chosen", () => {
  render(<ThemePicker />);
  expect(isChecked("Sistema")).toBe(true);
});

test("applies and stores the chosen theme", () => {
  render(<ThemePicker />);
  fireEvent.click(screen.getByRole("radio", { name: "Escuro" }));
  expect(isChecked("Escuro")).toBe(true);
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem(themeStorageKey)).toBe("dark");
});

test("ignores an unknown stored theme", () => {
  localStorage.setItem(themeStorageKey, "neon");
  render(<ThemePicker />);
  expect(isChecked("Sistema")).toBe(true);
});
