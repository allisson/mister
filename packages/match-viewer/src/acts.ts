import type { Period, PersonId } from "@mister/match-engine";
import type { Footage, Frame } from "./footage";

interface Timed {
  /** Milliseconds since the start of the period. */
  time: number;
  playerId: PersonId;
}

export interface Dive extends Timed {
  kind: "dive";
  /** 1 to the right of the goalkeeper and -1 to the left. */
  to: 1 | -1;
  /** Meters to the ball: sideways, forward and up. */
  reach: number;
  ahead: number;
  height: number;
  /** Where he falls, which way he looks and how many seconds he takes to get back in the match. */
  x: number;
  y: number;
  face: number;
  back: number;
}

/** Something a body does that its position does not show, read from the events. */
export type Act =
  | (Timed & { kind: "kick"; power: number })
  | (Timed & { kind: "header" | "slide" | "fall" })
  | (Timed & { kind: "joy"; isScorer: boolean })
  | Dive;

const seconds = 1000;
/** How long before and after its time an act can still move a body. */
const before = 0.4 * seconds;
const after = 8 * seconds;

export const actsAround = (acts: readonly Act[], time: number): Act[] =>
  acts.filter((act) => act.time - before <= time && time <= act.time + after);

export function actsOf(footage: Footage, period: Period): Act[] {
  const acts: Act[] = [];
  for (const event of footage.events) {
    if (event.period !== period) continue;
    const { time } = event;
    switch (event.type) {
      case "pass":
      case "shot": {
        const { playerId } = event;
        const power = event.type === "shot" ? 1.1 : event.style === "ground" ? 0.6 : 0.95;
        if (event.style === "header") acts.push({ kind: "header", time, playerId });
        else acts.push({ kind: "kick", time, playerId, power });
        break;
      }
      case "clearance":
        acts.push({ kind: "kick", time, playerId: event.playerId, power: 1 });
        break;
      case "tackle":
        acts.push({ kind: "slide", time, playerId: event.playerId });
        break;
      case "foul":
        acts.push({ kind: "fall", time, playerId: event.opponentId });
        break;
      case "save":
        acts.push(...dive(footage, period, time, event.playerId));
        break;
      case "goal": {
        const { figures } = footage.sample(period, time);
        const keeper = figures.find(({ isKeeper, side }) => isKeeper && side !== event.side);
        if (keeper) {
          const close = closest(footage, period, time, keeper.id);
          // He does not go for a ball that is out of reach.
          if (close.away <= 3) acts.push(...dive(footage, period, close.time, keeper.id));
        }
        const scorer = figures.find(({ id }) => id === event.playerId);
        for (const { id, side, isKeeper, x, y } of figures) {
          if (side !== event.side || isKeeper) continue;
          const isScorer = id === event.playerId;
          if (scorer && Math.hypot(x - scorer.x, y - scorer.y) > 26) continue;
          acts.push({ kind: "joy", time: time + (isScorer ? 0 : 250), playerId: id, isScorer });
        }
        break;
      }
    }
  }
  return acts;
}

/** When the ball passes closest to the goalkeeper on its way in. */
function closest(footage: Footage, period: Period, goal: number, keeperId: PersonId) {
  let best = { time: goal, away: Number.POSITIVE_INFINITY };
  for (let time = Math.max(0, goal - 1.5 * seconds); time <= goal; time += 50) {
    const { ball, figures } = footage.sample(period, time);
    const keeper = figures.find(({ id }) => id === keeperId);
    const away = keeper ? Math.hypot(ball.x - keeper.x, ball.y - keeper.y) : best.away;
    if (away < best.away) best = { time, away };
  }
  return best;
}

function dive(footage: Footage, period: Period, time: number, playerId: PersonId): Dive[] {
  const keeperAt = (time: number) =>
    footage.sample(period, time).figures.find(({ id }) => id === playerId);
  const keeper = keeperAt(time);
  if (!keeper) return [];
  const { ball } = footage.sample(period, time);
  const { face } = keeper;
  const [dx, dy] = [ball.x - keeper.x, ball.y - keeper.y];
  const sideways = dy * Math.cos(face) - dx * Math.sin(face);
  const ground = keeperAt(time + 250) ?? keeper;
  const later = keeperAt(time + 1800) ?? ground;
  return [
    {
      kind: "dive",
      time,
      playerId,
      to: sideways > 0 ? -1 : 1,
      reach: Math.abs(sideways),
      ahead: dx * Math.cos(face) + dy * Math.sin(face),
      height: ball.z,
      x: ground.x,
      y: ground.y,
      face,
      back: Math.max(0.9, Math.hypot(later.x - ground.x, later.y - ground.y) / 2.2),
    },
  ];
}

const ease = (part: number) => {
  const inside = Math.max(0, Math.min(1, part));
  return inside * inside * (3 - 2 * inside);
};

/**
 * Keeps a goalkeeper on the ground where he landed, and then takes him back to where the engine has
 * him. Changes the frame, and returns how firmly each of them holds his direction.
 */
export function settle(frame: Frame, acts: readonly Act[]): Map<PersonId, number> {
  const firmness = new Map<PersonId, number>();
  for (const act of acts) {
    const since = (frame.time - act.time) / seconds;
    if (act.kind !== "dive" || since < -0.35 || since > 0.9 + act.back) continue;
    const keeper = frame.figures.find(({ id }) => id === act.playerId);
    if (!keeper) continue;
    const rest = 1 - ease((since - 0.9) / act.back);
    const stay = since < 0.25 ? 0 : rest;
    const turn = since < 0 ? ease((since + 0.35) / 0.35) : rest;
    const [dx, dy] = [(act.x - keeper.x) * stay, (act.y - keeper.y) * stay];
    keeper.x += dx;
    keeper.y += dy;
    keeper.face += turnBetween(keeper.face, act.face) * turn;
    firmness.set(keeper.id, turn);
    if (frame.isHeld && frame.ownerId === keeper.id) {
      frame.ball.x += dx;
      frame.ball.y += dy;
    }
  }
  return firmness;
}

/** The shortest turn from one direction to another. */
export const turnBetween = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));
