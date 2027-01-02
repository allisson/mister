import {
  type EditionMatch,
  type EntityId,
  type Incident,
  incidentSchema,
  type MatchStats,
  type Player,
  periodSchema,
  type SeasonPlayer,
  type Side,
} from "@mister/core";
import {
  type MatchEvent,
  type MatchInput,
  type ReducedMatch,
  standardRules,
} from "@mister/match-engine";
import { effortOf, injuredFitness } from "./condition";
import type { WholeMatch } from "./live-match";

type PersonId = EntityId<"person">;
type Score = NonNullable<EditionMatch["score"]>;

const sides = ["home", "away"] as const;
const otherSide = (side: Side): Side => (side === "home" ? "away" : "home");

/** A match that ended, before it goes to the edition. */
export interface PlayedMatch {
  record: Required<Pick<EditionMatch, "score" | "incidents">> &
    Pick<EditionMatch, "forfeit" | "report" | "shootout">;
  /** Everyone who was on the pitch. */
  played: Record<Side, PersonId[]>;
  fitness: Map<PersonId, number>;
}

/** With the keys in the order of a career that was read, so that both give the same text. */
const stored = (incidents: Incident[]) => incidents.map((found) => incidentSchema.parse(found));

const minuteOf = (time: number) => Math.floor(time / 60_000) + 1;

function incidentOf(event: MatchEvent): Incident | undefined {
  const when = { period: event.period, minute: minuteOf(event.time) };
  switch (event.type) {
    case "goal": {
      const { side, playerId, assistId, ownGoal } = event;
      return {
        ...when,
        type: "goal",
        side,
        playerId,
        ...(assistId && { assistId }),
        ...(ownGoal && { ownGoal }),
      };
    }
    case "card":
      return {
        ...when,
        type: "card",
        side: event.side,
        playerId: event.playerId,
        card: event.card,
      };
    case "injury": {
      const { side, playerId, severity } = event;
      return { ...when, type: "injury", side, playerId, severity };
    }
    case "substitution":
      return {
        ...when,
        type: "substitution",
        side: event.side,
        offId: event.offId,
        onId: event.onId,
      };
    default:
      return undefined;
  }
}

/** The numbers of a match until now. */
export function matchStats(
  events: readonly MatchEvent[],
  possession: Record<Side, number>,
): MatchStats {
  const count = (test: (event: MatchEvent) => number | boolean) => {
    const total = { home: 0, away: 0 };
    for (const event of events) {
      // The kicks of a shootout are not part of the match.
      if ("side" in event && event.period !== "shootout") total[event.side] += Number(test(event));
    }
    return total;
  };
  const goals = count((event) => event.type === "goal" && !event.ownGoal);
  const saves = count(({ type }) => type === "save");
  return {
    possession,
    shots: count(({ type }) => type === "shot"),
    // The goalkeeper who saved is on the other side.
    onTarget: { home: goals.home + saves.away, away: goals.away + saves.home },
    expectedGoals: count((event) => (event.type === "shot" ? Math.round(100 * event.xg) : 0)),
    corners: count((event) => event.type === "restart" && event.kind === "corner"),
    passes: count(({ type }) => type === "pass"),
    offsides: count(({ type }) => type === "offside"),
    fouls: count(({ type }) => type === "foul"),
    yellowCards: count((event) => event.type === "card" && event.card !== "red"),
  };
}

/** The winner of a match that stopped keeps a larger lead. */
function forfeitScore(score: Score, loser: Side, goals: number): Score {
  const winner = otherSide(loser);
  if (score[winner] - score[loser] >= goals) return score;
  return loser === "home" ? { home: 0, away: goals } : { home: goals, away: 0 };
}

