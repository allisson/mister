import { meet, type PathPoint, predict } from "./ball";
import { offsideLine, playBall } from "./decisions";
import {
  across,
  clamp,
  direction,
  distance,
  findAgent,
  forward,
  goalX,
  inBox,
  isKeeper,
  type Match,
  other,
  playSpot,
  pressure,
  random,
  refreshLegs,
  sides,
  skill,
} from "./match";
import { type Agent, type MatchState, type Side, stepsPerSecond } from "./model";
import { tryTackle } from "./referee";

const dt = 1 / stepsPerSecond;
/** Players look at the pitch again every this many steps: four times per second. */
export const thinkEvery = 5;

export function aim(match: Match, agent: Agent, x: number, y: number, effort: number) {
  const { length, width } = match.input.pitch;
  agent.targetX = clamp(x, -2, length + 2);
  agent.targetY = clamp(y, -2, width + 2);
  agent.effort = effort;
}

/** Enough to get there in time without running more than needed. */
const jog = (agent: Agent, x: number, y: number, least = 0.3) =>
  clamp(distance(agent.x, agent.y, x, y) / 14, least, 0.8);

/** Turns a point seen by the side into one of the pitch. */
const place = (match: Match, side: Side, ahead: number, sideways: number) => ({
  x: forward(match, side, ahead),
  y: across(match, side, sideways),
});

/** Meters a team moves up when it is losing late in the match, or back when it is winning. */
function urge({ state, input }: Match, side: Side): number {
  const late =
    state.period === "secondHalf"
      ? state.clock / stepsPerSecond / 60 > input.rules.halfMinutes - 30
      : state.period !== "firstHalf";
  return late ? 4 * Math.sign(state.score[other(side)] - state.score[side]) : 0;
}

/** Where the formation puts a player, given where the ball is or will be played. */
function shape(match: Match, agent: Agent, attacking: boolean) {
  const { length, width } = match.input.pitch;
  const { side } = agent;
  const { x, y } = playSpot(match);
  const ballAhead = forward(match, side, x);
  const ballAcross = across(match, side, y);
  const line =
    (attacking ? clamp(ballAhead - 30, 20, 50) : clamp(ballAhead - 17, 8, 42)) + urge(match, side);
  const depth = attacking ? 46 : 27;
  const spread = attacking ? 0.9 : 0.56;
  const shift = attacking ? 0.18 : 0.5;
  const ahead = line + ((agent.place.x - 0.2) / 0.6) * depth;
  const sideways =
    width / 2 + (agent.place.y - 0.5) * width * spread + (ballAcross - width / 2) * shift;
  return { ahead: clamp(ahead, 3, length - 7), sideways: clamp(sideways, 3, width - 3) };
}

/** Sets what every player does next, for a live ball. */
export function think(match: Match) {
  const { ball, agents } = match.state;
  for (const agent of agents) refreshLegs(match, agent);
  const owner = findAgent(match, ball.ownerId);
  const attacking = owner?.side ?? ball.kick?.side ?? ball.lastSide;
  const path = owner ? undefined : predict(match);
  const busy = new Set<Agent>();
  if (owner) busy.add(owner);
  for (const side of sides) {
    if (path) chase(match, side, path, busy);
    else if (owner && owner.side !== side && !ball.held) press(match, side, owner, busy);
  }
  const line = offsideLine(match, attacking);
  for (const agent of agents) {
    if (busy.has(agent)) continue;
    if (isKeeper(agent)) guard(match, agent, owner);
    else if (agent.side === attacking) support(match, agent, owner, line);
    else defend(match, agent);
  }
  // Last, so that everyone decided from the same picture of the pitch.
  for (const agent of agents) {
    if (agent.intent === "press" && owner && agent.side !== owner.side) {
      tryTackle(match, agent, owner);
      if (match.state.phase !== "live" || ball.ownerId !== owner.playerId) return;
    }
  }
  if (owner) playBall(match, owner);
}

