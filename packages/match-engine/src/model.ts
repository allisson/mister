import {
  attackingSpotSchema,
  defendingSpotSchema,
  type EntityId,
  entityIdSchemas,
  type Period,
  periodSchema,
  playerSchema,
  positionSchema,
  randomStateSchema,
  roleSchema,
  type Side,
  sideSchema,
  takersSchema,
  teamInstructionsSchema,
  traitsSchema,
} from "@mister/core";
import { z } from "zod";

/** The engine observes the pitch once every step of simulated time. */
export const stepMs = 50;
export const stepsPerSecond = 1000 / stepMs;

const playerId = entityIdSchemas.person;
export type PersonId = EntityId<"person">;
const count = z.int().nonnegative();
const share = z.number().min(0).max(1);

export { type Period, periodSchema, type Side, sideSchema };

/**
 * A place in the formation, from the point of view of the team: `x` goes from its own goal (0) to
 * the other (1), and `y` from its left (0) to its right (1).
 */
export const placeSchema = z.strictObject({
  position: positionSchema,
  x: share,
  y: share,
  role: roleSchema.optional(),
  /** What the role and the manager ask for, already together. */
  traits: traitsSchema.optional(),
  /** Where the player goes in corners and free kicks near a goal. */
  attacking: attackingSpotSchema.optional(),
  defending: defendingSpotSchema.optional(),
  /** Which one of the tactic it is, for whoever made the lineup from one. */
  slot: z.int().min(0).max(10).optional(),
});
export type Place = z.infer<typeof placeSchema>;

export const matchTeamSchema = z
  .strictObject({
    players: z.array(playerSchema),
    lineup: z.array(placeSchema.extend({ playerId })).max(11),
    bench: z.array(playerId),
    /** Without it, only the substitutions that the manager asks for happen. */
    automaticSubstitutions: z.boolean(),
    /** Without them, the team plays in a neutral way. */
    instructions: teamInstructionsSchema.optional(),
    captainId: playerId.optional(),
    /** Without one of them on the pitch, the best at it takes the set piece. */
    takers: takersSchema.optional(),
  })
  .refine(({ lineup }) => lineup.filter((place) => place.position === "goalkeeper").length === 1, {
    path: ["lineup"],
    error: "Needs one goalkeeper",
  })
  .refine(
    ({ players, lineup, bench }) => {
      const used = [...lineup.map((place) => place.playerId), ...bench];
      const known = new Set(players.map((player) => player.personId));
      return new Set(used).size === used.length && used.every((id) => known.has(id));
    },
    { error: "Unknown or repeated player" },
  );
export type MatchTeam = z.infer<typeof matchTeamSchema>;

export const matchRulesSchema = z.strictObject({
  halfMinutes: z.int().positive(),
  substitutions: count,
  /** Stoppages of normal time a team can use to substitute. Intervals do not count. */
  substitutionWindows: count,
  /** What a drawn match is followed by. Without either, it ends drawn. */
  extraTime: z.boolean(),
  shootout: z.boolean(),
  extraHalfMinutes: z.int().positive(),
  extraTimeSubstitutions: count,
  /** With fewer players in a team, the match is abandoned. */
  minimumPlayers: z.int().min(1).max(11),
});
export type MatchRules = z.infer<typeof matchRulesSchema>;

/** Laws of the Game 2026/27, as most leagues apply them. */
export const standardRules: MatchRules = {
  halfMinutes: 45,
  substitutions: 5,
  substitutionWindows: 3,
  extraTime: false,
  shootout: false,
  extraHalfMinutes: 15,
  extraTimeSubstitutions: 1,
  minimumPlayers: 7,
};

/** Meters. */
export const standardPitch = { length: 105, width: 68 };

export const matchInputSchema = z
  .strictObject({
    /** Names the random stream of the match. */
    id: z.string().min(1),
    seed: z.string(),
    pitch: z.strictObject({
      length: z.number().min(90).max(120),
      width: z.number().min(45).max(90),
    }),
    /** From 0, on neutral ground, to 1. */
    homeAdvantage: share,
    /** Goals of the first leg of a tie. They only count to know whether it is level. */
    carried: z.strictObject({ home: count, away: count }).optional(),
    rules: matchRulesSchema,
    home: matchTeamSchema,
    away: matchTeamSchema,
  })
  .refine(
    ({ rules, home, away }) =>
      Math.min(home.lineup.length, away.lineup.length) >= rules.minimumPlayers,
    "Not enough players",
  );