/** A match that one side, or both, cannot even start. */
export function unplayed(loser: Side | "both", goals: number): PlayedMatch {
  const score = { home: 0, away: 0 };
  return {
    record: {
      score: loser === "both" ? score : forfeitScore(score, loser, goals),
      incidents: [],
      forfeit: loser,
    },
    played: { home: [], away: [] },
    fitness: new Map(),
  };
}

/** How many players each side had left, from who started and who had to leave. */
function shortSide(input: MatchInput, incidents: readonly Incident[]): Side {
  const left = (side: Side) => {
    const own = incidents.filter((incident) => incident.side === side);
    const replaced = new Set(own.flatMap((i) => (i.type === "substitution" ? [i.offId] : [])));
    const gone = own.filter(
      (i) =>
        (i.type === "card" && i.card !== "yellow") ||
        (i.type === "injury" && !replaced.has(i.playerId)),
    );
    return input[side].lineup.length - gone.length;
  };
  return left("home") < left("away") ? "home" : "away";
}

const playedIn = (input: MatchInput, incidents: readonly Incident[], side: Side) => [
  ...input[side].lineup.map(({ playerId }) => playerId),
  ...incidents.flatMap((i) => (i.type === "substitution" && i.side === side ? [i.onId] : [])),
];

function limitInjured(fitness: Map<PersonId, number>, incidents: readonly Incident[]) {
  for (const incident of incidents) {
    if (incident.type !== "injury") continue;
    const most = injuredFitness[incident.severity];
    fitness.set(incident.playerId, Math.min(most, fitness.get(incident.playerId) ?? most));
  }
}

/** The record of a match of the manager. `fitness` and `suspended` of the report come later. */
export function recordWhole(
  { match, events, possession, energy }: WholeMatch,
  forfeitGoals: number,
): PlayedMatch {
  const { input, state } = match;
  const incidents = events.flatMap((event) => incidentOf(event) ?? []);
  const fitness = new Map([...energy].map(([id, value]) => [id, Math.round(value * 10_000)]));
  limitInjured(fitness, incidents);
  const end = events.find((event) => event.type === "finished");
  const sheet = (side: Side) => ({
    lineup: input[side].lineup.map(({ playerId }) => playerId),
    bench: input[side].bench,
  });
  const count = (side: Side) => state.agents.filter((agent) => agent.side === side).length;
  const loser: Side = count("home") < count("away") ? "home" : "away";
  const isAbandoned = end?.reason === "abandoned";
  const kicks = events.flatMap((event) =>
    event.type === "shootoutKick"
      ? [{ side: event.side, playerId: event.playerId, scored: event.scored }]
      : [],
  );
  return {
    record: {
      score: isAbandoned ? forfeitScore(state.score, loser, forfeitGoals) : { ...state.score },
      ...(state.shootout && { shootout: { ...state.shootout.goals } }),
      incidents: stored(incidents),
      ...(isAbandoned && { forfeit: loser }),
      report: {
        home: sheet("home"),
        away: sheet("away"),
        stats: matchStats(events, possession),
        fitness: [],
        suspended: [],
        ...(kicks.length > 0 && { kicks }),
      },
    },
    played: {
      home: playedIn(input, incidents, "home"),
      away: playedIn(input, incidents, "away"),
    },
    fitness,
  };
}

/** The record of a match between other clubs. Only goals and cards stay in it. */
export function recordReduced(
  input: MatchInput,
  { score, shootout, reason, events }: ReducedMatch,
  forfeitGoals: number,
): PlayedMatch {
  const incidents = events.flatMap((event): Incident[] => {
    if (event.type !== "shot") return [event];
    const { outcome, type: _, ...shot } = event;
    return outcome === "goal" ? [{ ...shot, type: "goal" }] : [];
  });
  const players = new Map(
    [...input.home.players, ...input.away.players].map((player) => [player.personId, player]),
  );
  const played = {
    home: playedIn(input, incidents, "home"),
    away: playedIn(input, incidents, "away"),
  };
  const fitness = new Map<PersonId, number>();
  for (const id of [...played.home, ...played.away]) {
    const player = players.get(id) as Player;
    fitness.set(id, player.fitness - effortOf(player, minutesOf(incidents, id)));
  }
  limitInjured(fitness, incidents);
  const isAbandoned = reason === "abandoned";
  const loser = shortSide(input, incidents);
  return {
    record: {
      score: isAbandoned ? forfeitScore(score, loser, forfeitGoals) : score,
      ...(shootout && { shootout }),
      incidents: stored(incidents.filter(({ type }) => type === "goal" || type === "card")),
      ...(isAbandoned && { forfeit: loser }),
    },
    played,
    fitness,
  };
}

