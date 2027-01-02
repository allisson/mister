import type { MatchEvent, Period, Side } from "@mister/match-engine";
import type { Footage } from "./footage";
import { aftermath, type Highlight, highlightsOf, type ViewingMode } from "./highlights";

export const speeds = [1, 2, 4, 8, 16] as const;
export type Speed = (typeof speeds)[number];
export type Goal = Extract<MatchEvent, { type: "goal" }>;
export type Injury = Extract<MatchEvent, { type: "injury" }>;

/** Seconds the clock takes to run from one highlight to the next. */
const skipLength = 2.4;
/** In commentary alone, a minute of the match takes a second. */
const textPace = 60_000;
/** A shootout takes only a few minutes, and every kick has to be read. */
const shootoutPace = 10_000;
const rewind = 15_000;

interface Replay {
  time: number;
  to: number;
  rate: number;
  goal?: Goal;
  /** The match was paused, and stays so afterwards. */
  isPausedAfter: boolean;
}

/**
 * The moment of a match that the manager sees, and how it moves on. It only chooses what to show of
 * the footage, so no mode, speed, pause or replay can change what happens.
 */
export class Playback {
  speed: Speed = 1;
  hasReplays = true;
  isPlaying = true;
  /** The side whose injuries stop the match, because nobody else decides who comes on. */
  decidesFor: Side | undefined;
  /** The injury that waits for a decision. */
  injury: Injury | undefined;
  /** Between two periods. The match waits for the manager. */
  isBreak = false;
  isOver = false;
  period: Period;
  time = 0;
  replay: Replay | undefined;
  /** Changes when the picture jumps to another moment, so that the camera does not fly there. */
  cuts = 0;
  /** Without 3D, the match goes on in commentary whatever the mode is. */
  private hasPicture = true;
  private skip: { from: number; elapsed: number } | undefined;
  /** The last moment that was shown, and not only passed by the clock. */
  private seen: number | undefined;
  private highlights: Highlight[] = [];

  constructor(
    private film: Footage,
    private viewingMode: ViewingMode,
    decidesFor?: Side,
  ) {
    this.decidesFor = decidesFor;
    const [first] = film.periods;
    if (!first) throw new Error("No footage");
    this.period = first;
    this.chooseHighlights();
    if (viewingMode === "instant") this.finish();
  }

  get footage(): Footage {
    return this.film;
  }

  /** Starts from a moment the manager already got to, paused. */
  jumpTo({ period, time, isBreak }: Pick<Playback, "period" | "time" | "isBreak">) {
    if (!this.film.periods.includes(period)) return;
    this.startPeriod(period);
    this.time = Math.min(time, this.film.endOf(period));
    this.isBreak = isBreak;
    this.isPlaying = false;
    if (this.current) this.seen = this.time;
    // The decision that was waiting still is.
    this.injury = this.film.events.find(
      (event): event is Injury =>
        event.type === "injury" &&
        event.side === this.decidesFor &&
        event.period === period &&
        event.time === this.time,
    );
  }

  /** Goes on from the same moment with what happens after a change. */
  goOn(film: Footage) {
    this.film = film;
    this.injury = undefined;
    this.chooseHighlights();
  }

  get mode(): ViewingMode {
    return this.viewingMode;
  }

  set mode(mode: ViewingMode) {
    this.viewingMode = mode;
    if (mode === "instant") this.finish();
    else this.changePicture();
  }

  get isText(): boolean {
    return this.viewingMode === "text" || !this.hasPicture;
  }

  /** The clock runs to the next highlight, and there is nothing to show. */
  get isSkipping(): boolean {
    return !this.isText && !this.isBreak && !this.isOver && !this.replay && !this.current;
  }

  /** What already happened at this moment. */
  get past(): readonly MatchEvent[] {
    const { events, periods } = this.footage;
    if (this.isOver) return events;
    const now = periods.indexOf(this.period);
    return events.filter(({ period, time }) => {
      const order = periods.indexOf(period);
      return order < now || (order === now && time <= this.time);
    });
  }

  /** The goal to announce over the picture. */
  get goal(): Goal | undefined {
    if (this.replay) return this.replay.goal;
    if (!this.current) return undefined;
    return this.goals.findLast(
      ({ time }) => time <= this.time && this.time < time + aftermath * this.speed,
    );
  }

  /** The moment to draw, and how fast it moves. */
  get picture(): { time: number; pace: number } {
    const time = this.replay?.time ?? this.seen ?? (this.current ? this.time : 0);
    const isMoving = this.isPlaying && !this.isBreak && !this.isSkipping;
    return { time, pace: isMoving ? (this.replay?.rate ?? this.speed) : 0 };
  }

