import { createTactic, type LiveChange, type Moment, type Plan } from "@mister/core";
import type { MatchEvent } from "@mister/match-engine";
import { filmMatch } from "@mister/match-viewer/film";
import { LiveMatch, type PlanView, suggestLineup, teamFrom } from "@mister/simulation";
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
const tactic = createTactic("Padrão");
const plan: Plan = {
  tactics: [tactic],
  current: 0,
  lineup: suggestLineup(input.home.players, tactic),
  assistantSubstitutes: true,
};
input.home = teamFrom(plan, input.home.players);
const team = (side: "home" | "away") => ({
  club: side === "home" ? own : other,
  lineup: input[side].lineup.map(({ playerId }, index) => ({
    id: playerId,
    name: `${side} ${index + 1}`,
    number: index + 1,
    isKeeper: index === 0,
  })),
  bench: input[side].bench.map((id, index) => ({
    id,
    name: `${side} ${index + 12}`,
    number: index + 12,
    isKeeper: index === 0,
  })),
});
const teams = { pitch: input.pitch, side: "home", home: team("home"), away: team("away") };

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

const answer: PlanView = {
  plan,
  problems: [],
  squad: [...teams.home.lineup, ...teams.home.bench].map(({ id, name, isKeeper }) => ({
    id,
    name,
    positions: [{ position: isKeeper ? "goalkeeper" : "centralMidfield", level: "natural" }],
    proficiency: {},
    fitness: 100,
    isSuspended: false,
    isUnregistered: false,
    leadership: 10,
  })),
};

/** `edit` changes what the engine tells, for what is too rare to wait for. */
async function open(
  mode: string,
  view: Partial<PlanView> = {},
  edit = (events: MatchEvent[]) => events,
) {
  const start = () => {
    const home = teamFrom({ ...answer, ...view }.plan, input.home.players);
    return new LiveMatch({ ...input, home }, "home", tactic);
  };
  let live = start();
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
    clubs: async () => ({
      divisions: [{ id: "A", name: "Série A" }],
      clubs: [own, other].map((club) => ({
        ...club,
        region: { id: "SP", name: "São Paulo" },
        divisionId: "A",
      })),
    }),
    league: async () => null,
    startExhibition: vi.fn(async () => {
      live = start();
      return teams;
    }),
    film: async () => {
      const film = filmMatch(live.match, 1_200);
      live.keep();
      return { ...film, events: edit(film.events) };
    },
    plan: async () => ({ ...answer, ...view }),
    liveTeam: async (moment: Moment) => live.at(moment),
    changeTeam: vi.fn(async (moment: Moment, change: LiveChange) => live.change(moment, change)),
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

test("a substitution asked for during the match happens once, and the past stays", async () => {
  const game = await open("Narração");
  await screen.findByRole("button", { name: "Pausar" }, { timeout: 5000 });
  await run(20);
  const shown = () =>
    match()
      .getAllByRole("listitem")
      .map(({ textContent }) => textContent);
  const before = shown();
  fireEvent.click(match().getByRole("button", { name: "Mudar o time" }));
  const going = await screen.findByRole("button", { name: /^home 11/ });
  const dialog = going.closest("dialog") as HTMLElement;
  const stopped = clock();
  await run(3);
  expect(clock()).toBe(stopped);

  fireEvent.click(going);
  // The goalkeeper of the bench is the last choice for another position.
  const options = within(dialog).getAllByRole("button", { name: /^home (1[2-9]|2)/ });
  expect(options.at(-1)?.textContent).toContain("home 12");
  fireEvent.click(within(dialog).getByRole("button", { name: /^home 15/ }));
  expect(within(dialog).getByText("home 15 no lugar de home 11")).toBeTruthy();
  expect(within(dialog).getByText("4 de 5 restantes")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Aplicar e continuar" }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), 5000);
  expect(game.changeTeam).toHaveBeenCalledOnce();

  await run(10);
  const after = shown();
  expect(after.slice(-before.length)).toEqual(before);
  expect(after.filter((text) => text?.includes("entra home 15"))).toHaveLength(1);
});

test("without the assistant an injury stops the match, even on the way to the result", async () => {
  const hurt = input.home.lineup[8];
  if (!hurt) throw new Error("No player");
  const { playerId } = hurt;
  let isAdded = false;
  const edit = (played: MatchEvent[]): MatchEvent[] => {
    const events = played.filter(({ type }) => type !== "injury");
    const index = events.findIndex(({ period, time }) => period === "secondHalf" && time > 600_000);
    const next = events[index];
    if (!next || isAdded) return events;
    isAdded = true;
    const injury = { ...next, type: "injury", side: "home", playerId, severity: "minor" };
    return events.toSpliced(index, 0, injury as MatchEvent);
  };
  await open("Resultado", { plan: { ...plan, assistantSubstitutes: false } }, edit);
  const title = await screen.findByText("home 9 se lesionou", {}, { timeout: 5000 });
  const dialog = title.closest("dialog") as HTMLElement;
  expect(within(dialog).getByText("Quem entra no lugar de home 9")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Continuar partida" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Fim de jogo" })).toBeTruthy();
});

test("a lineup that cannot play does not start", async () => {
  const game = await open("Narração", { problems: [{ reason: "noKeeper" }] });
  expect(screen.getByText("Esta escalação não pode jogar")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Começar partida" })).toHaveProperty("disabled", true);
  expect(game.startExhibition).not.toHaveBeenCalled();
});
