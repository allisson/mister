import { z } from "zod";
import type { Attribute } from "./ability";
import type { Position } from "./entities";
import { entityIdSchemas } from "./ids";

const share = z.number().min(0).max(1);

/**
 * The places of each formation without the goalkeeper, from the point of view of the team: `x` goes
 * from its own goal (0) to the other (1), and `y` from its left (0) to its right (1).
 */
const outfield = {
  "4-4-2": [
    [0.24, 0.1],
    [0.2, 0.36],
    [0.2, 0.64],
    [0.24, 0.9],
    [0.54, 0.1],
    [0.46, 0.37],
    [0.46, 0.63],
    [0.54, 0.9],
    [0.8, 0.38],
    [0.8, 0.62],
  ],
  "4-3-3": [
    [0.24, 0.1],
    [0.2, 0.36],
    [0.2, 0.64],
    [0.24, 0.9],
    [0.38, 0.5],
    [0.5, 0.3],
    [0.5, 0.7],
    [0.74, 0.12],
    [0.82, 0.5],
    [0.74, 0.88],
  ],
  "4-2-3-1": [
    [0.24, 0.1],
    [0.2, 0.36],
    [0.2, 0.64],
    [0.24, 0.9],
    [0.4, 0.36],
    [0.4, 0.64],
    [0.68, 0.12],
    [0.64, 0.5],
    [0.68, 0.88],
    [0.84, 0.5],
  ],
  "3-5-2": [
    [0.2, 0.24],
    [0.18, 0.5],
    [0.2, 0.76],
    [0.52, 0.08],
    [0.5, 0.31],
    [0.38, 0.5],
    [0.5, 0.69],
    [0.52, 0.92],
    [0.8, 0.38],
    [0.8, 0.62],
  ],
  "3-4-3": [
    [0.2, 0.24],
    [0.18, 0.5],
    [0.2, 0.76],
    [0.52, 0.09],
    [0.46, 0.36],
    [0.46, 0.64],
    [0.52, 0.91],
    [0.74, 0.14],
    [0.82, 0.5],
    [0.74, 0.86],
  ],
  "4-1-4-1": [
    [0.24, 0.1],
    [0.2, 0.36],
    [0.2, 0.64],
    [0.24, 0.9],
    [0.37, 0.5],
    [0.58, 0.1],
    [0.54, 0.36],
    [0.54, 0.64],
    [0.58, 0.9],
    [0.82, 0.5],
  ],
  "5-3-2": [
    [0.4, 0.08],
    [0.2, 0.28],
    [0.18, 0.5],
    [0.2, 0.72],
    [0.4, 0.92],
    [0.54, 0.28],
    [0.44, 0.5],
    [0.54, 0.72],
    [0.8, 0.38],
    [0.8, 0.62],
  ],
} satisfies Record<string, [number, number][]>;

export type FormationName = keyof typeof outfield;
export const formationNames = Object.keys(outfield) as FormationName[];

/** The position that a place on the pitch asks for. Only the goalkeeper is not decided by it. */
export function positionAt(x: number, y: number): Position {
  const isLeft = y < 0.5;
  if (Math.abs(y - 0.5) > 0.29) {
    if (x < 0.46) return isLeft ? "leftBack" : "rightBack";
    if (x < 0.64) return isLeft ? "leftMidfield" : "rightMidfield";
    return isLeft ? "leftWing" : "rightWing";
  }
  if (x < 0.31) return "centerBack";
  if (x < 0.43) return "defensiveMidfield";
  if (x < 0.6) return "centralMidfield";
  return x < 0.74 ? "attackingMidfield" : "striker";
}

/** Less, normal or more. Zero never changes how the engine plays. */
const levelSchema = z.union([z.literal(-1), z.literal(0), z.literal(1)]);
export type Level = z.infer<typeof levelSchema>;

export const playerInstructions = ["runs", "cover", "dribble", "risk", "shoot", "cross"] as const;
export type PlayerInstruction = (typeof playerInstructions)[number];
export const traitsSchema = z.partialRecord(z.enum(playerInstructions), levelSchema);
export type Traits = z.infer<typeof traitsSchema>;

