import {
  type Attribute,
  hiddenAttributes,
  keyAttributes,
  nextInteger,
  type Player,
  type Position,
  playerAbility,
  type RandomState,
  visibleAttributes,
} from "@mister/core";

/** Main positions of a 26-player squad, in depth order within each position. */
export const squadPlan: Record<Position, number> = {
  goalkeeper: 3,
  rightBack: 2,
  centerBack: 4,
  leftBack: 2,
  defensiveMidfield: 3,
  centralMidfield: 3,
  attackingMidfield: 2,
  rightMidfield: 1,
  leftMidfield: 1,
  rightWing: 1,
  leftWing: 1,
  striker: 3,
};

const relatedPositions: Record<Position, readonly Position[]> = {
  goalkeeper: [],
  rightBack: ["rightMidfield", "centerBack"],
  centerBack: ["defensiveMidfield", "rightBack", "leftBack"],
  leftBack: ["leftMidfield", "centerBack"],
  defensiveMidfield: ["centralMidfield", "centerBack"],
  centralMidfield: ["defensiveMidfield", "attackingMidfield"],
  attackingMidfield: ["centralMidfield", "rightWing", "leftWing"],
  rightMidfield: ["rightWing", "rightBack"],
  leftMidfield: ["leftWing", "leftBack"],
  rightWing: ["rightMidfield", "striker"],
  leftWing: ["leftMidfield", "striker"],
  striker: ["attackingMidfield", "rightWing", "leftWing"],
};

const athletic: ReadonlySet<Attribute> = new Set([
  "acceleration",
  "pace",
  "stamina",
  "agility",
  "recovery",
]);
const learned: ReadonlySet<Attribute> = new Set([
  "decisions",
  "anticipation",
  "concentration",
  "positioning",
  "leadership",
  "composure",
]);
const goalkeeping: ReadonlySet<Attribute> = new Set(keyAttributes.goalkeeper);
// What a goalkeeper needs about as much as an outfield player does.
const shared: ReadonlySet<Attribute> = new Set([
  ...learned,
  "teamwork",
  "determination",
  "courage",
  "discipline",
  "strength",
  "agility",
  "jumping",
  "recovery",
]);

function clampRating(value: number): number {
  return Math.min(2000, Math.max(100, value));
}

/** Draws from -reach to reach, with values near zero more likely. */
function spread(random: RandomState, reach: number): number {
  return nextInteger(random, 0, reach) - nextInteger(random, 0, reach);
}

/** Draws an age from 17 to 38. Most are from 22 to 30. */
export function drawAge(random: RandomState): number {
  return 17 + nextInteger(random, 0, 9) + nextInteger(random, 0, 12);
}

function drawAttribute(
  random: RandomState,
  key: Attribute,
  position: Position,
  age: number,
  target: number,
): number {
  const isGoalkeeper = position === "goalkeeper";
  if (goalkeeping.has(key) && !isGoalkeeper) return nextInteger(random, 100, 400);

  let value = target + spread(random, 250);
  if (!keyAttributes[position].includes(key)) {
    value -= isGoalkeeper && !shared.has(key) ? 700 : 200;
  }
  if (athletic.has(key)) value -= Math.max(0, age - 30) * 50;
  if (learned.has(key)) value += Math.min(5, age - 26) * 20;
  return clampRating(value);
}

function drawPositions(random: RandomState, main: Position): Player["positions"] {
  const positions: Player["positions"] = { [main]: nextInteger(random, 1800, 2000) };
  const related = [...relatedPositions[main]];
  const count = Math.min(related.length, Math.max(0, nextInteger(random, -1, 2)));
  for (let i = 0; i < count; i++) {
    const [position] = related.splice(nextInteger(random, 0, related.length - 1), 1);
    if (position) positions[position] = nextInteger(random, 900, 1500);
  }
  return positions;
}

function drawFeet(random: RandomState, main: Position) {
  const chanceOfLeft = main === "leftBack" ? 85 : main.startsWith("left") ? 60 : 20;
  const strong = nextInteger(random, 1700, 2000);
  const weak = nextInteger(random, 400, 1500);
  return nextInteger(random, 1, 100) <= chanceOfLeft
    ? { leftFoot: strong, rightFoot: weak }
    : { leftFoot: weak, rightFoot: strong };
}

/** Creates a player whose ability in `position` lands close to `target`. */
export function createPlayer(
  random: RandomState,
  position: Position,
  age: number,
  target: number,
): Omit<Player, "personId"> {
  const attributes = Object.fromEntries(
    visibleAttributes.map((key) => [key, drawAttribute(random, key, position, age, target)]),
  ) as Player["attributes"];
  const hidden = Object.fromEntries(
    hiddenAttributes.map((key) => [key, clampRating(1050 + spread(random, 700))]),
  ) as Player["hidden"];
  // Room to grow ends at 28, and the youngest have the most.
  const room = Math.max(0, 28 - age) * nextInteger(random, 10, 60);
  hidden.potential = clampRating(playerAbility(attributes, position) + room);

  const usualHeight = { goalkeeper: 190, centerBack: 187, striker: 182 }[position as string] ?? 176;
  const heightCm = usualHeight + spread(random, 10);
  return {
    positions: drawPositions(random, position),
    ...drawFeet(random, position),
    heightCm,
    weightKg: heightCm - 102 + spread(random, 7),
    attributes,
    hidden,
    morale: nextInteger(random, 6000, 8000),
    fitness: 10_000,
  };
}
