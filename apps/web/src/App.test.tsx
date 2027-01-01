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
  nextStop: Date.UTC(2027, 11, 1, 12),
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
    league: async () => null,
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

const club = {
  id: "c",
  name: "Clube",
  primaryColor: "#123456",
  secondaryColor: "#ffffff",
  city: "X",
};

/** A game whose days are answered one by one, as the test decides. */
function playable(stopAt: number) {
  let day = 0;
  const now = () => ({
    ...career("a"),
    club,
    clock: Date.UTC(2027, 0, 1 + day, 12),
    revision: day,
  });
  const command = vi.fn(async (_: unknown) => {
    // The Worker also answers in a later task, which lets the page react in between.
    await new Promise((resolve) => setTimeout(resolve));
    day++;
    const payload = { stopped: day === stopAt };
    const event = { sequence: day, at: now().clock, type: "DayAdvanced", payload };
    return { status: "accepted", commandId: "", revision: day, events: [event], changes: [] };
  });
  const arrived = { id: 7, type: "contractsEnding", read: false, count: 4 };
  const messages = async () =>
    day >= stopAt ? [{ ...arrived, at: Date.UTC(2027, 0, 1 + stopAt, 12) }] : [];
  return {
    command,
    messages,
    calendar: async () => [],
    openCareer: async () => now(),
    currentCareer: async () => now(),
  };
}

test("Continue sends one day at a time until the game stops, and says why", async () => {
  const game = playable(3);
  show("/calendario", game);
  fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
  expect(await screen.findByRole("link", { name: "Ver mensagem" })).toBeTruthy();
  expect(screen.getByText("Contratos perto do fim")).toBeTruthy();
  expect(screen.getByText("4 jan 2027")).toBeTruthy();
  expect(game.command.mock.calls.map(([message]) => message)).toMatchObject(
    [0, 1, 2].map((expectedRevision) => ({
      type: "AdvanceDay",
      careerId: "a",
      expectedRevision,
      payload: { holidayUntil: null },
    })),
  );
  expect(screen.getByRole("button", { name: "Continuar" })).toBeTruthy();
});

test("a stop after a match says the score and the position, and opens the matchday", async () => {
  const game = playable(2);
  const last = {
    competitionId: "L",
    season: 2027,
    matchday: 19,
    kickoff: Date.UTC(2027, 0, 2, 20),
    home: { ...club, id: "d", name: "Outro Esporte Clube" },
    away: club,
    score: { home: 1, away: 2 },
  };
  const standing = { position: 3, points: 33, played: 19 };
  const league = { id: "L", name: "Liga", season: 2027, state: "held", standing, next: null, last };
  show("/calendario", { ...game, messages: async () => [], league: async () => league });
  fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
  expect(await screen.findByText("Liga · Rodada 19")).toBeTruthy();
  expect(screen.getByText("Outro")).toBeTruthy();
  expect(screen.getByText("1 × 2")).toBeTruthy();
  expect(screen.getByText("Vitória. O clube está em 3º lugar, com 33 pontos.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Ver rodada" }).getAttribute("href")).toBe(
    "/competicoes/L?temporada=2027&rodada=19",
  );
});

test.each([
  ["c", "Vitória. A Liga terminou, e o clube é o campeão, com 80 pontos."],
  ["d", "Vitória. A Liga terminou. Outro é o campeão, e o clube ficou em 2º lugar."],
])("the last match says who the champion is (%s)", async (id, text) => {
  const game = playable(2);
  const other = { ...club, id: "d", name: "Outro Esporte Clube" };
  const champion = id === "c" ? club : other;
  const last = {
    competitionId: "L",
    season: 2027,
    matchday: 38,
    kickoff: Date.UTC(2027, 0, 2, 20),
    home: club,
    away: other,
    score: { home: 1, away: 0 },
  };
  const standing = { position: id === "c" ? 1 : 2, points: 80, played: 38 };
  const league = { id: "L", name: "Liga", season: 2027, state: "held", standing, next: null, last };
  const result = { ...league, champion, championPoints: 80, clubs: 20, nextFrom: "03-08" };
  const at = Date.UTC(2027, 0, 3, 12);
  const ended = { id: 7, type: "leagueEnded", read: false, count: 0, at, result };
  show("/calendario", {
    ...game,
    messages: async () => [ended],
    league: async () => league,
  });
  fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
  expect(await screen.findByText(text)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Ver mensagem" })).toBeTruthy();
});

test("Stop ends the advance after the day that is on its way", async () => {
  const game = playable(1000);
  show("/calendario", game);
  fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Parar" }));
  await screen.findByRole("button", { name: "Continuar" });
  const days = game.command.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(game.command).toHaveBeenCalledTimes(days);
  expect(screen.queryByRole("link", { name: "Ver mensagem" })).toBeNull();
});

test("a day that fails ends the advance and is explained", async () => {
  const game = playable(1000);
  game.command.mockRejectedValueOnce(new GameError("storageFull", undefined));
  show("/calendario", game);
  fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
  expect(await screen.findByText("Não foi possível salvar: falta espaço")).toBeTruthy();
  expect(game.command).toHaveBeenCalledTimes(1);
  // Trying again closes the old failure.
  fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
  await screen.findByRole("button", { name: "Parar" });
  expect(screen.queryByText("Não foi possível salvar: falta espaço")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Parar" }));
  await screen.findByRole("button", { name: "Continuar" });
});

test("a read-only career cannot advance", async () => {
  const readOnly = { ...career("a"), club, readOnly: true };
  show("/calendario", { openCareer: async () => readOnly, calendar: async () => [] });
  await screen.findByText("Somente leitura");
  expect(screen.queryByRole("button", { name: "Continuar" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Tirar férias" })).toBeNull();
});