interface RoleDefinition {
  /** Without them, every position can have it. */
  positions?: readonly Position[];
  /** What a player needs to do it well. */
  attributes: readonly Attribute[];
  traits: Traits;
}
export const roleSchema = z.enum([
  "standard",
  "sweeperKeeper",
  "ballPlayingDefender",
  "attackingFullBack",
  "holdingMidfielder",
  "deepPlaymaker",
  "attackingPlaymaker",
  "boxToBox",
  "winger",
  "insideForward",
  "targetForward",
  "falseNine",
]);
export type Role = z.infer<typeof roleSchema>;
export const roles: Readonly<Record<Role, RoleDefinition>> = {
  standard: { attributes: [], traits: {} },
  sweeperKeeper: {
    positions: ["goalkeeper"],
    attributes: ["rushingOut", "distribution", "decisions", "goalkeeperPositioning"],
    traits: { risk: 1 },
  },
  ballPlayingDefender: {
    positions: ["centerBack"],
    attributes: ["passing", "longPassing", "composure", "technique"],
    traits: { risk: 1 },
  },
  attackingFullBack: {
    positions: ["leftBack", "rightBack"],
    attributes: ["crossing", "pace", "stamina", "dribbling"],
    traits: { runs: 1, cover: -1, cross: 1 },
  },
  holdingMidfielder: {
    positions: ["defensiveMidfield", "centralMidfield"],
    attributes: ["tackling", "positioning", "marking", "anticipation"],
    traits: { runs: -1, cover: 1 },
  },
  deepPlaymaker: {
    positions: ["defensiveMidfield", "centralMidfield"],
    attributes: ["passing", "vision", "longPassing", "decisions"],
    traits: { runs: -1, risk: 1 },
  },
  attackingPlaymaker: {
    positions: ["centralMidfield", "attackingMidfield"],
    attributes: ["passing", "vision", "creativity", "technique"],
    traits: { dribble: 1, risk: 1 },
  },
  boxToBox: {
    positions: ["centralMidfield"],
    attributes: ["stamina", "teamwork", "tackling", "offTheBall"],
    traits: { runs: 1, cover: 1 },
  },
  winger: {
    positions: ["leftMidfield", "rightMidfield", "leftWing", "rightWing"],
    attributes: ["crossing", "pace", "dribbling", "acceleration"],
    traits: { dribble: 1, cross: 1 },
  },
  insideForward: {
    positions: ["leftWing", "rightWing"],
    attributes: ["dribbling", "finishing", "acceleration", "longShots"],
    traits: { dribble: 1, shoot: 1, cross: -1 },
  },
  targetForward: {
    positions: ["striker"],
    attributes: ["heading", "strength", "jumping", "firstTouch"],
    traits: { runs: -1, dribble: -1 },
  },
  falseNine: {
    positions: ["striker"],
    attributes: ["passing", "technique", "vision", "dribbling"],
    traits: { runs: -1, risk: 1 },
  },
};
export const canPlayRole = (role: Role, position: Position) =>
  roles[role].positions?.includes(position) ?? true;

export const attackingSpotSchema = z.enum([
  "standard",
  "box",
  "nearPost",
  "farPost",
  "edge",
  "back",
]);
export type AttackingSpot = z.infer<typeof attackingSpotSchema>;
export const defendingSpotSchema = z.enum(["standard", "mark", "nearPost", "wall", "counter"]);
export type DefendingSpot = z.infer<typeof defendingSpotSchema>;

const slotSchema = z.strictObject({
  x: share,
  y: share,
  role: roleSchema,
  /** What the manager changed over the role. */
  traits: traitsSchema,
  attacking: attackingSpotSchema,
  defending: defendingSpotSchema,
});
/** A place of a formation, and what is asked of whoever plays there. */
export type TacticSlot = z.infer<typeof slotSchema>;

export const teamInstructionsSchema = z.strictObject({
  /** From very defensive to very attacking. */
  mentality: z.union([z.literal(-2), levelSchema, z.literal(2)]),
  tempo: levelSchema,
  width: levelSchema,
  line: levelSchema,
  pressing: levelSchema,
  /** From zonal to individual. */
  marking: levelSchema,
  /** From short to long. */
  passing: levelSchema,
  /** From the left to the right. */
  side: levelSchema,
  /** After winning the ball, from keeping it to attacking at once. */
  transition: levelSchema,
  offsideTrap: levelSchema,
  /** From hurrying to wasting time. */
  time: levelSchema,
  freedom: levelSchema,
  /** From long balls of the goalkeeper to playing from the back. */
  buildup: levelSchema,
});
export type TeamInstructions = z.infer<typeof teamInstructionsSchema>;
export type TeamInstruction = keyof TeamInstructions;
export const neutralInstructions: TeamInstructions = {
  mentality: 0,
  tempo: 0,
  width: 0,
  line: 0,
  pressing: 0,
  marking: 0,
  passing: 0,
  side: 0,
  transition: 0,
  offsideTrap: 0,
  time: 0,
  freedom: 0,
  buildup: 0,
};

/** The first slot is always the goalkeeper. */
export const positionOf = ({ x, y }: Pick<TacticSlot, "x" | "y">, slot: number): Position =>
  slot === 0 ? "goalkeeper" : positionAt(x, y);

