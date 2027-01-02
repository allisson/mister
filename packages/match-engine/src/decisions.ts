import { kickPass, kickShot, type PassPlan, passTime } from "./ball";
import {
  across,
  actor,
  clamp,
  direction,
  distance,
  emit,
  forward,
  goalHeight,
  goalWidth,
  goalX,
  isKeeper,
  type Match,
  noise,
  other,
  playSpot,
  pressure,
  random,
  skill,
} from "./match";
import { type Agent, type Decision, type PersonId, type Side, stepMs } from "./model";
import { ordersOf, trait, transition } from "./tactics";

/** How much it is worth to have the ball at a point: roughly, the chance of a goal from there. */
export function threat(match: Match, side: Side, x: number, y: number): number {
  const { length, width } = match.input.pitch;
  const near = clamp(1 - distance(x, y, goalX(match, side), width / 2) / 38, 0, 1);
  return 0.008 + (0.022 * forward(match, side, x)) / length + 0.14 * near * near;
}

/** What the opponents gain by taking the ball at a point. */
const danger = (match: Match, side: Side, x: number, y: number) =>
  0.012 + 0.8 * threat(match, other(side), x, y);

/** The chance that a shot from a point goes in, before looking at who shoots. */
export function shotChance(match: Match, side: Side, x: number, y: number): number {
  const goal = goalX(match, side);
  const middle = match.input.pitch.width / 2;
  const away = Math.max(1, distance(x, y, goal, middle));
  const angle = (goalWidth * Math.abs(goal - x)) / (away * away);
  return clamp(0.55 * angle * angle, 0, 0.75);
}

/** Opponents, other than the goalkeeper, between a point and the goal. */
function blockers(match: Match, side: Side, x: number, y: number): number {
  const goal = goalX(match, side);
  const middle = match.input.pitch.width / 2;
  const length = Math.max(0.1, distance(x, y, goal, middle));
  const ux = (goal - x) / length;
  const uy = (middle - y) / length;
  let found = 0;
  for (const agent of match.state.agents) {
    if (agent.side === side || isKeeper(agent)) continue;
    const along = (agent.x - x) * ux + (agent.y - y) * uy;
    const off = Math.abs((agent.x - x) * uy - (agent.y - y) * ux);
    if (along > 0.3 && along < length && off < 0.7 + along * 0.05) found++;
  }
  return found;
}

/** From what anyone can see before the shot. Who shoots and who is in goal do not count. */
function expectedGoals(
  match: Match,
  side: Side,
  style: "foot" | "header" | "freeKick" | "penalty",
): number {
  if (style === "penalty") return 0.76;
  const { x, y } = match.state.ball;
  if (style === "freeKick") return 0.04;
  let open = 1;
  for (let left = blockers(match, side, x, y); left > 0; left--) open *= 0.55;
  const chance = shotChance(match, side, x, y) * open * (1 - 0.3 * pressure(match, side, x, y));
  return chance * (style === "header" ? 0.53 : 0.86);
}

/** The line no attacker of `side` can be beyond: the ball, halfway or the second-last opponent. */
export function offsideLine(match: Match, side: Side): number {
  let last = -1;
  let second = -1;
  for (const agent of match.state.agents) {
    if (agent.side === side) continue;
    const at = forward(match, side, agent.x);
    if (at > last) {
      second = last;
      last = at;
    } else if (at > second) second = at;
  }
  return Math.max(second, forward(match, side, playSpot(match).x), match.input.pitch.length / 2);
}

const offsidePlayers = (match: Match, passer: Agent): PersonId[] => {
  const line = offsideLine(match, passer.side);
  return match.state.agents
    .filter(
      (agent) =>
        agent.side === passer.side &&
        agent !== passer &&
        forward(match, passer.side, agent.x) > line + 0.1,
    )
    .map((agent) => agent.playerId);
};

interface PassLimits {
  /** The longest pass allowed. */
  reach?: number;
  /** Restarts that cannot be offside. */
  free?: boolean;
  lofted?: boolean;
  /** Ignores opponents next to the taker, who cannot be there. */
  restart?: boolean;
}

interface PassOption extends PassPlan {
  /** Of getting there. */
  chance: number;
  value: number;
}

