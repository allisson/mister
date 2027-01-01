import type { Player, Position } from "./entities";

export type Attribute = keyof Player["attributes"];

/** The attributes that matter most in each position. */
export const keyAttributes: Record<Position, readonly Attribute[]> = {
  goalkeeper: [
    "reflexes",
    "handling",
    "rushingOut",
    "oneOnOnes",
    "aerialAbility",
    "communication",
    "distribution",
    "goalkeeperPositioning",
  ],
  rightBack: ["tackling", "marking", "positioning", "crossing", "pace", "stamina", "teamwork"],
  leftBack: ["tackling", "marking", "positioning", "crossing", "pace", "stamina", "teamwork"],
  centerBack: [
    "marking",
    "tackling",
    "heading",
    "positioning",
    "anticipation",
    "strength",
    "jumping",
    "concentration",
  ],
  defensiveMidfield: [
    "tackling",
    "marking",
    "positioning",
    "anticipation",
    "passing",
    "stamina",
    "strength",
    "teamwork",
  ],
  centralMidfield: [
    "passing",
    "firstTouch",
    "decisions",
    "vision",
    "stamina",
    "teamwork",
    "tackling",
    "longPassing",
  ],
  rightMidfield: ["passing", "crossing", "dribbling", "stamina", "pace", "teamwork", "firstTouch"],
  leftMidfield: ["passing", "crossing", "dribbling", "stamina", "pace", "teamwork", "firstTouch"],
  attackingMidfield: [
    "passing",
    "vision",
    "creativity",
    "technique",
    "firstTouch",
    "dribbling",
    "longShots",
    "offTheBall",
  ],
  rightWing: [
    "dribbling",
    "crossing",
    "pace",
    "acceleration",
    "technique",
    "agility",
    "offTheBall",
  ],
  leftWing: ["dribbling", "crossing", "pace", "acceleration", "technique", "agility", "offTheBall"],
  striker: [
    "finishing",
    "heading",
    "offTheBall",
    "composure",
    "anticipation",
    "firstTouch",
    "strength",
    "acceleration",
  ],
};

/** Current level in a position, from 100 to 2000. Never shown to the user. */
export function playerAbility(attributes: Player["attributes"], position: Position): number {
  const keys = keyAttributes[position];
  return Math.round(keys.reduce((total, key) => total + attributes[key], 0) / keys.length);
}
