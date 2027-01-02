import {
  clamp,
  distance,
  forward,
  goalHeight,
  goalWidth,
  isKeeper,
  type Match,
  noise,
  pressure,
  random,
  skill,
} from "./match";
import type { Agent, Kick, MatchState, PersonId } from "./model";
import { stepsPerSecond } from "./model";

const dt = 1 / stepsPerSecond;
const gravity = 9.81;
type Ball = MatchState["ball"];
type Flight = Pick<Ball, "x" | "y" | "z" | "vx" | "vy" | "vz">;

/** Moves a ball nobody controls by `time` seconds. */
export function moveBall(ball: Flight, time = dt) {
  ball.x += ball.vx * time;
  ball.y += ball.vy * time;
  if (ball.z > 0 || ball.vz > 0) {
    ball.z += ball.vz * time;
    ball.vz -= gravity * time;
    const air = 1 - 0.12 * time;
    ball.vx *= air;
    ball.vy *= air;
    if (ball.z <= 0) {
      ball.z = 0;
      const bounce = -ball.vz * 0.5;
      ball.vz = bounce > 0.8 ? bounce : 0;
      ball.vx *= 0.75;
      ball.vy *= 0.75;
    }
    return;
  }
  const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
  const next = Math.max(0, speed * (1 - 0.3 * time) - 1.3 * time);
  const rest = speed > 0 ? next / speed : 0;
  ball.vx *= rest;
  ball.vy *= rest;
}

const netDepth = 2;
/** Meters from the pitch to the boards around it. */
const boards = 4;

/** Keeps a ball that left the pitch moving, until it is back in place for the restart. */
export function rollOut(match: Match) {
  const { ball, restart, clock } = match.state;
  if (!restart) return;
  if (clock >= restart.ready - 3 * stepsPerSecond) {
    Object.assign(ball, { x: restart.x, y: restart.y, z: 0, vx: 0, vy: 0, vz: 0 });
    return;
  }
  const { length, width } = match.input.pitch;
  const before = { x: ball.x, y: ball.y, z: ball.z };
  const isInNet = ({ x, y, z }: typeof before) => {
    const behind = Math.max(-x, x - length);
    const off = Math.abs(y - width / 2);
    return behind > 0 && behind <= netDepth && off <= goalWidth / 2 && z <= goalHeight;
  };
  moveBall(ball);
  let limit = { x: boards, minY: -boards, maxY: width + boards };
  // Only a goal is followed by a kick-off.
  if (restart.kind === "kickOff" || isInNet(before)) {
    limit = { x: netDepth, minY: (width - goalWidth) / 2, maxY: (width + goalWidth) / 2 };
    ball.z = Math.min(ball.z, goalHeight);
  } else if (isInNet(ball)) {
    // The net also stops a ball that comes from outside.
    Object.assign(ball, before);
    ball.vx = ball.vy = 0;
  }
  const x = clamp(ball.x, -limit.x, length + limit.x);
  const y = clamp(ball.y, limit.minY, limit.maxY);
  if (x !== ball.x || y !== ball.y) ball.vx = ball.vy = 0;
  ball.x = x;
  ball.y = y;
}

export interface PathPoint {
  time: number;
  x: number;
  y: number;
  z: number;
}

/** Where a free ball will be over the next five seconds. */
export function predict(match: Match): PathPoint[] {
  const { x, y, z, vx, vy, vz } = match.state.ball;
  const flight = { x, y, z, vx, vy, vz };
  const path: PathPoint[] = [{ time: 0, x, y, z }];
  for (let index = 1; index <= 50; index++) {
    moveBall(flight, 0.1);
    path.push({ time: index / 10, x: flight.x, y: flight.y, z: flight.z });
  }
  return path;
}

/** The first point of the path the player reaches in time, or its end. */
export function meet(agent: Agent, path: readonly PathPoint[]): PathPoint {
  const speed = agent.speed * 0.9;
  for (const point of path) {
    if (point.z > 2) continue;
    const needed = Math.max(0, distance(agent.x, agent.y, point.x, point.y) - 0.8) / speed;
    if (needed + (needed > 0 ? 0.15 : 0) <= point.time) return point;
  }
  const last = path.at(-1) as PathPoint;
  return { ...last, time: last.time + distance(agent.x, agent.y, last.x, last.y) / speed };
}

/** Seconds a pass takes. Lofted ones fly over players, and ground ones arrive still rolling. */
export function passTime(length: number, lofted: boolean): number {
  return lofted ? 0.75 + length / 34 : length / (groundSpeed(length) * 0.78);
}
const groundSpeed = (length: number) => Math.min(27, Math.sqrt(30 + 2.6 * length) + 0.3 * length);

function release(
  match: Match,
  agent: Agent,
  kick: Pick<Kick, "kind" | "targetId"> & Partial<Kick>,
) {
  const { ball } = match.state;
  ball.ownerId = null;
  ball.held = false;
  ball.passerId = null;
  ball.shooterId = kick.kind === "shot" ? agent.playerId : null;
  ball.lastId = agent.playerId;
  ball.lastSide = agent.side;
  ball.kick = {
    playerId: agent.playerId,
    side: agent.side,
    age: 0,
    offside: [],
    tried: [],
    restart: false,
    guess: null,
    ...kick,
  };
  agent.wait = Math.max(agent.wait, 8);
}

export interface PassPlan {
  targetId: PersonId;
  x: number;
  y: number;
  lofted: boolean;
}