/** The pass that looks best to the player, if any team-mate can get one. */
export function bestPass(
  match: Match,
  agent: Agent,
  limits: PassLimits = {},
): PassOption | undefined {
  const { ball, agents } = match.state;
  const { length, width } = match.input.pitch;
  const { side } = agent;
  const line = offsideLine(match, side);
  const error = 0.02 * (1.25 - skill(match, agent, "decisions"));
  const sight = skill(match, agent, "vision");
  const orders = ordersOf(match, side);
  const bold = 0.1 * orders.mentality + 0.3 * trait(agent, "risk") + 0.15 * transition(match, side);
  const fear = 1.5 * (1 - bold);
  const isWide = Math.abs(ball.y - width / 2) > 13 && forward(match, side, ball.x) > length - 32;
  let best: PassOption | undefined;
  for (const mate of agents) {
    if (mate.side !== side || mate === agent) continue;
    const at = forward(match, side, mate.x);
    // A passer notices a clear offside, and not always a narrow one.
    if (!limits.free && at > line + 2 + Math.abs(noise(match)) * 8 * (1.6 - sight)) continue;
    for (const style of [0, 1, 2]) {
      const lofted = style === 1;
      if (limits.lofted !== undefined && lofted !== limits.lofted) continue;
      // The third one is played into the space ahead of a team-mate who runs.
      if (style === 2 && mate.intent !== "run") continue;
      let { x, y } = mate;
      for (let look = 0; look < 2; look++) {
        const time = passTime(distance(ball.x, ball.y, x, y), lofted);
        x = mate.x + mate.vx * time * (style === 2 ? 1.15 : 0.7);
        y = mate.y + mate.vy * time * (style === 2 ? 1 : 0.7);
      }
      x = clamp(x, 1.5, length - 1.5);
      y = clamp(y, 1.5, width - 1.5);
      const size = distance(ball.x, ball.y, x, y);
      if (size < 4 || size > (limits.reach ?? (lofted ? 62 : 42)) || (lofted && size < 16))
        continue;
      const technique = skill(match, agent, size > 28 ? "longPassing" : "passing");
      const chance =
        passChance(match, agent, mate, { x, y, size, lofted }) *
        clamp(1 - (size / (lofted ? 105 : 130)) * (1.35 - technique), 0.1, 1);
      const value =
        chance * threat(match, side, x, y) * (1 - 0.35 * pressure(match, side, x, y)) -
        (1 - chance) * danger(match, side, x, y) * fear +
        noise(match) * error +
        orders.passing * 0.0005 * (size - 18) +
        orders.side * 0.012 * (across(match, side, y) / width - 0.5) +
        (isWide && lofted && Math.abs(y - width / 2) < 14 ? 0.012 * trait(agent, "cross") : 0);
      if (!best || value > best.value) {
        best = { targetId: mate.playerId, x, y, lofted, chance, value };
      }
    }
  }
  return best;
}

/** How likely no opponent gets to the ball first. */
function passChance(
  match: Match,
  agent: Agent,
  mate: Agent,
  { x, y, size, lofted }: { x: number; y: number; size: number; lofted: boolean },
): number {
  const { ball, agents } = match.state;
  const time = passTime(size, lofted);
  const ux = (x - ball.x) / size;
  const uy = (y - ball.y) / size;
  let chance = lofted ? 0.7 : 0.97;
  const arrival = Math.max(0, distance(mate.x, mate.y, x, y) - 1) / mate.speed;
  if (arrival > time) chance *= clamp(1 - (arrival - time) * 0.8, 0.1, 1);
  for (const rival of agents) {
    if (rival.side === agent.side) continue;
    const along = clamp((rival.x - ball.x) * ux + (rival.y - ball.y) * uy, 0, size);
    // Nobody reaches a lofted ball before it comes down.
    const from = lofted ? size : along;
    if (from < 1.5) continue;
    const off = distance(rival.x, rival.y, ball.x + ux * from, ball.y + uy * from);
    const margin = off - 0.9 - Math.max(0, (time * from) / size - 0.3) * 5.5;
    if (margin < 2) chance = Math.min(chance, clamp(0.5 + margin * 0.2, lofted ? 0.3 : 0.06, 0.97));
  }
  return chance;
}

