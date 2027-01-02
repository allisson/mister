import {
  type Attribute,
  createRandomState,
  entityIdSchemas,
  nextFraction,
  type Player,
  type RandomState,
} from "@mister/core";
import { z } from "zod";
import { clamp, other, sides } from "./match";
import {
  type MatchInput,
  type PersonId,
  type Place,
  periodSchema,
  type Side,
  sideSchema,
} from "./model";
import { goalRate, lineupStrength, type TeamStrength } from "./strength";
import { suitability } from "./substitutions";

/**
 * Two cheaper engines, for the matches nobody watches. Both share the strength of the teams with
 * the full engine, and the match lab keeps their averages close to it.
 */

export type Score = Record<Side, number>;
export interface QuickScore {
  score: Score;
  /** Only when a drawn match went to kicks. */
  shootout?: Score;
}

const playerId = entityIdSchemas.person;
const base = {
  period: periodSchema,
  /** Minute of the period, from 1. Goes past its end in added time. */
  minute: z.int().positive(),
  side: sideSchema,
};
/** There is no ball and there are no places, so these events say less than a `MatchEvent`. */
export const quickEventSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...base,
    type: z.literal("shot"),
    playerId,
    outcome: z.enum(["goal", "saved", "missed"]),
    assistId: playerId.optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("card"),
    playerId,
    card: z.enum(["yellow", "secondYellow", "red"]),
  }),
  z.strictObject({
    ...base,
    type: z.literal("injury"),
    playerId,
    severity: z.enum(["minor", "serious"]),
  }),
  z.strictObject({ ...base, type: z.literal("substitution"), offId: playerId, onId: playerId }),
]);
export type QuickEvent = z.infer<typeof quickEventSchema>;
export interface ReducedMatch extends QuickScore {
  reason: "played" | "abandoned";
  events: QuickEvent[];
}

const level = (score: Score, { home, away }: Score = { home: 0, away: 0 }) =>
  score.home + home === score.away + away;

function playShootout(random: RandomState): Score {
  const goals = { home: 0, away: 0 };
  const first: Side = nextFraction(random) < 0.5 ? "home" : "away";
  for (let round = 1; ; round++) {
    for (const side of [first, other(first)]) {
      if (nextFraction(random) < 0.75) goals[side]++;
      const left = { home: Math.max(0, 5 - round), away: Math.max(0, 5 - round) };
      // The second team always gets to answer.
      if (side === first) left[other(first)]++;
      if (sides.some((winner) => goals[winner] - goals[other(winner)] > left[other(winner)])) {
        return goals;
      }
    }
  }
}

/** Only the score, for leagues the user does not follow. */
export function playStatistical({
  id,
  seed,
  rules,
  homeAdvantage,
  home,
  away,
}: Pick<MatchInput, "id" | "seed" | "rules" | "homeAdvantage"> & {
  home: TeamStrength;
  away: TeamStrength;
}): QuickScore {
  const random = createRandomState(seed, `match:${id}`);
  const score = { home: 0, away: 0 };
  const play = (minutes: number) => {
    const rates = {
      home: goalRate(home, away, homeAdvantage) / 90,
      away: goalRate(away, home, -homeAdvantage) / 90,
    };
    for (let minute = 0; minute < minutes; minute++) {
      for (const side of sides) if (nextFraction(random) < rates[side]) score[side]++;
    }
  };
  play(2 * rules.halfMinutes);
  if (level(score) && rules.extraTime) play(2 * rules.extraHalfMinutes);
  return level(score) && rules.shootout ? { score, shootout: playShootout(random) } : { score };
}

type Placed = Place & { playerId: PersonId };
interface QuickTeam {
  lineup: Placed[];
  bench: PersonId[];
  used: number;
  windows: number;
  booked: Set<PersonId>;
}

const keeperPlace: Place = { position: "goalkeeper", x: 0, y: 0.5 };
const isKeeper = ({ position }: Place) => position === "goalkeeper";

/**
 * Attack by attack, with who scored, was booked, got injured or came on. Nobody has a position.
 * The input is not checked again, because it is made of a valid career dozens of times a day.
 */
