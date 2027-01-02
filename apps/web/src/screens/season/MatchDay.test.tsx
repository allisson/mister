import { createTactic, type LiveChange, type Moment, type Plan } from "@mister/core";
import type { MatchEvent } from "@mister/match-engine";
import { filmMatch } from "@mister/match-viewer/film";
import {
  LiveMatch,
  type PlanView,
  type PreMatch,
  suggestLineup,
  teamFrom,
} from "@mister/simulation";
import { initI18n } from "@mister/ui";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { testInput } from "../../../../../packages/match-engine/src/scenario";
import { App } from "../../App";
import type { Game } from "../../game/connection";

const club = (id: string, name: string) => ({
  id,
  name,
  city: "Cidade",
  primaryColor: "#14713d",
  secondaryColor: "#ffffff",
});
const [own, other] = [club("a", "Clube Um"), club("b", "Clube Dois")];
const input = testInput("screen");
const tactic = createTactic("Padrão");
const plan: Plan = {
  tactics: [tactic],
  current: 0,
  lineup: suggestLineup(input.home.players, tactic),
  assistantSubstitutes: false,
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
const squad: PlanView["squad"] = [...teams.home.lineup, ...teams.home.bench].map(
  ({ id, name, isKeeper }) => ({
    id,
    name,
    positions: [{ position: isKeeper ? "goalkeeper" : "centralMidfield", level: "natural" }],
    proficiency: {},
    fitness: 100,
    isSuspended: false,
    isUnregistered: false,
    leadership: 10,
  }),
);

const frames = new Map<number, FrameRequestCallback>();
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

function open(
  view: Partial<PreMatch> = {},
  edit = (events: MatchEvent[]) => events,
  assistantSubstitutes = false,
) {
  const live = new LiveMatch(input, "home", tactic);
  const career = {
    id: "career",
    manager: "Ana",
    club: own,
    timeZone: "America/Sao_Paulo",
    clock: Date.UTC(2027, 2, 13, 19),
    nextStop: null,
    match: "ready",
  };
  const side = (found: typeof own) => ({
    club: found,
    standing: null,
    form: [],
    topScorer: null,
    suspended: [],
  });
  const match = {
    competitionId: "L",
    season: 2027,
    matchday: 1,
    stage: { id: "league", type: "roundRobin", isFirst: true, matchday: 1 },
    kickoff: career.clock,
    home: own,
    away: other,
    score: null,
    shootout: null,
    hasReport: false,
  };
  const sent: { type: string; payload: unknown }[] = [];
  const game = {
    careers: async () => [career],
    openCareer: async () => career,
    currentCareer: async () => career,
    plan: async () => ({ plan, squad, problems: [] }),
    preMatch: async () => ({
      match,
      competition: "Liga",
      stadium: "Campo",
      side: "home",
      tie: null,
      home: side(own),
      away: side(other),
      formation: "4-4-2",
      starters: teams.home.lineup.map(({ id, name }) => ({
        id,
        name,
        position: "striker",
        fitness: 100,
        isSuspended: false,
      })),
      problems: [],
      names: Object.fromEntries(squad.map(({ id, name }) => [id, name])),
      cautionLimit: 3,
      assistantSubstitutes,
      open: null,
      isOutdated: false,
      ...view,
    }),
    command: vi.fn(async ({ type, payload }: (typeof sent)[number]) => {
      sent.push({ type, payload });
      return { status: "accepted", commandId: "", revision: 1, events: [], changes: [] };
    }),
    watchMatch: async () => ({
      teams,
      round: null,
      watched: null,
      assistantSubstitutes,
    }),
    film: async () => {
      const film = filmMatch(live.match, 1_200);
      live.keep();
      return { ...film, events: edit(film.events) };
    },
    liveTeam: async (moment: Moment) => live.at(moment),
    changeTeam: async (moment: Moment, change: LiveChange) => live.change(moment, change),
    keepMoment: vi.fn(async () => {}),
    matchChanges: async () => [],
    fixLineup: vi.fn(async () => plan.lineup),
    report: async () => null,
    competition: async () => null,
  } as unknown as Game;
  render(
    <MemoryRouter initialEntries={["/jogo"]}>
      <App game={game} />
    </MemoryRouter>,
  );
  return { game, sent };
}
const askResult = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /instantâneo/i }));
  fireEvent.click(screen.getByRole("button", { name: "Ver resultado" }));
};

test("with the assistant the instant result is a single command", async () => {
  const { sent } = open({}, undefined, true);
  await askResult();
  await vi.waitFor(() => expect(sent).toEqual([{ type: "PlayMatch", payload: { changes: [] } }]));
});

test("without the assistant the instant result waits for who replaces an injured player", async () => {
  const hurt = input.home.lineup[8];
  if (!hurt) throw new Error("No player");
  let isAdded = false;
  const edit = (played: MatchEvent[]): MatchEvent[] => {
    const events = played.filter(({ type }) => type !== "injury");
    const index = events.findIndex(({ period, time }) => period === "secondHalf" && time > 600_000);
    const next = events[index];
    if (!next || isAdded) return events;
    isAdded = true;
    const { playerId } = hurt;
    const injury = { ...next, type: "injury", side: "home", playerId, severity: "minor" };
    return events.toSpliced(index, 0, injury as MatchEvent);
  };
  const { sent } = open({}, edit);
  await askResult();
  const title = await screen.findByText("home 9 se lesionou", {}, { timeout: 5000 });
  expect(sent.map(({ type }) => type)).toEqual(["StartMatch"]);
  const dialog = within(title.closest("dialog") as HTMLElement);
  await act(async () => {
    fireEvent.click(await dialog.findByRole("button", { name: "Continuar partida" }));
  });
  await vi.waitFor(() => expect(sent.map(({ type }) => type)).toEqual(["StartMatch", "PlayMatch"]));
});

test("a lineup with a suspended player waits for the assistant", async () => {
  const player = squad[3];
  if (!player) throw new Error("No player");
  const { game, sent } = open({ problems: [{ reason: "suspended", id: player.id }] });
  expect(await screen.findByText(`${player.name} está suspenso.`)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Jogar" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Auxiliar resolve" }));
  await vi.waitFor(() => expect(sent).toEqual([{ type: "SetPlan", payload: plan }]));
  expect(game.fixLineup).toHaveBeenCalledOnce();
});

test("the second leg says what the first one left, and what is at stake", async () => {
  open({
    tie: {
      leg: 2,
      first: { home: 0, away: 2 },
      level: "shootout",
      prize: { award: "promotion", to: "Série C" },
    },
  });
  // The first leg was in the other stadium, so it is told the other way around.
  expect(await screen.findByText("No jogo de ida: Clube Dois 2 × 0 Clube Um")).toBeTruthy();
  expect(
    screen.getByText(
      "Clube Dois tem 2 gols de vantagem. Com o placar somado igual, a decisão vai aos pênaltis. Quem passa sobe para a Série C.",
    ),
  ).toBeTruthy();
});