/** Sends the player who gets to a free ball first, and the one it was meant for. */
function chase(match: Match, side: Side, path: readonly PathPoint[], busy: Set<Agent>) {
  const { kick } = match.state.ball;
  let best: { agent: Agent; point: PathPoint } | undefined;
  let second: { agent: Agent; point: PathPoint } | undefined;
  for (const agent of match.state.agents) {
    if (agent.side !== side || (kick?.restart && kick.playerId === agent.playerId)) continue;
    const point = meet(agent, path);
    if (isKeeper(agent) && !inBox(match, side, point.x, point.y)) continue;
    if (kick?.kind === "shot" && isKeeper(agent)) continue;
    if (kick?.offside.includes(agent.playerId)) continue;
    const time = point.time - (kick?.targetId === agent.playerId ? 0.4 : 0);
    if (!best || time < best.point.time) {
      second = best;
      best = { agent, point: { ...point, time } };
    } else if (!second || time < second.point.time) second = { agent, point: { ...point, time } };
  }
  for (const found of [best, second]) {
    if (!found || !best || found.point.time > best.point.time + 0.35) continue;
    found.agent.intent = "chase";
    aim(match, found.agent, found.point.x, found.point.y, 1);
    busy.add(found.agent);
  }
}

/** The nearest player goes to the ball, and the next one covers him. */
function press(match: Match, side: Side, owner: Agent, busy: Set<Agent>) {
  const near = match.state.agents
    .filter((agent) => agent.side === side && !isKeeper(agent) && agent.wait === 0)
    .map((agent) => {
      const away = distance(agent.x, agent.y, owner.x, owner.y);
      // Someone behind the play gets there later than someone ahead of it.
      const beaten = forward(match, side, agent.x) > forward(match, side, owner.x) + 1;
      return { agent, away, late: away + (beaten ? 6 : 0) };
    })
    .sort((a, b) => a.late - b.late);
  const [first, second] = near;
  const deep = forward(match, side, owner.x);
  const goal = goalX(match, owner.side);
  const middle = match.input.pitch.width / 2;
  const size = Math.max(1, distance(owner.x, owner.y, goal, middle));
  const ux = (goal - owner.x) / size;
  const uy = (middle - owner.y) / size;
  // High up the pitch, a team waits instead of chasing defenders around.
  if (first && first.away < (deep > 75 ? 9 : 24)) {
    const { agent, away } = first;
    agent.intent = "press";
    const gap = Math.min(1, away * 0.3);
    aim(
      match,
      agent,
      owner.x + owner.vx * 0.3 + ux * gap,
      owner.y + owner.vy * 0.3 + uy * gap,
      away > 2.5 ? 0.95 : 0.8,
    );
    busy.add(agent);
  }
  if (second && second.away < 16 && deep < 60) {
    const { agent, away } = second;
    agent.intent = away < 1.8 ? "press" : "cover";
    aim(match, agent, owner.x + ux * 4, owner.y + uy * 4, 0.8);
    busy.add(agent);
  }
}

/** Between the formation and the closest opponent, closer to him near the goal. */
function defend(match: Match, agent: Agent) {
  const { side } = agent;
  const { ahead, sideways } = shape(match, agent, false);
  const { x, y } = place(match, side, ahead, sideways);
  let rival: Agent | undefined;
  let nearest = 11;
  for (const found of match.state.agents) {
    if (found.side === side || isKeeper(found)) continue;
    const away = distance(found.x, found.y, x, y);
    if (away < nearest) {
      nearest = away;
      rival = found;
    }
  }
  const effort = forward(match, side, match.state.ball.x) < 40 ? 0.55 : 0.35;
  agent.intent = rival ? "mark" : "shape";
  if (!rival) {
    aim(match, agent, x, y, jog(agent, x, y, effort));
    return;
  }
  const deep = forward(match, side, rival.x);
  const weight = clamp(1.15 - deep / 55, 0.25, 0.9) * (0.7 + 0.3 * skill(match, agent, "marking"));
  const goal = goalX(match, other(side));
  const middle = match.input.pitch.width / 2;
  const size = Math.max(1, distance(rival.x, rival.y, goal, middle));
  const markX = rival.x + rival.vx * 0.4 + ((goal - rival.x) / size) * 1.3;
  const markY = rival.y + rival.vy * 0.4 + ((middle - rival.y) / size) * 1.3;
  const toX = x + (markX - x) * weight;
  const toY = y + (markY - y) * weight;
  // Nobody follows a run with a lazy step.
  const chasing = rival.intent === "run" && deep < 45 ? 0.95 : effort;
  aim(match, agent, toX, toY, jog(agent, toX, toY, chasing));
}

