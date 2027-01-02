import { advanceMatch, createMatch, type MatchEvent } from "@mister/match-engine";
import { beforeAll, describe, expect, it } from "vitest";
import { testInput } from "../../match-engine/src/scenario";
import { settle, turnBetween } from "./acts";
import { type Film, filmMatch } from "./film";
import { Footage } from "./footage";
import { highlightsOf, type ViewingMode, viewingModes } from "./highlights";
import { Playback, speeds } from "./playback";

const frame = 1 / 60;
const goalTypes = (events: readonly MatchEvent[]) =>
  events.filter(({ type }) => type === "goal").map(({ sequence }) => sequence);

function film(seed: string, steps = 1200) {
  const match = createMatch(testInput(seed, 1, 4));
  const parts: Film[] = [];
  do parts.push(filmMatch(match, steps));
  while (!parts.at(-1)?.isFinished);
  return {
    events: parts.flatMap(({ events }) => events),
    reels: parts.flatMap(({ reels }) => reels),
  };
}

let recorded: ReturnType<typeof film>;
let footage: Footage;
let firstGoal: MatchEvent;
beforeAll(() => {
  // The first seed with goals in both halves.
  for (let number = 0; ; number++) {
    recorded = film(`viewer-${number}`);
    const goals = recorded.events.filter(({ type }) => type === "goal");
    if (new Set(goals.map(({ period }) => period)).size < 2) continue;
    footage = new Footage(recorded.events, recorded.reels);
    firstGoal = goals[0] as MatchEvent;
    return;
  }
});

/** Watches until `isDone`, and takes what happened in the order it was shown. */
function watch(playback: Playback, isDone = () => playback.isOver, seconds = frame) {
  const shown = playback.past.map(({ sequence }) => sequence);
  for (let count = 0; !isDone(); count++) {
    if (count > 2_000_000) throw new Error("It never ends");
    if (playback.isBreak) playback.startNextPeriod();
    playback.step(seconds);
    const past = playback.past;
    for (const { sequence } of past.slice(shown.length)) shown.push(sequence);
  }
  return shown;
}

/** Shortly after the first goal, before its replay. */
function atGoal(mode: ViewingMode) {
  const playback = new Playback(footage, mode);
  watch(playback, () => playback.time >= firstGoal.time + 1000);
  return playback;
}

describe("film", () => {
  it("records without changing the match, whatever the size of each part", () => {
    const seed = "same";
    const plain = advanceWhole(seed);
    expect(film(seed).events).toEqual(plain);
    expect(film(seed, 777).events).toEqual(plain);
  });

  it("shows the players and the ball where the engine has them", () => {
    const match = createMatch(testInput("places"));
    const { reels, events } = filmMatch(match, 500);
    const { ball, figures, ownerId, time } = new Footage(events, reels).sample(
      "firstHalf",
      match.state.clock * 50,
    );
    expect(time).toBe(match.state.clock * 50);
    expect(ball.x).toBeCloseTo(match.state.ball.x, 1);
    expect(ownerId ?? null).toBe(match.state.ball.ownerId);
    expect(figures).toHaveLength(22);
    figures.forEach((figure, index) => {
      expect(figure.id).toBe(match.state.agents[index]?.playerId);
      expect(figure.x).toBeCloseTo(match.state.agents[index]?.x ?? 0, 1);
    });
  });
});

function advanceWhole(seed: string) {
  const match = createMatch(testInput(seed, 1, 4));
  const events: MatchEvent[] = [];
  while (match.state.phase !== "finished") events.push(...advanceMatch(match));
  return events;
}

describe("footage", () => {
  it("moves smoothly between two samples", () => {
    const [a, b] = [footage.sample("firstHalf", 20_000), footage.sample("firstHalf", 20_050)];
    const middle = footage.frame("firstHalf", 20_025);
    middle.figures.forEach(({ x }, index) => {
      const [from, to] = [a.figures[index]?.x ?? 0, b.figures[index]?.x ?? 0];
      expect(x).toBeCloseTo((from + to) / 2, 5);
    });
  });

  it("leaves a goalkeeper on the ground where he fell, looking the same way", () => {
    const dives = footage.periods.flatMap((period) =>
      footage.actsOf(period).flatMap((act) => (act.kind === "dive" ? [{ period, act }] : [])),
    );
    expect(dives.length).toBeGreaterThan(0);
    for (const { period, act } of dives) {
      for (let after = 300; after <= 900; after += 100) {
        const frame = footage.frame(period, act.time + after);
        settle(frame, [act]);
        const keeper = frame.figures.find(({ id }) => id === act.playerId);
        expect(keeper?.x).toBeCloseTo(act.x);
        expect(keeper?.y).toBeCloseTo(act.y);
        expect(turnBetween(keeper?.face ?? 0, act.face)).toBeCloseTo(0);
      }
    }
  });

  it("adds up the possession until a moment", () => {
    const early = footage.possession("firstHalf", 60_000);
    const late = footage.possession("firstHalf", footage.endOf("firstHalf"));
    expect(late.home).toBeGreaterThan(early.home);
    expect(late.away).toBeGreaterThan(early.away);
  });
});