export function playReduced(input: MatchInput): ReducedMatch {
  const { rules, homeAdvantage } = input;
  const random = createRandomState(input.seed, `match:${input.id}`);
  const players = new Map(
    [...input.home.players, ...input.away.players].map((player) => [player.personId, player]),
  );
  const start = (side: Side): QuickTeam => ({
    lineup: [...input[side].lineup],
    bench: [...input[side].bench],
    used: 0,
    windows: 0,
    booked: new Set(),
  });
  const teams = { home: start("home"), away: start("away") };
  const score = { home: 0, away: 0 };
  const events: QuickEvent[] = [];

  const chance = (probability: number) => nextFraction(random) < probability;
  /** Draws a player, each as likely as his weight. */
  const pick = (
    team: QuickTeam,
    attribute: Attribute,
    weight: (place: Placed) => number,
    except?: PersonId,
  ): Placed | undefined => {
    const weights = team.lineup.map((place) => {
      const rating = players.get(place.playerId)?.attributes[attribute] ?? 0;
      return place.playerId === except ? 0 : weight(place) * rating;
    });
    let left = nextFraction(random) * weights.reduce((sum, value) => sum + value, 0);
    return team.lineup.find((_, index) => {
      left -= weights[index] ?? 0;
      return left < 0;
    });
  };
  const strengths = () => ({
    home: lineupStrength(teams.home.lineup, players, input.home.lineup),
    away: lineupStrength(teams.away.lineup, players, input.away.lineup),
  });
  let strength = strengths();

  /** Someone from the bench takes the place of a player, or only his place on the pitch. */
  const replace = (side: Side, off: Placed, when: When, place: Place = off): boolean => {
    const team = teams[side];
    const most = rules.substitutions + (when.extra ? rules.extraTimeSubstitutions : 0);
    const windows = rules.substitutionWindows + (when.extra ? 1 : 0);
    const options = team.bench
      .flatMap((id) => players.get(id) ?? [])
      .filter((player) => isKeeper(place) === Boolean(player.positions.goalkeeper));
    const [first] = options;
    if (!first || team.used >= most || (team.windows >= windows && !when.sameWindow)) return false;
    const on = options.reduce(
      (best, player) =>
        suitability(player, place.position) > suitability(best, place.position) ? player : best,
      first,
    );
    if (!when.sameWindow) team.windows++;
    team.used++;
    team.bench.splice(team.bench.indexOf(on.personId), 1);
    const { position, x, y } = place;
    team.lineup[team.lineup.indexOf(off)] = { position, x, y, playerId: on.personId };
    events.push({
      type: "substitution",
      period: when.period,
      minute: when.minute,
      side,
      offId: off.playerId,
      onId: on.personId,
    });
    return true;
  };

  const leave = (side: Side, off: Placed, when: When) => {
    const { lineup } = teams[side];
    lineup.splice(lineup.indexOf(off), 1);
    if (!isKeeper(off) || lineup.length === 0) return;
    // Somebody has to go in goal: from the bench, for the most advanced player, or on the pitch.
    const spare = lineup.reduce((best, place) => (place.x > best.x ? place : best));
    if (input[side].automaticSubstitutions && replace(side, spare, when, keeperPlace)) return;
    const fit = ({ playerId }: Placed) =>
      suitability(players.get(playerId) as Player, "goalkeeper");
    const best = lineup.reduce((a, b) => (fit(b) > fit(a) ? b : a));
    lineup[lineup.indexOf(best)] = { ...keeperPlace, playerId: best.playerId };
  };

  /** Plays a period. Returns false if a team no longer has enough players. */
  const playPeriod = (period: When["period"], regular: number): boolean => {
    const extra = period === "extraFirstHalf" || period === "extraSecondHalf";
    const added = period === "firstHalf" ? 2 : period === "secondHalf" ? 5 : 1;
    for (let minute = 1; minute <= regular + added; minute++) {
      const when: When = { period, minute, extra };
      for (const side of sides) {
        const team = teams[side];
        const rivals = teams[other(side)];
        const ratio = strength[side].attack / Math.max(1, strength[other(side)].defense);
        const home = side === "home" ? homeAdvantage : -homeAdvantage;
        const shots = clamp(0.131 * ratio * ratio * (1 + 0.12 * home), 0.02, 0.6);
        if (chance(shots)) {
          // The goals of 90 minutes, spread over the ones really played.
          const rate = goalRate(strength[side], strength[other(side)], home) / 93;
          const shooter = pick(team, "finishing", (place) =>
            isKeeper(place) ? 0 : place.x * place.x + 0.05,
          );
          const draw = nextFraction(random);
          const goal = draw < rate / shots;
          if (goal) score[side]++;
          const assist =
            goal && chance(0.72)
              ? pick(team, "passing", ({ x }) => x, shooter?.playerId)
              : undefined;
          if (shooter) {
            events.push({
              type: "shot",
              period,
              minute,
              side,
              playerId: shooter.playerId,
              outcome: goal ? "goal" : draw < rate / shots + 0.24 ? "saved" : "missed",
              ...(assist ? { assistId: assist.playerId } : {}),
            });
          }
        }
        if (chance(0.0245)) {
          const found = pick(team, "aggression", (place) => (isKeeper(place) ? 0.05 : 1));
          const again = found && team.booked.has(found.playerId);
          // Who already has a yellow card takes more care.
          if (found && (!again || chance(0.35))) {
            const card = chance(0.02) ? "red" : again ? "secondYellow" : "yellow";
            events.push({ type: "card", period, minute, side, playerId: found.playerId, card });
            team.booked.add(found.playerId);
            if (card !== "yellow") leave(side, found, when);
          }
        }
        if (chance(0.0046)) {
          const found = pick(team, "stamina", (place) => (isKeeper(place) ? 0.1 : 1));
          if (found) {
            const severity = chance(0.3) ? "serious" : "minor";
            events.push({
              type: "injury",
              period,
              minute,
              side,
              playerId: found.playerId,
              severity,
            });
            if (!input[side].automaticSubstitutions || !replace(side, found, when)) {
              leave(side, found, when);
            }
          }
        }
        const late = period === "secondHalf" ? minute - (rules.halfMinutes - 32) : -1;
        const due = extra ? minute === 1 : late >= 0 && late % 10 === 0;
        if (due && input[side].automaticSubstitutions && chance(0.62)) {
          // The ones with the worst legs leave first, two at a time.
          const legs = ({ playerId }: Placed) => players.get(playerId)?.attributes.stamina ?? 0;
          const fresh = new Set(
            events.flatMap((event) => (event.type === "substitution" ? [event.onId] : [])),
          );
          const tired = team.lineup
            .filter((place) => !isKeeper(place) && !fresh.has(place.playerId))
            .sort((a, b) => legs(a) - legs(b))
            .slice(0, 2);
          const [first, second] = tired;
          if (first && replace(side, first, when) && second) {
            replace(side, second, { ...when, sameWindow: true });
          }
        }
        if (Math.min(team.lineup.length, rivals.lineup.length) < rules.minimumPlayers) return false;
      }
      // Who is on the pitch changes only in minutes with an event.
      const last = events.at(-1);
      if (last?.period === period && last.minute === minute) strength = strengths();
    }
    return true;
  };

  const played =
    playPeriod("firstHalf", rules.halfMinutes) &&
    playPeriod("secondHalf", rules.halfMinutes) &&
    (!rules.extraTime ||
      !level(score, input.carried) ||
      (playPeriod("extraFirstHalf", rules.extraHalfMinutes) &&
        playPeriod("extraSecondHalf", rules.extraHalfMinutes)));
  if (!played) return { score, reason: "abandoned", events };
  return {
    score,
    ...(level(score, input.carried) && rules.shootout ? { shootout: playShootout(random) } : {}),
    reason: "played",
    events,
  };
}

interface When {
  period: QuickEvent["period"];
  minute: number;
  extra: boolean;
  /** Together with one that was just made. */
  sameWindow?: boolean;
}