/** Without the ball, with a team-mate on it: run behind, attack the box or offer a pass. */
function support(match: Match, agent: Agent, owner: Agent | undefined, line: number) {
  const { side, place: role } = agent;
  const { length, width } = match.input.pitch;
  const { ball } = match.state;
  const own = forward(match, side, agent.x);
  const ballAhead = forward(match, side, ball.x);
  const ballAcross = across(match, side, ball.y);
  if (agent.run > 0) {
    agent.intent = "run";
    const towards = width / 2 + (across(match, side, agent.y) - width / 2) * 0.75;
    const { x, y } = place(match, side, Math.min(length - 6, own + 12), towards);
    aim(match, agent, x, y, 1);
    return;
  }
  const attacker = role.x > 0.45;
  const ready = owner && owner.wait <= 8 && pressure(match, side, owner.x, owner.y) < 0.6;
  if (attacker && ready && own < line && own > line - 9 && ballAhead > 25 && length - line > 14) {
    if (random(match) < 0.03 + 0.16 * skill(match, agent, "offTheBall") * (role.x - 0.2)) {
      agent.run = 2 * stepsPerSecond;
      agent.intent = "run";
      return;
    }
  }
  let { ahead, sideways } = shape(match, agent, true);
  let effort = 0.35;
  if (ballAhead > length - 32 && role.x > 0.45) {
    // The ball is near the goal: fill the box, away from the side it comes from.
    const from = ballAcross < width / 2 ? 1 : -1;
    const wide = Math.abs(ballAcross - width / 2) > 13;
    if (role.x > 0.65) {
      ahead = length - (wide ? 7.5 : 11);
      sideways = width / 2 + (role.y < 0.5 ? -1 : 1) * 4 + from * 1.5;
      effort = 0.85;
    } else if (wide && Math.abs(role.y - 0.5) > 0.25 && Math.sign(role.y - 0.5) === from) {
      ahead = length - 9;
      sideways = width / 2 + from * 9;
      effort = 0.8;
    }
  }
  let { x, y } = place(match, side, Math.min(ahead, line - 0.4), sideways);
  // A step away from the closest marker opens a passing lane.
  for (const rival of match.state.agents) {
    if (rival.side === side) continue;
    const away = distance(rival.x, rival.y, x, y);
    if (away > 0.1 && away < 5) {
      const push = ((5 - away) / away) * 0.5 * (0.5 + skill(match, agent, "offTheBall"));
      y += (y - rival.y) * push;
      x -= direction(match, side) * Math.abs(x - rival.x) * push * 0.6;
      break;
    }
  }
  agent.intent = "shape";
  aim(match, agent, x, clamp(y, 2, width - 2), jog(agent, x, y, effort));
}

/** The goalkeeper stays between the ball and the goal, and leaves it when nobody else can help. */
function guard(match: Match, agent: Agent, owner: Agent | undefined) {
  const { ball } = match.state;
  const { side } = agent;
  const goal = goalX(match, other(side));
  const middle = match.input.pitch.width / 2;
  const away = Math.max(0.5, distance(ball.x, ball.y, goal, middle));
  const threatens = owner && owner.side !== side;
  let out = clamp(away * 0.13, 1.2, 14);
  agent.intent = "shape";
  let effort = 0.5;
  if (threatens && away < 22 && away > 6) {
    const alone = !match.state.agents.some(
      (mate) =>
        mate.side === side &&
        mate !== agent &&
        distance(mate.x, mate.y, goal, middle) < away &&
        distance(mate.x, mate.y, owner.x, owner.y) < 7,
    );
    if (alone) {
      out = away * (0.35 + 0.3 * skill(match, agent, "rushingOut"));
      effort = 1;
      agent.intent = "press";
    }
  }
  // Poor positioning leaves more of one side open.
  const slip = (1 - skill(match, agent, "goalkeeperPositioning")) * 0.35;
  const x = goal + ((ball.x - goal) / away) * out;
  const y = middle + ((ball.y - middle) / away) * out * (1 - slip);
  aim(match, agent, x, y, Math.max(effort, jog(agent, x, y, 0.5)));
}