/** Sends the ball towards a point, missing it by more the worse the player and the moment are. */
export function kickPass(
  match: Match,
  agent: Agent,
  plan: PassPlan,
  quality: number,
  options: { offside?: PersonId[]; restart?: boolean; kind?: "pass" | "clearance" } = {},
) {
  const { ball } = match.state;
  const dx = plan.x - ball.x;
  const dy = plan.y - ball.y;
  const length = Math.max(1, Math.sqrt(dx * dx + dy * dy));
  const strain = options.restart ? 0 : pressure(match, agent.side, agent.x, agent.y);
  const spread = (1.25 - quality) * (0.045 + 0.05 * strain) * (plan.lofted ? 1.25 : 1);
  const side = noise(match) * spread;
  const pace = 1 + noise(match) * spread * 0.8;
  const size = Math.sqrt(1 + side * side);
  const ux = (dx - dy * side) / length / size;
  const uy = (dy + dx * side) / length / size;
  let speed = groundSpeed(length) * pace;
  ball.z = 0;
  ball.vz = 0;
  if (plan.lofted) {
    const time = passTime(length, true);
    ball.vz = (gravity * time) / 2;
    speed = (length / (time * (1 - 0.06 * time))) * pace;
  }
  ball.vx = ux * speed;
  ball.vy = uy * speed;
  release(match, agent, {
    kind: options.kind ?? "pass",
    targetId: plan.targetId,
    offside: options.offside ?? [],
    restart: options.restart ?? false,
  });
}

/** Shoots at a point of the goal line. Errors grow with the distance. */
export function kickShot(
  match: Match,
  agent: Agent,
  goal: number,
  aim: { y: number; z: number; speed: number; error: number },
  options: { restart?: boolean; guess?: number } = {},
) {
  const { ball } = match.state;
  const length = Math.max(1, distance(ball.x, ball.y, goal, aim.y));
  const y = aim.y + noise(match) * aim.error * length;
  const z = Math.max(0.05, aim.z + noise(match) * aim.error * length * 0.55);
  const dx = goal - ball.x;
  const dy = y - ball.y;
  const real = Math.max(0.5, Math.sqrt(dx * dx + dy * dy));
  const time = real / aim.speed;
  ball.vx = (dx / real) * aim.speed;
  ball.vy = (dy / real) * aim.speed;
  ball.vz = (z - ball.z + (gravity * time * time) / 2) / time;
  release(match, agent, {
    kind: "shot",
    targetId: null,
    restart: options.restart ?? false,
    guess: options.guess ?? null,
  });
}

/** Sends the ball away from what it hit, in a direction nobody controls. */
export function deflect(match: Match, keep: number, awayX: number) {
  const { ball } = match.state;
  const speed =
    Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy) * keep * (0.6 + 0.8 * random(match));
  const across = noise(match) * 0.9;
  const size = Math.sqrt(1 + across * across);
  ball.vx = (awayX / size) * speed;
  ball.vy = (across / size) * speed;
  ball.vz = random(match) * 3;
}

/** A player gets the ball and, unless it is a hand, keeps it at the feet. */
export function takeBall(match: Match, agent: Agent, held = false) {
  const { ball } = match.state;
  ball.passerId =
    ball.kick?.kind === "pass" && ball.kick.side === agent.side ? ball.kick.playerId : null;
  ball.kick = null;
  ball.shooterId = null;
  ball.ownerId = agent.playerId;
  ball.held = held;
  ball.lastId = agent.playerId;
  ball.lastSide = agent.side;
  ball.vx = ball.vy = ball.vz = ball.z = 0;
  const touch = held ? 70 : 20 - 9 * skill(match, agent, "firstTouch");
  agent.wait = Math.max(0, Math.round(touch + random(match) * (held ? 60 : 14)));
  agent.run = 0;
}

/** Keeps the ball with its owner. */
export function carryBall(match: Match, owner: Agent) {
  const { ball } = match.state;
  ball.x = owner.x + owner.faceX * 0.5;
  ball.y = owner.y + owner.faceY * 0.5;
  ball.z = ball.held ? 1 : 0;
}

/** How far from the body, and how high, a player can play a free ball now. */
export function reach(match: Match, agent: Agent, kick: Kick | null) {
  const { ball } = match.state;
  const keeper = isKeeper(agent) && forward(match, agent.side, agent.x) < 17;
  if (kick?.kind === "shot" && kick.side !== agent.side) {
    if (!keeper) return { radius: 0.6, height: 1.8 };
    const reflexes = skill(match, agent, "reflexes");
    const delay = kick.guess === null ? 0.18 - 0.14 * reflexes : 0.14;
    const dive = clamp(kick.age / stepsPerSecond - delay, 0, 0.65);
    const wrongWay = kick.guess !== null && kick.guess !== Math.sign(Math.round(ball.vy / 1.5));
    const pace = wrongWay ? 0.5 : 3.9 + 1.8 * reflexes + 0.8 * skill(match, agent, "agility");
    return { radius: (kick.guess === null ? 1.1 : 0.85) + dive * pace, height: 2.5 };
  }
  const head = (match.players.get(agent.playerId)?.heightCm ?? 180) / 100;
  const jump = 0.15 + 0.5 * skill(match, agent, "jumping");
  if (keeper) return { radius: 1.3, height: head + jump + 0.5 };
  return { radius: 0.9, height: head + jump };
}