/** Time on the pitch of someone who played. */
function minutesOf(incidents: readonly Incident[], id: PersonId): number {
  const half = standardRules.halfMinutes;
  const start = (i: Incident) => half * periodSchema.options.indexOf(i.period);
  let [from, to] = [0, 2 * half];
  for (const incident of incidents) {
    const minute = start(incident) + Math.min(half, incident.minute);
    if (incident.type === "substitution" && incident.onId === id) from = minute;
    const isLeaving =
      incident.type === "substitution"
        ? incident.offId === id
        : (incident.type === "injury" && incident.playerId === id) ||
          (incident.type === "card" && incident.card !== "yellow" && incident.playerId === id);
    if (isLeaving) to = Math.min(to, minute);
  }
  return Math.max(0, to - from);
}

/**
 * Counts a match for the players of an edition: who was suspended missed it, and the cards count.
 * Changes `players`, which can have thousands, but never one of them. Returns who is suspended from
 * now on.
 */
export function countMatch(
  players: Record<string, SeasonPlayer>,
  match: Pick<EditionMatch, "homeId" | "awayId">,
  { record, played }: PlayedMatch,
  cautionLimit: number,
): Set<PersonId> {
  const clubIds = { home: match.homeId, away: match.awayId };
  for (const id in players) {
    const player = players[id] as SeasonPlayer;
    const isIn = player.clubId === match.homeId || player.clubId === match.awayId;
    if (player.ban > 0 && isIn) players[id] = { ...player, ban: player.ban - 1 };
  }
  const change = (id: PersonId, side: Side, edit: (player: SeasonPlayer) => void) => {
    const player = {
      clubId: clubIds[side],
      ...(players[id] ?? {
        played: 0,
        goals: 0,
        assists: 0,
        yellows: 0,
        reds: 0,
        cautions: 0,
        ban: 0,
      }),
    };
    player.clubId = clubIds[side];
    edit(player);
    players[id] = player;
  };
  const suspended = new Set<PersonId>();
  for (const side of sides) {
    for (const id of played[side]) {
      change(id, side, (player) => {
        player.played++;
      });
    }
  }
  const expelled = new Map(
    record.incidents.flatMap((i) =>
      i.type === "card" && i.card !== "yellow" ? [[i.playerId, i.card] as const] : [],
    ),
  );
  for (const incident of record.incidents) {
    const { side } = incident;
    if (incident.type === "goal") {
      if (!incident.ownGoal) {
        change(incident.playerId, side, (player) => {
          player.goals++;
        });
      }
      if (incident.assistId) {
        change(incident.assistId, side, (player) => {
          player.assists++;
        });
      }
    }
    if (incident.type !== "card") continue;
    const { playerId, card } = incident;
    // Two yellow cards in a match are one expulsion, and the first no longer counts.
    if (card === "yellow" && expelled.get(playerId) === "secondYellow") continue;
    change(playerId, side, (player) => {
      if (card === "yellow") {
        player.yellows++;
        player.cautions++;
        if (player.cautions < cautionLimit) return;
        player.cautions = 0;
      } else player.reds++;
      // A third yellow card before a direct red one costs two matches.
      player.ban++;
      suspended.add(playerId);
    });
  }
  return suspended;
}