export type MatchInput = z.infer<typeof matchInputSchema>;

export const restartKindSchema = z.enum([
  "kickOff",
  "throwIn",
  "goalKick",
  "corner",
  "freeKick",
  "penalty",
  "dropBall",
]);
export type RestartKind = z.infer<typeof restartKindSchema>;

const base = {
  sequence: z.int().positive(),
  period: periodSchema,
  /** Milliseconds since the start of the period. */
  time: count,
};
const at = { x: z.number(), y: z.number() };
const by = { side: sideSchema, playerId, ...at };

export const matchEventSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...base, type: z.literal("periodStarted") }),
  z.strictObject({ ...base, type: z.literal("addedTime"), minutes: count }),
  z.strictObject({ ...base, type: z.literal("periodEnded") }),
  z.strictObject({
    ...base,
    type: z.literal("finished"),
    /** Abandoned when a team no longer has enough players. */
    reason: z.enum(["played", "abandoned"]),
  }),
  z.strictObject({ ...base, type: z.literal("restart"), kind: restartKindSchema, ...by }),
  z.strictObject({
    ...base,
    type: z.literal("pass"),
    ...by,
    targetId: playerId,
    style: z.enum(["ground", "lofted", "cross", "header"]),
  }),
  z.strictObject({ ...base, type: z.literal("clearance"), ...by }),
  /** A player takes control of the ball: from a team-mate, from an opponent or from nobody. */
  z.strictObject({
    ...base,
    type: z.literal("control"),
    ...by,
    from: z.enum(["pass", "interception", "loose"]),
  }),
  z.strictObject({
    ...base,
    type: z.literal("tackle"),
    ...by,
    opponentId: playerId,
    won: z.boolean(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("shot"),
    ...by,
    style: z.enum(["foot", "header", "freeKick", "penalty"]),
    /** Expected goals: how often a chance like this goes in, whoever shoots. */
    xg: share,
  }),
  z.strictObject({ ...base, type: z.literal("block"), ...by }),
  z.strictObject({ ...base, type: z.literal("save"), ...by, held: z.boolean() }),
  z.strictObject({ ...base, type: z.literal("woodwork"), ...at }),
  z.strictObject({
    ...base,
    type: z.literal("goal"),
    ...by,
    /** The side is always the one that gets the goal. */
    ownGoal: z.boolean(),
    assistId: playerId.optional(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("foul"),
    ...by,
    opponentId: playerId,
    advantage: z.boolean(),
  }),
  z.strictObject({
    ...base,
    type: z.literal("card"),
    ...by,
    card: z.enum(["yellow", "secondYellow", "red"]),
  }),
  z.strictObject({ ...base, type: z.literal("offside"), ...by }),
  z.strictObject({
    ...base,
    type: z.literal("injury"),
    ...by,
    severity: z.enum(["minor", "serious"]),
  }),
  z.strictObject({
    ...base,
    type: z.literal("substitution"),
    side: sideSchema,
    offId: playerId,
    onId: playerId,
  }),
  z.strictObject({
    ...base,
    type: z.literal("shootoutKick"),
    side: sideSchema,
    playerId,
    scored: z.boolean(),
  }),
]);
export type MatchEvent = z.infer<typeof matchEventSchema>;

export const agentSchema = z.strictObject({
  playerId,
  side: sideSchema,
  place: placeSchema,
  /** Position, velocity and the direction the player faces. */
  x: z.number(),
  y: z.number(),
  vx: z.number(),
  vy: z.number(),
  faceX: z.number(),
  faceY: z.number(),
  /** What the player is doing, where to, and with how much of the top speed. */
  intent: z.enum(["shape", "mark", "press", "cover", "chase", "run", "carry", "shield", "restart"]),
  targetX: z.number(),
  targetY: z.number(),
  effort: share,
  energy: share,
  /** Meters per second, and per second squared, and energy per second. Set at every look. */
  speed: z.number().nonnegative(),
  burst: z.number().nonnegative(),
  drain: z.number().nonnegative(),
  /** How good the day is. Multiplies every attribute. */
  form: z.number().positive(),
  /** Steps before the player can play the ball again. */
  wait: count,
  /** Steps left in a run behind the defense. */
  run: count,
  booked: z.boolean(),
  /** Has to leave at the next stoppage. */
  injured: z.boolean(),
});
export type Agent = z.infer<typeof agentSchema>;

