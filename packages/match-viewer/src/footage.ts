import type { MatchEvent, Period, PersonId, Side } from "@mister/match-engine";
import { type Act, actsOf } from "./acts";
import type { Actor, Reel } from "./film";

export interface Point {
  x: number;
  y: number;
  z: number;
}

export interface Figure extends Actor {
  x: number;
  y: number;
  /** Where the body points to, in radians from the x axis. */
  face: number;
}

/** The pitch at any moment, between two samples of the engine. */
export interface Frame {
  time: number;
  ball: Point;
  ownerId: PersonId | undefined;
  isHeld: boolean;
  figures: Figure[];
}

const head = 5;
const perMinute = 60_000;

/**
 * A whole match that was already played, to be watched from any moment.
 * shortcut: it keeps every sample, about 17 MB for 90 minutes. Keep only some of them if a match
 * can ever be watched while another one is stored.
 */
export class Footage {
  readonly periods: readonly Period[];
  private readonly ends = new Map<Period, number>();
  private readonly acts = new Map<Period, Act[]>();
  /** Samples with the ball of each side, added up minute by minute. */
  private readonly possessions = new Map<Period, Record<Side, number>[]>();

  constructor(
    /** In the order they happened. */
    readonly events: readonly MatchEvent[],
    private readonly reels: readonly Reel[],
  ) {
    this.periods = [...new Set(reels.map(({ period }) => period))];
    for (const period of this.periods) {
      const times = events.filter((event) => event.period === period).map(({ time }) => time);
      const reel = reels.findLast((reel) => reel.period === period) as Reel;
      const last = reel.start + (samplesOf(reel) - 1) * reel.step;
      this.ends.set(period, Math.max(last, ...times.slice(-1)));
      this.possessions.set(period, this.addPossession(period));
    }
  }

  endOf(period: Period): number {
    return this.ends.get(period) ?? 0;
  }

  /** What was shown until a moment, for a match that goes on in another way from there. */
  until(period: Period, time: number): { events: MatchEvent[]; reels: Reel[] } {
    const now = this.periods.indexOf(period);
    const isPast = (found: Period, start: number) => {
      const order = this.periods.indexOf(found);
      return order < now || (order === now && start <= time);
    };
    return {
      events: this.events.filter((event) => isPast(event.period, event.time)),
      reels: this.reels
        .filter((reel) => isPast(reel.period, reel.start))
        .map((reel) => {
          if (reel.period !== period) return reel;
          const samples = Math.floor((time - reel.start) / reel.step) + 1;
          return { ...reel, data: reel.data.slice(0, samples * width(reel)) };
        }),
    };
  }

  /** What the bodies do in a period, such as kicking and diving. */
  actsOf(period: Period): readonly Act[] {
    const acts = this.acts.get(period) ?? actsOf(this, period);
    this.acts.set(period, acts);
    return acts;
  }

  /** How long each side had the ball until a moment of a period. Only the proportion matters. */
  possession(period: Period, time: number): Record<Side, number> {
    const minutes = this.possessions.get(period) ?? [];
    return minutes[Math.min(minutes.length - 1, Math.floor(time / perMinute))] ?? nobody;
  }

  /** The closest sample, without the smoothing of `frame`. */
  sample(period: Period, time: number): Frame {
    const reel = this.reelAt(period, time);
    const index = clampIndex(reel, Math.round((time - reel.start) / reel.step));
    return frameOf(reel, index, index, 0, time, (figure) => value(reel, index, figure + 2));
  }

  frame(period: Period, time: number): Frame {
    const reel = this.reelAt(period, time);
    const position = clampIndex(reel, (time - reel.start) / reel.step);
    const index = Math.floor(position);
    const next = clampIndex(reel, index + 1);
    return frameOf(reel, index, next, position - index, time, (figure) =>
      facing(reel, position, figure + 2),
    );
  }

  private reelAt(period: Period, time: number): Reel {
    const reels = this.reels.filter((reel) => reel.period === period);
    const reel = reels.findLast(({ start }) => start <= time) ?? reels[0];
    if (!reel) throw new Error(`No footage of ${period}`);
    return reel;
  }

  private addPossession(period: Period): Record<Side, number>[] {
    const minutes: Record<Side, number>[] = [];
    const total = { home: 0, away: 0 };
    for (const reel of this.reels) {
      if (reel.period !== period) continue;
      for (let index = 0; index < samplesOf(reel); index++) {
        const owner = reel.actors[raw(reel, index, 3)];
        if (owner) total[owner.side]++;
        minutes[Math.floor((reel.start + index * reel.step) / perMinute)] = { ...total };
      }
    }
    return minutes;
  }
}

const nobody = { home: 0, away: 0 };
const width = ({ actors }: Reel) => head + actors.length * 3;
const samplesOf = (reel: Reel) => reel.data.length / width(reel);
const raw = (reel: Reel, index: number, field: number) =>
  reel.data[index * width(reel) + field] as number;
const value = (reel: Reel, index: number, field: number) => raw(reel, index, field) / 100;
const clampIndex = (reel: Reel, index: number) => Math.max(0, Math.min(samplesOf(reel) - 1, index));

function frameOf(
  reel: Reel,
  from: number,
  to: number,
  part: number,
  time: number,
  faceOf: (figure: number) => number,
): Frame {
  const at = (field: number) => {
    const start = value(reel, from, field);
    return start + (value(reel, to, field) - start) * part;
  };
  // In a restart the engine puts the ball in its place at once, and it must not fly there.
  const hasJumped =
    Math.hypot(
      value(reel, from, 0) - value(reel, to, 0),
      value(reel, from, 1) - value(reel, to, 1),
    ) > 4;
  const ball = hasJumped ? (field: number) => value(reel, from, field) : at;
  return {
    time,
    ball: { x: ball(0), y: ball(1), z: ball(2) },
    ownerId: reel.actors[raw(reel, from, 3)]?.id,
    isHeld: value(reel, from, 4) > 0,
    figures: reel.actors.map((actor, order) => {
      const field = head + order * 3;
      return { ...actor, x: at(field), y: at(field + 1), face: faceOf(field) };
    }),
  };
}

/** The engine turns a player at once, sometimes back and forth: the body follows half a second. */
function facing(reel: Reel, position: number, field: number): number {
  let sin = 0;
  let cos = 0;
  for (let index = Math.ceil(position - head); index <= position + head; index++) {
    const weight = head + 0.5 - Math.abs(index - position);
    const face = value(reel, clampIndex(reel, index), field);
    sin += weight * Math.sin(face);
    cos += weight * Math.cos(face);
  }
  return Math.atan2(sin, cos);
}
