import { initI18n } from "@mister/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { type Game, GameError } from "./game/connection";

beforeAll(async () => {
  await initI18n();
  // jsdom has no layout.
  Element.prototype.scrollTo = () => {};
});
beforeEach(() => localStorage.clear());

const career = (id: string) => ({
  id,
  manager: `Técnico ${id}`,
  club: null,
  timeZone: "America/Sao_Paulo",
  clock: Date.UTC(2027, 0, 1, 12),
  savedAt: 0,
  revision: 0,
  readOnly: false,
  rollback: undefined,
});

function show(path: string, answers: Partial<Record<keyof Game, unknown>>) {
  const game = {
    careers: async () => [career("a"), career("b")],
    openCareer: vi.fn(async (id: string) => career(id)),
    currentCareer: async () => career("a"),
    saves: async () => [],
    club: async () => null,
    ...answers,
  } as unknown as Game;
  render(
    <MemoryRouter initialEntries={[path]}>
      <App game={game} />
    </MemoryRouter>,
  );
  return game;
}

test("opens the career used last, or the one saved most recently", async () => {
  localStorage.setItem("mister.career", "b");
  const game = show("/mais", {});
  await screen.findByText("Salvamentos");
  expect(game.openCareer).toHaveBeenCalledWith("b");
  expect(game.openCareer).toHaveBeenCalledTimes(1);
});

test("falls back when the last career is gone", async () => {
  localStorage.setItem("mister.career", "deleted");
  const game = show("/mais", {});
  await screen.findByText("Salvamentos");
  expect(game.openCareer).toHaveBeenCalledWith("a");
});

test("a career that cannot be opened is explained, and the others stay reachable", async () => {
  show("/", {
    openCareer: async () => {
      throw new GameError("newerVersion", undefined);
    },
  });
  expect(await screen.findByText(/versão mais nova do jogo/)).toBeTruthy();
  expect(await screen.findByRole("link", { name: "Ver carreiras salvas" })).toBeTruthy();
});

test("a full disk offers to export and to free space", async () => {
  show("/salvamentos", {
    saveAs: async () => {
      throw new GameError("storageFull", undefined);
    },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Salvar agora" }));
  expect(await screen.findByText("Não foi possível salvar: falta espaço")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Exportar carreira" })).toBeTruthy();
  expect(screen.queryByText("Salvamento guardado.")).toBeNull();
});

test("an unknown failure never shows an internal code", async () => {
  show("/salvamentos", {
    saveAs: async () => {
      throw new GameError("somethingNew", "stack");
    },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Salvar agora" }));
  expect(await screen.findByText(/erro inesperado/)).toBeTruthy();
});