/** Accelerates, turns and tires a player for one step. */
export function move(match: Match, agent: Agent) {
  const dx = agent.targetX - agent.x;
  const dy = agent.targetY - agent.y;
  const left = Math.sqrt(dx * dx + dy * dy);
  const top = agent.speed;
  const owns = match.state.ball.ownerId === agent.playerId;
  const wanted = Math.min(top * agent.effort * (owns ? 0.88 : 1), left * 3);
  const wantX = left > 0.05 ? (dx / left) * wanted : 0;
  const wantY = left > 0.05 ? (dy / left) * wanted : 0;
  const changeX = wantX - agent.vx;
  const changeY = wantY - agent.vy;
  const change = Math.sqrt(changeX * changeX + changeY * changeY);
  const limit = agent.burst * dt;
  const part = change > limit ? limit / change : 1;
  agent.vx += changeX * part;
  agent.vy += changeY * part;
  agent.x += agent.vx * dt;
  agent.y += agent.vy * dt;
  const speed = Math.sqrt(agent.vx * agent.vx + agent.vy * agent.vy);
  const { ball } = match.state;
  const lookX = speed > 1 ? agent.vx : ball.x - agent.x;
  const lookY = speed > 1 ? agent.vy : ball.y - agent.y;
  const look = Math.sqrt(lookX * lookX + lookY * lookY);
  if (look > 0.01 && !(owns && speed <= 1)) {
    agent.faceX = lookX / look;
    agent.faceY = lookY / look;
  }
  const share = speed / top;
  const cost = 0.0009 + 0.0054 * share * share * share;
  agent.energy = Math.max(0.05, agent.energy - cost * agent.drain * dt);
  if (agent.wait > 0) agent.wait--;
  if (agent.run > 0) agent.run--;
}

type Restart = NonNullable<MatchState["restart"]>;