describe("highlights", () => {
  it("keep what led to each goal, in order and without overlap", () => {
    for (const mode of ["extended", "key", "goals"] as const) {
      for (const period of footage.periods) {
        const highlights = highlightsOf(footage, period, mode);
        highlights.forEach(({ from, to }, index) => {
          expect(to).toBeGreaterThan(from);
          expect(from).toBeGreaterThan(highlights[index - 1]?.to ?? -1);
        });
        for (const goal of footage.events) {
          if (goal.type !== "goal" || goal.period !== period) continue;
          const around = highlights.find(({ from, to }) => from <= goal.time && goal.time <= to);
          expect(goal.time - (around?.from ?? 0)).toBeGreaterThanOrEqual(
            Math.min(10_000, goal.time),
          );
        }
      }
    }
  });
});

describe("playback", () => {
  it.each(viewingModes)("shows every goal in the same order in the mode %s", (mode) => {
    const everything = footage.events.map(({ sequence }) => sequence);
    for (const speed of mode === "full" ? ([16] as const) : speeds) {
      const playback = new Playback(footage, mode);
      playback.speed = speed;
      expect(watch(playback, undefined, 1 / 20), `${speed}×`).toEqual(everything);
      expect(goalTypes(playback.past)).toEqual(goalTypes(footage.events));
    }
  });

  it("keeps the order when the mode changes and the picture is lost on the way", () => {
    const playback = new Playback(footage, "extended");
    const modes: ViewingMode[] = ["goals", "text", "key", "full", "extended"];
    let count = 0;
    let last = -1;
    const shown = watch(playback, () => {
      if (++count % 400 === 0) playback.mode = modes[(count / 400) % modes.length] as ViewingMode;
      if (count % 1500 === 0) {
        playback.losePicture();
        expect(playback.isPlaying).toBe(false);
        playback.recoverPicture();
        playback.toggle();
      }
      if (count % 700 === 0) playback.again();
      const now = footage.periods.indexOf(playback.period) * 1e9 + playback.time;
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
      return playback.isOver;
    });
    expect(shown).toEqual(footage.events.map(({ sequence }) => sequence));
  });

  it("never shows a goal only on the score: the picture was on it", () => {
    for (const mode of ["full", "extended", "key", "goals"] as const) {
      const playback = new Playback(footage, mode);
      playback.speed = 16;
      let goals = 0;
      watch(playback, () => {
        const now = goalTypes(playback.past).length;
        if (now > goals && !playback.isOver) expect(playback.isSkipping).toBe(false);
        goals = now;
        return playback.isOver;
      });
    }
  });

  it("does not move while paused, in any mode", () => {
    for (const mode of ["full", "extended", "key", "goals", "text"] as const) {
      const playback = new Playback(footage, mode);
      for (let count = 0; count < 100; count++) playback.step(frame);
      playback.pause();
      const { time, past } = playback;
      for (let count = 0; count < 600; count++) playback.step(frame);
      expect(playback.time).toBe(time);
      expect(playback.past).toEqual(past);
      expect(playback.picture.pace).toBe(0);
    }
  });

  it("waits in the interval until the manager goes on", () => {
    const playback = new Playback(footage, "goals");
    watch(playback, () => playback.isBreak);
    playback.again();
    for (let count = 0; count < 600; count++) playback.step(frame);
    expect(playback).toMatchObject({ isBreak: true, isPlaying: false, period: "firstHalf" });
    expect(playback.replay).toBeUndefined();
    playback.toggle();
    expect(playback).toMatchObject({ isBreak: false, isPlaying: true, period: "secondHalf" });
  });

  it("replays each goal once, and the match waits meanwhile", () => {
    const playback = atGoal("full");
    watch(playback, () => !!playback.replay);
    const { time } = playback;
    expect(time).toBe(firstGoal.time + 5000);
    expect(playback.goal?.sequence).toBe(firstGoal.sequence);
    watch(playback, () => !playback.replay);
    expect(playback.time).toBe(time);
    playback.step(frame);
    expect(playback.replay).toBeUndefined();
    expect(playback.time).toBeGreaterThan(time);
  });

  it("shows no replay of a goal without them", () => {
    const playback = new Playback(footage, "goals");
    playback.hasReplays = false;
    watch(playback, () => {
      expect(playback.replay).toBeUndefined();
      return playback.isOver;
    });
  });

  it("shows the last seconds again and stays paused when it was paused", () => {
    const playback = atGoal("key");
    playback.pause();
    const { time } = playback;
    playback.again();
    expect(playback.replay).toMatchObject({ time: time - 15_000, to: time });
    watch(playback, () => !playback.replay);
    for (let count = 0; count < 60; count++) playback.step(frame);
    expect(playback).toMatchObject({ isPlaying: false, time });
  });

  it("goes on inside a highlight when the picture comes back", () => {
    const playback = atGoal("key");
    const { time } = playback;
    playback.losePicture();
    expect(playback).toMatchObject({ isPlaying: false, isText: true });
    playback.recoverPicture();
    expect(playback).toMatchObject({ isSkipping: false, time, isPlaying: false });
  });

  it("announces a goal for the same time at any speed", () => {
    const playback = new Playback(footage, "full");
    playback.hasReplays = false;
    playback.speed = 16;
    let frames = 0;
    watch(playback, () => {
      if (playback.goal?.sequence === firstGoal.sequence) frames++;
      return playback.isOver || playback.isBreak;
    });
    expect(frames * frame).toBeGreaterThan(3);
  });
});