/** What a player with the ball weighed before acting. Only for diagnosis, and never stored. */
export interface Decision {
  period: Period;
  /** Milliseconds since the start of the period. */
  time: number;
  side: Side;
  playerId: PersonId;
  choice: "shoot" | "pass" | "clear" | "carry" | "shield";
  /** How closely opponents surround the player, from 0 to 1. */
  pressure: number;
  /** Values of keeping the ball here and of what losing it here costs. */
  here: number;
  risk: number;
  /** Values of each option the player had. */
  carry: number;
  shot?: number;
  pass?: { targetId: PersonId; lofted: boolean; chance: number; value: number };
}

const kickSchema = z.strictObject({
  kind: z.enum(["pass", "shot", "clearance"]),
  playerId,
  side: sideSchema,
  targetId: playerId.nullable(),
  /** Steps since it was kicked. */
  age: count,
  /** Team-mates who were offside at that moment. */
  offside: z.array(playerId),
  /** Players who already failed to play it. */
  tried: z.array(playerId),
  /** The player cannot touch the ball again before someone else. */
  restart: z.boolean(),
  /** In a penalty, the side the goalkeeper dives to. */
  guess: z.int().min(-1).max(1).nullable(),
});
export type Kick = z.infer<typeof kickSchema>;

const substitutionSchema = z.strictObject({ side: sideSchema, offId: playerId, onId: playerId });
export type Substitution = z.infer<typeof substitutionSchema>;

const perSide = <T extends z.ZodType>(schema: T) => z.strictObject({ home: schema, away: schema });

/** Everything that changes during a match. With its input, it is enough to go on from any step. */
export const matchStateSchema = z.strictObject({
  random: randomStateSchema,
  /** `interval` also comes before the first half. */
  phase: z.enum(["interval", "stopped", "live", "finished"]),
  /** The one being played or, in an interval, the next. */
  period: periodSchema,
  /** Steps since the start of the period. */
  clock: count,
  sequence: count,
  score: perSide(count),
  /** The side that kicks off the first half, and the way the home team attacks. */
  firstKickOff: sideSchema,
  homeDirection: z.union([z.literal(1), z.literal(-1)]),
  /** Seconds lost in the period, and the minutes added once they are announced. */
  lostSeconds: z.number().nonnegative(),
  addedMinutes: count.nullable(),
  /** The players on the pitch, in a stable order. */
  agents: z.array(agentSchema),
  bench: perSide(z.array(playerId)),
  /** How each team plays now, and whether it substitutes without orders. */
  orders: perSide(teamInstructionsSchema),
  automatic: perSide(z.boolean()),
  /** Who won the ball in open play, and until when the other team is out of place. */
  won: z.strictObject({ side: sideSchema, until: count }).nullable(),
  substitutions: z.strictObject({
    used: perSide(count),
    windows: perSide(count),
    /** Whether the current stoppage already counts as a window. */
    opened: perSide(z.boolean()),
    asked: z.array(substitutionSchema),
  }),
  ball: z.strictObject({
    x: z.number(),
    y: z.number(),
    z: z.number(),
    vx: z.number(),
    vy: z.number(),
    vz: z.number(),
    ownerId: playerId.nullable(),
    /** In the hands of the goalkeeper. */
    held: z.boolean(),
    lastId: playerId.nullable(),
    lastSide: sideSchema,
    /** Who gave the ball to its owner. */
    passerId: playerId.nullable(),
    /** Who shot, until somebody else plays the ball and not only touches it. */
    shooterId: playerId.nullable(),
    kick: kickSchema.nullable(),
  }),
  restart: z
    .strictObject({
      kind: restartKindSchema,
      side: sideSchema,
      ...at,
      takerId: playerId,
      /** Step of the period from which it can be taken. */
      ready: count,
    })
    .nullable(),
  /** A foul that waits to see if the team that suffered it keeps the ball. */
  advantage: z.strictObject({ side: sideSchema, ...at, until: count }).nullable(),
  /** Cards to show at the next stoppage. */
  cards: z.array(z.strictObject({ playerId, red: z.boolean() })),
  shootout: z
    .strictObject({
      first: sideSchema,
      order: perSide(z.array(playerId)),
      kicks: perSide(count),
      goals: perSide(count),
    })
    .nullable(),
});
export type MatchState = z.infer<typeof matchStateSchema>;