/** Sends everyone to their places for a restart. */
export function prepare(match: Match, restart: Restart) {
  const { agents } = match.state;
  const { length, width } = match.input.pitch;
  const { kind, side, x, y } = restart;
  const rivals = other(side);
  const ahead = forward(match, side, x);
  const middle = width / 2;
  const goal = goalX(match, side);
  const inDanger = kind === "corner" || (kind === "freeKick" && ahead > length - 32);
  const headers = inDanger ? boxPlayers(match, side, restart) : [];
  const wall =
    kind === "freeKick" && ahead > length - 30 && Math.abs(y - middle) < 20
      ? agents
          .filter((agent) => agent.side === rivals && !isKeeper(agent) && agent.place.x > 0.4)
          .slice(0, 4)
      : [];
  let marked = 0;
  for (const agent of agents) refreshLegs(match, agent);
  for (const agent of agents) {
    agent.intent = "restart";
    agent.run = 0;
    if (agent.playerId === restart.takerId) {
      aim(match, agent, x, y, 0.75);
      continue;
    }
    let to: { x: number; y: number };
    if (match.state.period === "shootout") {
      to =
        isKeeper(agent) && agent.side === rivals
          ? { x: goal, y: middle }
          : {
              x: length / 2 + (agent.side === "home" ? -3 : 3),
              y: 8 + agents.indexOf(agent) * 2.2,
            };
    } else if (kind === "kickOff") {
      const at = Math.min(8 + ((agent.place.x - 0.2) / 0.6) * 42, length / 2 - 1);
      to = place(match, agent.side, isKeeper(agent) ? 3 : at, agent.place.y * width);
    } else if (isKeeper(agent)) {
      const own = goalX(match, other(agent.side));
      const out = agent.side === rivals && inDanger ? 1.5 : kind === "penalty" ? 0 : 6;
      to = { x: own + Math.sign(length / 2 - own) * out, y: middle };
      if (kind === "goalKick" && agent.side === rivals)
        to.x = own + Math.sign(length / 2 - own) * 14;
    } else if (kind === "penalty") {
      const order = agents.indexOf(agent);
      to = place(match, side, length - 18 - (order % 3) * 1.5, 12 + order * 2);
    } else if (wall.includes(agent)) {
      const size = Math.max(1, distance(x, y, goal, middle));
      const ux = (goal - x) / size;
      const uy = (middle - y) / size;
      const off = (wall.indexOf(agent) - (wall.length - 1) / 2) * 0.6;
      to = { x: x + ux * 9.4 - uy * off, y: y + uy * 9.4 + ux * off };
    } else if (headers.includes(agent)) {
      const spot = boxSpots[headers.indexOf(agent)] as readonly [number, number];
      to = place(
        match,
        side,
        length - spot[0],
        width / 2 + spot[1] * (across(match, side, y) < middle ? 1 : -1),
      );
    } else if (inDanger && agent.side === rivals && agent.place.x < 0.7) {
      const target = headers[marked++];
      to = target
        ? { x: target.targetX + Math.sign(goal - length / 2) * 1, y: target.targetY }
        : place(match, rivals, 6 + marked * 1.2, middle + (marked % 2 ? 4 : -4));
    } else {
      const spot = shape(match, agent, agent.side === side);
      const most = agent.side === side ? offsideLine(match, side) - 0.5 : length;
      to = place(match, agent.side, Math.min(spot.ahead, most), spot.sideways);
    }
    // Opponents have to leave the ball alone.
    const least =
      agent.side === side ? 0 : kind === "throwIn" ? 2.5 : kind === "dropBall" ? 4.5 : 9.4;
    const away = distance(to.x, to.y, x, y);
    if (away < least) {
      const inward = { x: Math.sign(length / 2 - x) || 1, y: Math.sign(middle - y) || 1 };
      const ux = away > 0.5 ? (to.x - x) / away : inward.x * 0.7;
      const uy = away > 0.5 ? (to.y - y) / away : inward.y * 0.7;
      to = { x: x + ux * least, y: y + uy * least };
      if (to.y < 0 || to.y > width) to.y = y + inward.y * least;
      if (to.x < 0 || to.x > length) to.x = x + inward.x * least;
    }
    aim(match, agent, to.x, to.y, jog(agent, to.x, to.y, kind === "kickOff" ? 0.5 : 0.45));
  }
}
/** Meters from the goal line, and from the middle, away from the side of the ball. */
const boxSpots = [
  [6, -2.5],
  [7, 3],
  [9.5, 0],
  [11, 5.5],
  [12, -5],
] as const;

/** The best headers go up for corners and crossed free kicks. */
function boxPlayers(match: Match, side: Side, { takerId }: Restart): Agent[] {
  return match.state.agents
    .filter((agent) => agent.side === side && !isKeeper(agent) && agent.playerId !== takerId)
    .map((agent) => ({
      agent,
      value: skill(match, agent, "heading") + 0.6 * skill(match, agent, "jumping"),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, boxSpots.length)
    .map(({ agent }) => agent);
}

/** Whether the taker is at the ball and opponents are where the laws want them. */
export function isReady(match: Match, { kind, side, x, y, takerId }: Restart): boolean {
  const half = match.input.pitch.length / 2;
  return match.state.agents.every((agent) => {
    const away = distance(agent.x, agent.y, x, y);
    if (agent.playerId === takerId) return away < 1;
    if (kind === "kickOff" && forward(match, agent.side, agent.x) > half) return false;
    if (agent.side === side) return true;
    if (isKeeper(agent) && kind === "penalty") return Math.abs(agent.x - goalX(match, side)) < 0.5;
    return away > (kind === "throwIn" ? 2 : kind === "dropBall" ? 4 : 9.15);
  });
}

/** For when somebody takes too long, as after an injury on the other side of the pitch. */
export function putInPlace(match: Match) {
  for (const agent of match.state.agents) {
    agent.x = agent.targetX;
    agent.y = agent.targetY;
    agent.vx = agent.vy = 0;
  }
}