  /** Moves on by some seconds of the real world. */
  step(seconds: number) {
    if (!this.isPlaying || this.isBreak || this.isOver) return;
    this.injury = undefined;
    const { replay, current } = this;
    const injury = this.nextInjury;
    const end = injury?.time ?? this.footage.endOf(this.period);
    if (replay) {
      replay.time += seconds * 1000 * replay.rate;
      if (replay.time >= replay.to) this.endReplay();
    } else if (this.isText) {
      const pace = this.period === "shootout" ? shootoutPace : textPace;
      this.time = Math.min(end, this.time + seconds * pace * this.speed);
      if (this.time >= end) this.reachEnd(injury);
    } else if (current) {
      const next = Math.min(current.to, end, this.time + seconds * 1000 * this.speed);
      const goal = this.hasReplays
        ? this.goals.find(
            (goal) => this.time < this.replayTime(goal) && this.replayTime(goal) <= next,
          )
        : undefined;
      this.time = goal ? this.replayTime(goal) : next;
      this.seen = this.time;
      if (goal) {
        const from = Math.max(0, goal.time - 3200);
        this.startReplay({ time: from, to: goal.time + 1800, rate: 0.5, goal });
      } else if (injury && next >= end) this.reachEnd(injury);
    } else {
      this.skipAhead(seconds, end, injury);
    }
  }

  toggle() {
    if (this.isBreak) this.startNextPeriod();
    else this.isPlaying = !this.isPlaying;
  }

  pause() {
    this.isPlaying = false;
  }

  get nextPeriod(): Period | undefined {
    const { periods } = this.footage;
    return periods[periods.indexOf(this.period) + 1];
  }

  startNextPeriod() {
    this.startPeriod(this.nextPeriod ?? this.period);
    this.isPlaying = true;
  }

  /** Shows the last seconds again. Without any to show, nothing happens. */
  again() {
    if (this.isBreak || this.isOver || this.isText || this.seen === undefined) return;
    const time = Math.max(0, this.seen - rewind);
    this.startReplay({ time, to: this.seen, rate: 1 });
    this.isPlaying = true;
  }

  endReplay() {
    if (!this.replay) return;
    if (this.replay.isPausedAfter) this.isPlaying = false;
    this.replay = undefined;
    this.cuts++;
  }

  /** Goes on in commentary, paused, until the picture comes back. */
  losePicture() {
    this.hasPicture = false;
    this.isPlaying = false;
    this.changePicture();
  }

  recoverPicture() {
    this.hasPicture = true;
    this.changePicture();
  }

  /** Goes to the end, or to the next injury that needs a decision. */
  finish() {
    const { periods } = this.footage;
    this.replay = undefined;
    for (const period of periods.slice(periods.indexOf(this.period))) {
      if (period !== this.period) this.startPeriod(period);
      const injury = this.nextInjury;
      if (injury) {
        this.isBreak = false;
        this.reachEnd(injury);
        return;
      }
    }
    this.period = this.footage.periods.at(-1) ?? this.period;
    this.time = this.footage.endOf(this.period);
    this.replay = undefined;
    this.isBreak = false;
    this.isOver = true;
    this.isPlaying = false;
  }

  private get current(): Highlight | undefined {
    return this.highlights.find(({ from, to }) => from <= this.time && this.time < to);
  }

  private get nextInjury(): Injury | undefined {
    return this.footage.events.find(
      (event): event is Injury =>
        event.type === "injury" &&
        event.side === this.decidesFor &&
        event.period === this.period &&
        event.time > this.time,
    );
  }

  private startPeriod(period: Period) {
    this.period = period;
    this.time = 0;
    this.isBreak = false;
    this.seen = undefined;
    this.chooseHighlights();
  }

  private reachEnd(injury: Injury | undefined) {
    if (!injury) {
      this.endPeriod();
      return;
    }
    this.time = injury.time;
    this.injury = injury;
    this.isPlaying = false;
    this.skip = undefined;
  }

  private get goals(): Goal[] {
    return this.footage.events.filter(
      (event): event is Goal => event.type === "goal" && event.period === this.period,
    );
  }

  private replayTime(goal: Goal): number {
    return Math.min(goal.time + aftermath, this.footage.endOf(this.period));
  }

  private startReplay(replay: Omit<Replay, "isPausedAfter">) {
    // Another one that starts over it must not forget that the match was paused.
    const isPausedAfter = this.replay?.isPausedAfter ?? !this.isPlaying;
    this.replay = { ...replay, isPausedAfter };
    this.cuts++;
  }

  private skipAhead(seconds: number, end: number, injury: Injury | undefined) {
    const next = this.highlights.find(({ from }) => from > this.time && from <= end);
    const to = next?.from ?? end;
    this.skip ??= { from: this.time, elapsed: 0 };
    this.skip.elapsed += seconds * Math.max(1, this.speed / 2);
    const { from, elapsed } = this.skip;
    const part = to <= from ? 1 : Math.min(1, elapsed / skipLength);
    this.time = part === 1 ? to : from + (to - from) * part;
    if (part < 1) return;
    this.skip = undefined;
    if (next) {
      this.seen = this.time;
      this.cuts++;
    } else this.reachEnd(injury);
  }

  private endPeriod() {
    const { periods } = this.footage;
    this.time = this.footage.endOf(this.period);
    this.isPlaying = false;
    if (this.period === periods.at(-1)) this.finish();
    else this.isBreak = true;
  }

  private changePicture() {
    if (this.isText) {
      if (this.replay?.isPausedAfter) this.isPlaying = false;
      this.replay = undefined;
      this.seen = undefined;
    }
    this.chooseHighlights();
  }

  private chooseHighlights() {
    this.highlights = highlightsOf(this.footage, this.period, this.viewingMode);
    this.skip = undefined;
    this.cuts++;
  }
}