export function pass(
  match: Match,
  agent: Agent,
  plan: PassPlan,
  {
    free = false,
    restart = false,
    attribute,
  }: { free?: boolean; restart?: boolean; attribute?: "corners" | "freeKicks" | "heading" } = {},
) {
  const { side } = agent;
  const { ball } = match.state;
  const { width, length } = match.input.pitch;
  const wide = Math.abs(ball.y - width / 2) > 13 && forward(match, side, ball.x) > length - 32;
  const middle = Math.abs(plan.y - width / 2) < 14 && forward(match, side, plan.x) > length - 17;
  const cross = plan.lofted && wide && middle;
  const size = distance(ball.x, ball.y, plan.x, plan.y);
  const quality = skill(
    match,
    agent,
    attribute ??
      (isKeeper(agent)
        ? "distribution"
        : cross
          ? "crossing"
          : size > 28
            ? "longPassing"
            : "passing"),
  );
  const offside = free ? [] : offsidePlayers(match, agent);
  const style =
    attribute === "heading" ? "header" : cross ? "cross" : plan.lofted ? "lofted" : "ground";
  emit(match, { type: "pass", ...actor(agent), targetId: plan.targetId, style });
  kickPass(match, agent, plan, quality, { offside, restart });
}

export function clear(match: Match, agent: Agent, header = false) {
  const { side } = agent;
  const { width, length } = match.input.pitch;
  const ahead = header ? 16 : 38;
  const wing = across(match, side, agent.y) < width / 2 ? -1 : 1;
  // Close to the own goal, putting the ball behind is often the safest way out.
  const behind = forward(match, side, agent.x) < 20 && random(match) < 0.5;
  const x = behind
    ? goalX(match, other(side)) - direction(match, side) * 6
    : clamp(agent.x + direction(match, side) * (ahead + noise(match) * 6), 3, length - 3);
  const y = agent.y + direction(match, side) * wing * (14 + random(match) * 18);
  emit(match, { type: "clearance", ...actor(agent) });
  kickPass(
    match,
    agent,
    { targetId: agent.playerId, x, y: clamp(y, -4, width + 4), lofted: true },
    skill(match, agent, header ? "heading" : "technique"),
    { offside: offsidePlayers(match, agent), kind: "clearance" },
  );
}

export function shoot(
  match: Match,
  agent: Agent,
  style: "foot" | "header" | "freeKick" | "penalty",
  restart = false,
) {
  const { ball, agents } = match.state;
  const { side } = agent;
  const goal = goalX(match, side);
  const middle = match.input.pitch.width / 2;
  const keeper = agents.find((rival) => rival.side !== side && isKeeper(rival));
  const far = distance(ball.x, ball.y, goal, middle);
  const attribute = {
    foot: far > 18 ? "longShots" : "finishing",
    header: "heading",
    freeKick: "freeKicks",
    penalty: "penalties",
  } as const;
  const quality = skill(match, agent, attribute[style]);
  const calm = skill(match, agent, "composure");
  // Most shots go to the side the goalkeeper leaves open.
  const open = keeper && keeper.y > middle ? -1 : 1;
  const corner = random(match) < (style === "penalty" ? 0.5 : 0.55 + 0.35 * calm) ? open : -open;
  const strain = style === "penalty" ? 0 : pressure(match, side, agent.x, agent.y);
  const base = { foot: 0.265, header: 0.38, freeKick: 0.11, penalty: 0.055 }[style];
  const power = { foot: 20, header: 13, freeKick: 20, penalty: 21 }[style];
  const { passerId } = ball;
  emit(match, { type: "shot", ...actor(agent), style, xg: expectedGoals(match, side, style) });
  kickShot(
    match,
    agent,
    goal,
    {
      y: middle + corner * (goalWidth / 2) * (0.5 + 0.35 * random(match)),
      z: goalHeight * (style === "freeKick" ? 0.75 : 0.1 + 0.6 * random(match)),
      speed: power + 7 * random(match) * (0.5 + quality / 2),
      error: base * (1.4 - quality) * (1 + 0.5 * strain * (1.3 - calm)),
    },
    {
      restart,
      guess:
        style === "penalty" ? (random(match) < 0.12 ? 0 : random(match) < 0.5 ? -1 : 1) : undefined,
    },
  );
  // Kept for the assist.
  ball.passerId = passerId;
}

