import { neutralInstructions, type Player, type TeamInstructions } from "@mister/core";
import { demoDatabase, generateWorld } from "@mister/generator";
import {
  chooseTeam,
  type MatchInput,
  type MatchTeam,
  type Place,
  placesOf,
  type Side,
  standardPitch,
  standardRules,
} from "@mister/match-engine";

/** One match of a scenario. `subject` is the side whose numbers the scenario compares. */
export interface LabMatch {
  scenario: string;
  /** From 0. With the scenario, it names the match and its seed. */
  index: number;
  home: number;
  away: number;
  subject: Side;
  homeAdvantage: number;
  /** Changes the formation of the subject. */
  shape?: (places: readonly Place[]) => readonly Place[];
  /** What the subject is told to do. The rest stays neutral. */
  orders?: Partial<TeamInstructions>;
}

const clubs = 20;
/** Everyone plays everyone, at home and away. */
const league = Array.from({ length: clubs * clubs }, (_, index) => ({
  home: Math.floor(index / clubs) + 1,
  away: (index % clubs) + 1,
})).filter(({ home, away }) => home !== away);

/** The same match twice, with the venue reversed. The subject is the first club of each pair. */
const pairs = (found: readonly (readonly [number, number])[]) =>
  found.flatMap(([subject, rival]) => [
    { home: subject, away: rival, subject: "home" as const },
    { home: rival, away: subject, subject: "away" as const },
  ]);

/** `count` different pairs of clubs, spread over the whole league. */
const spread = (count: number) =>
  Array.from({ length: count }, (_, index): [number, number] => {
    const first = (index % clubs) + 1;
    const gap = Math.floor(index / clubs) * 3 + 7;
    return [first, ((first - 1 + gap) % clubs) + 1];
  });

const world = generateWorld(demoDatabase.seed);
const squads = Array.from({ length: clubs }, (_, index): Player[] => {
  const id = `BRA-CLUB-${String(index + 1).padStart(4, "0")}`;
  const team = Object.values(world.teams).find((found) => found.clubId === id);
  return (team?.squad ?? []).flatMap((playerId) => world.players[playerId] ?? []);
});
const teams = squads.map((squad) => chooseTeam(squad));

const average = (team: MatchTeam) => {
  const lineup = new Set(team.lineup.map(({ playerId }) => playerId));
  const values = team.players
    .filter((player) => lineup.has(player.personId))
    .flatMap((player) => Object.values(player.attributes));
  return values.reduce((total, value) => total + value, 0) / values.length;
};
/** Clubs from the strongest to the weakest. */
const ranking = teams
  .map((team, index) => ({ club: index + 1, value: average(team) }))
  .sort((a, b) => b.value - a.value)
  .map(({ club }) => club);
const top = ranking.slice(0, 5);
const bottom = ranking.slice(-5);

const outfield =
  (change: (place: Place) => Partial<Place>) =>
  (places: readonly Place[]): Place[] =>
    places.map((place) =>
      place.position === "goalkeeper" ? place : { ...place, ...change(place) },
    );

/** What the subject changes in each tactical scenario. */
const shapes = {
  "442": (places: readonly Place[]) => places,
  "433": () => placesOf("4-3-3"),
  "532": () => placesOf("5-3-2"),
  wide: outfield(({ y }) => ({ y: 0.5 + (y - 0.5) * 1.25 })),
  narrow: outfield(({ y }) => ({ y: 0.5 + (y - 0.5) * 0.7 })),
  high: outfield(({ x }) => ({ x: x + 0.1 })),
  deep: outfield(({ x }) => ({ x: x - 0.1 })),
};

const orders: Readonly<Record<string, Partial<TeamInstructions>>> = {
  narrow: { width: -1 },
  wide: { width: 1 },
  waiting: { pressing: -1 },
  pressing: { pressing: 1 },
  defensive: { mentality: -2 },
  attacking: { mentality: 2 },
};

export const scenarios: Readonly<Record<string, readonly LabMatch[]>> = Object.fromEntries(
  Object.entries({
    league: league.map((match) => ({ ...match, subject: "home" as const, homeAdvantage: 1 })),
    neutral: pairs(spread(30)).map((match) => ({ ...match, homeAdvantage: 0 })),
    // The five strongest clubs against the five weakest, three times.
    uneven: [0, 1, 2].flatMap(() =>
      pairs(top.flatMap((strong) => bottom.map((weak) => [strong, weak] as const))).map(
        (match) => ({ ...match, homeAdvantage: 1 }),
      ),
    ),
    ...Object.fromEntries(
      Object.entries(shapes).map(([name, shape]) => [
        `shape-${name}`,
        pairs(spread(30)).map((match) => ({ ...match, homeAdvantage: 1, shape })),
      ]),
    ),
    ...Object.fromEntries(
      Object.entries(orders).map(([name, orders]) => [
        `orders-${name}`,
        pairs(spread(30)).map((match) => ({ ...match, homeAdvantage: 1, orders })),
      ]),
    ),
  }).map(([scenario, matches]) => [
    scenario,
    matches.map((match, index) => ({ scenario, index, ...match })),
  ]),
);

/**
 * Matches with the same number share their seed in every tactical scenario, so that only the
 * formation or the instructions tell them apart. The two venues of a pair share it too.
 */
export function inputOf({
  scenario,
  index,
  home,
  away,
  subject,
  homeAdvantage,
  shape,
  orders,
}: LabMatch) {
  const [first] = scenario.split("-");
  const kind = first === "orders" ? "shape" : first;
  const team = (club: number, side: Side): MatchTeam => {
    const squad = squads[club - 1] as Player[];
    const usual = teams[club - 1] as MatchTeam;
    if (side !== subject) return usual;
    if (orders) return { ...usual, instructions: { ...neutralInstructions, ...orders } };
    return shape ? chooseTeam(squad, true, shape(placesOf("4-4-2"))) : usual;
  };
  const input: MatchInput = {
    id: "LAB",
    seed: kind === "league" || kind === "uneven" ? `${kind}:${index}` : `${kind}:${index >> 1}`,
    pitch: standardPitch,
    homeAdvantage,
    rules: standardRules,
    home: team(home, "home"),
    away: team(away, "away"),
  };
  return input;
}