describe("a match that changes while it is watched", () => {
  /** What was recorded, with an injury of the home team in the second half. */
  const withInjury = () => {
    const index = recorded.events.findIndex((e) => e.period === "secondHalf" && e.time > 900_000);
    const next = recorded.events[index] as MatchEvent;
    const injury = { ...next, type: "injury", side: "home", severity: "minor" } as MatchEvent;
    const isOther = (event: MatchEvent) => event.type !== "injury";
    const events = recorded.events.toSpliced(index, 0, injury);
    return {
      injury,
      footage: new Footage(
        events.filter((event) => isOther(event) || event === injury),
        recorded.reels,
      ),
    };
  };

  it("keeps exactly what was shown until the moment", () => {
    const time = 1_234_567;
    const { events, reels } = footage.until("secondHalf", time);
    const cut = new Footage(events, reels);
    expect(cut.endOf("firstHalf")).toBe(footage.endOf("firstHalf"));
    expect(cut.endOf("secondHalf")).toBe(Math.floor(time / 50) * 50);
    expect(cut.frame("secondHalf", 1_234_000)).toEqual(footage.frame("secondHalf", 1_234_000));
    expect(events).toEqual(
      recorded.events.filter((e) => e.period === "firstHalf" || e.time <= time),
    );
  });

  it("goes on from the same moment with the new footage", () => {
    const playback = atGoal("full");
    const { time, period, past } = playback;
    playback.goOn(new Footage(recorded.events, recorded.reels));
    expect([playback.time, playback.period]).toEqual([time, period]);
    expect(playback.past).toEqual(past);
    expect(playback.isPlaying).toBe(true);
  });

  it.each(viewingModes)("stops at an injury that the manager has to solve, in %s", (mode) => {
    const { injury, footage } = withInjury();
    const playback = new Playback(footage, mode, "home");
    playback.hasReplays = false;
    playback.speed = 16;
    watch(playback, () => !!playback.injury);
    expect(playback).toMatchObject({ period: "secondHalf", time: injury.time, isPlaying: false });
    expect(playback.isOver).toBe(false);
    playback.step(1);
    expect(playback.time).toBe(injury.time);
    if (mode === "instant") playback.finish();
    else playback.toggle();
    watch(playback);
  });

  it("starts again from where the manager left, even at an injury or in the interval", () => {
    const { injury, footage } = withInjury();
    const playback = new Playback(footage, "text", "home");
    const left = { period: "secondHalf", time: 600_000, isBreak: false } as const;
    playback.jumpTo(left);
    expect(playback).toMatchObject({ ...left, isPlaying: false, injury: undefined });
    expect(playback.past.every((e) => e.period === "firstHalf" || e.time <= left.time)).toBe(true);
    playback.jumpTo({ period: "secondHalf", time: injury.time, isBreak: false });
    expect(playback.injury).toBe(injury);

    playback.jumpTo({ period: "firstHalf", time: footage.endOf("firstHalf"), isBreak: true });
    expect(playback.isBreak).toBe(true);
    playback.startNextPeriod();
    playback.step(1);
    expect(playback.period).toBe("secondHalf");
    expect(playback.time).toBeGreaterThan(0);
  });

  it("does not stop for the other team, or when the assistant decides", () => {
    const { footage } = withInjury();
    for (const side of ["away", undefined] as const) {
      expect(new Playback(footage, "instant", side).isOver).toBe(true);
    }
  });
});