/** What the player with the ball does next. Runs four times per second. */
export function playBall(match: Match, agent: Agent) {
  const { ball } = match.state;
  const { side } = agent;
  const { length, width } = match.input.pitch;
  if (isKeeper(agent) && ball.held) {
    agent.intent = "shield";
    agent.effort = 0;
    if (agent.wait > 0) return;
    const { buildup } = ordersOf(match, side);
    const plan =
      (buildup !== 0 && bestPass(match, agent, { lofted: buildup < 0 })) || bestPass(match, agent);
    if (plan) pass(match, agent, plan);
    else clear(match, agent);
    return;
  }
  const strain = pressure(match, side, agent.x, agent.y);
  const here = threat(match, side, agent.x, agent.y);
  const lost = danger(match, side, agent.x, agent.y);
  const decisions = skill(match, agent, "decisions");
  const doubt = () => noise(match) * 0.014 * (1.25 - decisions);

  // Carrying: the direction that gains most with fewest opponents in the way.
  const control = skill(match, agent, "dribbling");
  let carry = -1;
  for (const [ahead, sideways] of carries) {
    const size = Math.sqrt(ahead * ahead + sideways * sideways);
    const x = agent.x + (direction(match, side) * ahead * 6) / size;
    const y = agent.y + (direction(match, side) * sideways * 6) / size;
    if (x < 1 || x > length - 1 || y < 1 || y > width - 1) continue;
    const crowd = pressure(match, side, (agent.x + x) / 2, (agent.y + y) / 2);
    const keep = clamp(0.985 - crowd * (0.62 - 0.4 * control) - strain * 0.12, 0.05, 1);
    const value = keep * threat(match, side, x, y) - (1 - keep) * lost + doubt();
    if (value > carry) {
      carry = value;
      agent.targetX = x;
      agent.targetY = y;
    }
  }
  agent.intent = carry > here * 0.9 ? "carry" : "shield";
  agent.effort = agent.intent === "carry" ? 0.35 + 0.5 * (1 - strain) : 0.3;
  if (agent.wait > 0) return;

  let shot: number | undefined;
  let plan: PassOption | undefined;
  const choose = (choice: Decision["choice"]) =>
    match.onDecision?.({
      period: match.state.period,
      time: match.state.clock * stepMs,
      side,
      playerId: agent.playerId,
      choice,
      pressure: strain,
      here,
      risk: lost,
      carry,
      ...(shot === undefined ? {} : { shot }),
      ...(plan && {
        pass: {
          targetId: plan.targetId,
          lofted: plan.lofted,
          chance: plan.chance,
          value: plan.value,
        },
      }),
    });
  const chance = shotChance(match, side, ball.x, ball.y);
  if (chance > 0.045 && !isKeeper(agent)) {
    let open = 1;
    for (let left = blockers(match, side, ball.x, ball.y); left > 0; left--) open *= 0.55;
    const finish = 0.7 + 0.6 * skill(match, agent, "finishing");
    shot = chance * open * finish * (1 - 0.3 * strain) + doubt() * 0.5;
    if (shot > Math.max(carry, here) * 0.7 * (1 - 0.3 * trait(agent, "shoot"))) {
      choose("shoot");
      shoot(match, agent, "foot");
      return;
    }
  }
  plan = bestPass(match, agent);
  // Keeping the ball for long is not worth more than moving it.
  const keen =
    0.006 * trait(agent, "dribble") -
    0.004 * ordersOf(match, side).tempo -
    0.002 * transition(match, side);
  if (plan && plan.value > carry + 0.004 - 0.008 * strain + keen) {
    choose("pass");
    pass(match, agent, plan);
    return;
  }
  if (strain > 0.55 && forward(match, side, agent.x) < 26) {
    choose("clear");
    clear(match, agent);
    return;
  }
  choose(agent.intent === "carry" ? "carry" : "shield");
}
const carries = [
  [1, 0],
  [1, 1],
  [1, -1],
  [0, 1],
  [0, -1],
  [-1, 0],
] as const;

/** A player gets to a ball in the air before the others. */
export function headBall(match: Match, agent: Agent) {
  const { ball } = match.state;
  const { side } = agent;
  const at = forward(match, side, ball.x);
  ball.passerId = ball.kick?.kind === "pass" && ball.kick.side === side ? ball.kick.playerId : null;
  if (shotChance(match, side, ball.x, ball.y) > 0.07) {
    shoot(match, agent, "header");
    return;
  }
  if (at < 30) {
    clear(match, agent, true);
    return;
  }
  const plan = bestPass(match, agent, { reach: 18, lofted: false });
  if (plan) pass(match, agent, plan, { attribute: "heading" });
  else clear(match, agent, true);
}