export const tacticSchema = z.strictObject({
  name: z.string().normalize().trim().min(1).max(30),
  /** The one it started from. The manager may have moved its places since. */
  formation: z.enum(formationNames),
  slots: z
    .array(slotSchema)
    .length(11)
    .refine(([keeper]) => keeper?.x === 0 && keeper.y === 0.5, "The first one is the goalkeeper")
    .refine((slots) => slots.every((slot, i) => canPlayRole(slot.role, positionOf(slot, i))), {
      error: "Role of another position",
    }),
  instructions: teamInstructionsSchema,
});
/** How a team is set up to play. It names no players. */
export type Tactic = z.infer<typeof tacticSchema>;

export function slotsOf(formation: FormationName): TacticSlot[] {
  const places: [number, number][] = [[0, 0.5], ...outfield[formation]];
  return places.map(([x, y]) => ({
    x,
    y,
    role: "standard",
    traits: {},
    attacking: "standard",
    defending: "standard",
  }));
}

export const createTactic = (name: string, formation: FormationName = "4-4-2"): Tactic => ({
  name,
  formation,
  slots: slotsOf(formation),
  instructions: { ...neutralInstructions },
});

/** What a slot asks for in the end: its role, with what the manager changed over it. */
export const traitsOf = ({ role, traits }: Pick<TacticSlot, "role" | "traits">): Traits => ({
  ...roles[role].traits,
  ...traits,
});

const conflicts = [
  ["risk", "passing"],
  ["runs", "mentality"],
  ["cross", "width"],
] as const;
/** Instructions of a player that go against those of the team. The player's take the lead. */
export function conflictsOf(slot: TacticSlot, instructions: TeamInstructions) {
  const traits = traitsOf(slot);
  return conflicts
    .filter(([trait, instruction]) => (traits[trait] ?? 0) > 0 && instructions[instruction] < 0)
    .map(([trait, instruction]) => ({ trait, instruction }));
}

export const setPieces = ["penalty", "freeKick", "leftCorner", "rightCorner"] as const;
export type SetPiece = (typeof setPieces)[number];

const person = entityIdSchemas.person;
export const takersSchema = z.record(z.enum(setPieces), z.array(person).max(11));
export type Takers = z.infer<typeof takersSchema>;

const unique = (ids: readonly unknown[]) => new Set(ids).size === ids.length;
export const benchLimit = 12;
export const tacticLimit = 5;

export const lineupSchema = z
  .strictObject({
    /** Who plays in each slot of the tactic, or null while nobody does. */
    starters: z.array(person.nullable()).length(11),
    bench: z.array(person).max(60),
    captainId: person.nullable(),
    /** In order: the first one on the pitch takes it. */
    takers: takersSchema,
  })
  .refine(
    ({ starters, bench }) => unique([...starters.filter((id) => id !== null), ...bench]),
    "Repeated player",
  );
export type Lineup = z.infer<typeof lineupSchema>;

/** How the manager prepares the team: tactics to choose from, and who plays. */
export const planSchema = z
  .strictObject({
    tactics: z.array(tacticSchema).min(1).max(tacticLimit),
    /** Index of the tactic in use. */
    current: z.int().nonnegative(),
    lineup: lineupSchema,
    /** Whether the assistant makes the substitutions that the manager does not ask for. */
    assistantSubstitutes: z.boolean(),
  })
  .refine(({ tactics, current }) => current < tactics.length, { path: ["current"] });
export type Plan = z.infer<typeof planSchema>;

const fileSchema = z.strictObject({
  format: z.literal("mister-tactic"),
  version: z.literal(1),
  tactic: tacticSchema,
});
/** Far more than a tactic takes. */
export const tacticFileLimit = 64 * 1024;

export const writeTactic = (tactic: Tactic): string =>
  JSON.stringify({ format: "mister-tactic", version: 1, tactic }, null, 2);

export type TacticReading =
  { tactic: Tactic } | { problem: "notATactic" | "newerVersion" | "invalid" | "tooManyPlaces" };

/** Reads the text of a file that anyone can have made. */
export function readTactic(text: string): TacticReading {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { problem: "notATactic" };
  }
  const head = z.looseObject({ format: z.literal("mister-tactic"), version: z.int() });
  const found = head.safeParse(data);
  if (!found.success) return { problem: "notATactic" };
  if (found.data.version > 1) return { problem: "newerVersion" };
  const file = fileSchema.safeParse(data);
  if (file.success) return { tactic: file.data.tactic };
  const { slots } = (found.data.tactic ?? {}) as { slots?: unknown };
  const isOver = Array.isArray(slots) && slots.length > 11;
  return { problem: isOver ? "tooManyPlaces" : "invalid" };
}
