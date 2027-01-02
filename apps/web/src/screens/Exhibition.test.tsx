import { createMatch } from "@mister/match-engine";
import { filmMatch } from "@mister/match-viewer/film";
import { initI18n } from "@mister/ui";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { testInput } from "../../../../packages/match-engine/src/scenario";
import { App } from "../App";
import type { Game } from "../game/connection";

const club = (id: string, name: string) => ({
  id,
  name,
  city: "Cidade",
  primaryColor: "#14713d",
  secondaryColor: "#ffffff",
  playable: true,
  capacity: 1000,
});
const [own, other] = [club("a", "Clube Um"), club("b", "Clube Dois")];
const input = testInput("screen");
const team = (side: "home" | "away") => ({
  club: side === "home" ? own : other,
  lineup: input[side].lineup.map(({ playerId }, index) => ({
    id: playerId,
    name: `${side} ${index + 1}`,
    number: index + 1,
    isKeeper: index === 0,
  })),
  bench: [],
});
const teams = { pitch: input.pitch, home: team("home"), away: team("away") };

let now = 0;
const frames = new Map<number, FrameRequestCallback>();
/** Lets the match run for some seconds, 20 times per second. */
const run = async (seconds: number) => {
  // The screen asks for its first frame in an effect, which may still wait.
  await act(async () => {});
  await act(async () => {
    for (let count = 0; count < seconds * 20; count++) {
      now += 50;
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback(now);
    }
  });
};

beforeAll(async () => {
  await initI18n();
  // jsdom has no layout, and no dialogs that open.
  Element.prototype.scrollTo = () => {};
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
beforeEach(() => {
  let request = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++request, callback);
    return request;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  frames.clear();
  vi.unstubAllGlobals();
});

async function open(mode: string) {
  let match = createMatch(input);
  const career = {
    id: "career",
    manager: "Ana",
    club: own,
    timeZone: "America/Sao_Paulo",
    clock: Date.UTC(2027, 0, 1, 12),
    nextStop: Date.UTC(2027, 11, 1, 12),
  };
  const game = {
    careers: async () => [career],
    openCareer: async () => career,
    clubs: async () => [own, other],
    league: async () => null,
    startExhibition: vi.fn(async () => {
      match = createMatch(input);
      return teams;
    }),
    filmExhibition: async () => filmMatch(match, 20_000),
  } as unknown as Game;
  render(
    <MemoryRouter initialEntries={["/exibicao"]}>
      <App game={game} />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole("radio", { name: new RegExp(`^${mode}`) }));
  fireEvent.click(screen.getByRole("button", { name: "Começar partida" }));
  return game;
}

/** The match itself, which covers the rest of the game. */
const match = () => within(document.body.lastElementChild as HTMLElement);
const clock = () =>
  screen.getAllByRole("banner").at(-1)?.querySelector("p:last-child b")?.textContent;

test("the commentary alone runs, pauses, waits at half-time and reaches the result", async () => {
  const game = await open("Narração");
  await screen.findByRole("button", { name: "Pausar" }, { timeout: 5000 });
  expect(game.startExhibition).toHaveBeenCalledWith(
    expect.objectContaining({ opponentId: "b", venue: "home" }),
  );
  await run(10);
  expect(screen.getByText("Começa a partida.")).toBeTruthy();
  fireEvent.click(match().getByRole("button", { name: "Pausar" }));
  const paused = clock();
  expect(paused).toMatch(/^(9|10):/);
  await run(5);
  expect(clock()).toBe(paused);

  fireEvent.click(match().getByRole("button", { name: "Continuar" }));
  await run(60);
  expect(screen.getByText("Intervalo")).toBeTruthy();
  const half = clock();
  await run(5);
  expect(clock()).toBe(half);
  fireEvent.click(match().getByRole("button", { name: "Continuar" }));
  await run(60);
  expect(screen.getByRole("heading", { level: 1, name: "Fim de jogo" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Pausar" })).toBeNull();
});

test("without 3D the match waits, paused, and goes on in commentary", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  await open("Lances ampliados");
  expect(await screen.findByText("O 3D parou neste aparelho", {}, { timeout: 5000 })).toBeTruthy();
  const stopped = clock();
  await run(5);
  expect(clock()).toBe(stopped);
  fireEvent.click(match().getByRole("button", { name: "Continuar" }));
  await run(5);
  expect(clock()).not.toBe(stopped);
});

test("leaving asks first, and the instant result asks before it ends the match", async () => {
  await open("Narração");
  await screen.findByRole("button", { name: "Pausar" }, { timeout: 5000 });
  fireEvent.click(match().getByRole("button", { name: "Sair da partida" }));
  const asked = clock();
  await run(3);
  expect(clock()).toBe(asked);
  fireEvent.click(match().getByRole("button", { name: "Ficar" }));

  fireEvent.click(match().getByRole("button", { name: "Opções da partida" }));
  fireEvent.click(match().getByRole("radio", { name: /^Resultado instantâneo/ }));
  fireEvent.click(match().getByRole("button", { name: "Ver resultado" }));
  expect(screen.getByRole("heading", { level: 1, name: "Fim de jogo" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Nova partida" }));
  expect(screen.getByRole("button", { name: "Começar partida" })).toBeTruthy();
});
