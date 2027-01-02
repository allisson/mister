import {
  bestPosition,
  type CalendarDate,
  type Career,
  type Club,
  type Contract,
  careerTitle,
  dateOfDay,
  type Edition,
  type EntityId,
  isOpenDeal,
  localDay,
  type Market,
  type Player,
  type Position,
  type SquadRole,
  squadLimits,
  squadRoleSchema,
  type Terms,
  usualReputation,
  usualWage,
  type World,
} from "@mister/core";
import { contractsByPerson, payrollOf } from "./contracts";
import { seniorTeam } from "./teams";

type PersonId = EntityId<"person">;
type ClubId = Club["id"];

/** The world on a day, as the market looks at it. */
export interface Scene {
  world: World;
  editions: readonly Edition[];
  date: CalendarDate;
  /** From 0, the first division. Clubs in none are not in it. */
  divisions: ReadonlyMap<string, number>;
}

export function sceneOf(
  career: Career,
  world = career.world,
  editions: readonly Edition[] = career.editions,
): Scene {
  const date = dateOfDay(localDay(career.clock, careerTitle(career).timeZone));
  const divisions = new Map<string, number>();
  for (const [index, { id }] of career.competitions.entries()) {
    const edition = editions.findLast(({ competitionId }) => competitionId === id);
    for (const clubId of edition?.lots ?? []) divisions.set(clubId, index);
  }
  return { world, editions, date, divisions };
}

/** Full years on a date. */
export function ageAt(date: string, birthDate: string): number {
  const years = Number(date.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return date.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

const ratings = new WeakMap<Player["attributes"], ReturnType<typeof bestPosition>>();
/** Attributes stay the same object while only the fitness changes, which is every day. */
export function ratingOf(player: Player): { position: Position; ability: number } {
  let rating = ratings.get(player.attributes);
  if (!rating) {
    rating = bestPosition(player);
    ratings.set(player.attributes, rating);
  }
  return rating;
}

/** Everything the market asks about one player. */
export interface Subject {
  id: PersonId;
  player: Player;
  position: Position;
  ability: number;
  age: number;
  contract: Contract | undefined;
  club: Club | undefined;
}

export function subjectOf({ world, date }: Scene, id: string): Subject | undefined {
  const player = world.players[id as PersonId];
  const person = world.people[id as PersonId];
  if (!player || !person) return undefined;
  const contract = contractsByPerson(world).get(id);
  return {
    id: person.id,
    player,
    ...ratingOf(player),
    age: ageAt(date, person.birthDate),
    contract,
    club: contract && world.clubs[contract.clubId],
  };
}

/** How much more a player is worth for the goals and passes of the season, up to a quarter. */
function form({ editions, date }: Scene, id: PersonId): number {
  let [played, points] = [0, 0];
  for (const { season, players } of editions) {
    const found = season === Number(date.slice(0, 4)) ? players[id] : undefined;
    if (!found) continue;
    played += found.played;
    points += 2 * found.goals + found.assists;
  }
  return played < 5 ? 1 : 1 + Math.min(0.25, (0.2 * points) / played);
}

/** How many usual wages a player is worth, by age. */
const ageFactor = (age: number) =>
  age <= 20 ? 34 : age <= 24 ? 30 : age <= 28 ? 26 : age <= 30 ? 18 : age <= 32 ? 11 : 5;

/** What a player is worth, in minor units. It includes the potential, so show only what `rounded` returns. */
export function worthOf(scene: Scene, subject: Subject): number {
  const { id, player, ability, age, contract, club } = subject;
  const wage = usualWage(ability, club?.reputation ?? usualReputation(ability));
  const room = Math.max(0, player.hidden.potential - ability);
  const years = contract ? Number(contract.end.slice(0, 4)) - Number(scene.date.slice(0, 4)) : 0;
  const term = years <= 0 ? 0.5 : years === 1 ? 0.8 : 1;
  return Math.round(wage * ageFactor(age) * (1 + room / 400) * term * form(scene, id)) * 100;
}

/** Rounded as people talk about money, in minor units. */
export function rounded(amount: number): number {
  const reais = amount / 100;
  const step =
    reais < 50_000 ? 1000 : reais < 1_000_000 ? 5000 : reais < 10_000_000 ? 100_000 : 500_000;
  return Math.max(1000, Math.round(reais / step) * step) * 100;
}

/** Old contracts have no clause of their own, and get the usual one. */
export const clauseOf = (scene: Scene, subject: Subject): number =>
  subject.contract?.releaseClause?.amount ?? rounded(2.5 * worthOf(scene, subject));

// Squads

/** How many usually start in each position. */
const starting: Partial<Record<Position, number>> = {
  centerBack: 2,
  centralMidfield: 2,
  striker: 2,
};
const startersIn = (position: Position) => starting[position] ?? 1;

/** How many of a club are better than the player in the same position. */
function betterIn(world: World, clubId: string, { id, position, ability }: Subject): number {
  let better = 0;
  for (const other of seniorTeam(world, clubId)?.squad ?? []) {
    const player = other === id ? undefined : world.players[other];
    if (!player) continue;
    const rating = ratingOf(player);
    if (rating.position === position && rating.ability >= ability) better++;
  }
  return better;
}

/** The role that a player would really have in a club. */
export function likelyRole({ world }: Scene, clubId: string, subject: Subject): SquadRole {
  const better = betterIn(world, clubId, subject);
  const starters = startersIn(subject.position);
  if (better < starters) return "starter";
  if (better < 2 * starters) return "rotation";
  return subject.age <= 21 ? "prospect" : "reserve";
}

const sectors: Record<string, readonly Position[]> = {
  goal: ["goalkeeper"],
  defense: ["rightBack", "centerBack", "leftBack"],
  midfield: [
    "defensiveMidfield",
    "rightMidfield",
    "centralMidfield",
    "leftMidfield",
    "attackingMidfield",
  ],
  attack: ["rightWing", "leftWing", "striker"],
};
/** With fewer than this, a club that the game runs lets nobody go. */
const fewest: Record<string, number> = { goal: 2, defense: 6, midfield: 8, attack: 4 };

/** Whether a club that the game runs can lose a player, besides the ones that are already leaving. */
export function canLose(
  world: World,
  clubId: string,
  subject: Subject,
  leaving?: ReadonlySet<string>,
): boolean {
  const sector = Object.entries(sectors).find(([, list]) => list.includes(subject.position));
  if (!sector) return false;
  const [name, positions] = sector;
  let count = 0;
  for (const id of seniorTeam(world, clubId)?.squad ?? []) {
    const player = world.players[id];
    if (!player || leaving?.has(id)) continue;
    if (positions.includes(ratingOf(player).position)) count++;
  }
  return count > (fewest[name] as number);
}

/** What keeps the manager's squad from losing one more player, if anything. */
export function squadProblem(
  world: World,
  clubId: string,
  ids: readonly string[],
): "squadTooSmall" | "tooFewGoalkeepers" | undefined {
  const squad = (seniorTeam(world, clubId)?.squad ?? []).filter((id) => !ids.includes(id));
  if (squad.length < squadLimits.min) return "squadTooSmall";
  const keepers = squad.filter((id) => world.players[id]?.positions.goalkeeper !== undefined);
  const isKeeper = ids.some((id) => world.players[id as PersonId]?.positions.goalkeeper);
  return isKeeper && keepers.length < squadLimits.goalkeepers ? "tooFewGoalkeepers" : undefined;
}

/** Whether a club that the game runs would rather sell: a spare player, or one about to leave. */
export function isSpare(scene: Scene, subject: Subject): boolean {
  const { club, contract, position, age } = subject;
  if (!club || !contract) return false;
  const better = betterIn(scene.world, club.id, subject);
  const isEnding = contract.end.slice(0, 4) <= scene.date.slice(0, 4);
  return better >= (isEnding ? 1 : 2) * startersIn(position) && (isEnding || age >= 24);
}

// Players

const roleOrder = squadRoleSchema.options;

/** How attractive a club is for a player, in hundredths of a wage: negative for a step down. */
function pull({ divisions }: Scene, club: Club, { ability, club: from }: Subject): number {
  if (from?.id === club.id) return 0;
  const reputation = from?.reputation ?? usualReputation(ability);
  const steps =
    from && divisions.has(from.id) && divisions.has(club.id)
      ? (divisions.get(from.id) as number) - (divisions.get(club.id) as number)
      : 0;
  const total = Math.round((club.reputation - reputation) / 25) + 8 * steps;
  return Math.min(10, total);
}

export type Interest = "yes" | "doubt" | "no";

/** Whether a player would talk to a club at all. */
export function interestOf(scene: Scene, club: Club, subject: Subject): Interest {
  const roleNow = subject.club ? likelyRole(scene, subject.club.id, subject) : "reserve";
  const isStepUp =
    roleOrder.indexOf(likelyRole(scene, club.id, subject)) > roleOrder.indexOf(roleNow);
  const total = pull(scene, club, subject) + (isStepUp ? 8 : 0);
  return total < -20 ? "no" : total < -10 ? "doubt" : "yes";
}

/** The wage that a player has in mind, in minor units, before anything else is offered. */
function wageInMind(club: Club, { ability, contract, club: from }: Subject): number {
  const usual = usualWage(ability, club.reputation);
  if (!contract) return Math.max(usual, 0.9 * usualWage(ability, usualReputation(ability))) * 100;
  const raise = from?.id === club.id ? 1 : 1.05;
  return Math.max(usual * 100, contract.monthlyWage.amount * raise);
}

/** What the rest of the terms is worth to a player, in hundredths of the wage in mind. */
function extras(scene: Scene, club: Club, subject: Subject, terms: Terms): number {
  const inMind = wageInMind(club, subject);
  const roles =
    roleOrder.indexOf(terms.role) - roleOrder.indexOf(likelyRole(scene, club.id, subject));
  const value = worthOf(scene, subject);
  const clause = terms.releaseClause / value;
  return (
    pull(scene, club, subject) +
    Math.min(10, Math.round((2 * terms.signingFee) / inMind)) +
    (roles > 0 ? 3 * roles : 6 * roles) +
    (terms.years === 1 ? (subject.age >= 31 ? -6 : -2) : 0) +
    (clause > 8 ? -10 : clause > 4 ? -5 : clause < 1.5 ? 3 : 0)
  );
}

/** The wage that makes a player accept the other terms, in minor units. */
export function wageFor(scene: Scene, club: Club, subject: Subject, terms: Terms, mood = 0) {
  const needed =
    (wageInMind(club, subject) * (100 - extras(scene, club, subject, terms) - mood)) / 100;
  return Math.max(1000, Math.ceil(needed / 50_000) * 500) * 100;
}

/** What the assistant expects the player to say. The mood is only known by the player. */
export function outlookOf(scene: Scene, club: Club, subject: Subject, terms: Terms): Interest {
  if (subject.club?.id !== club.id && interestOf(scene, club, subject) === "no") return "no";
  const wage = terms.monthlyWage;
  if (wage >= wageFor(scene, club, subject, terms, -2)) return "yes";
  return wage >= 0.9 * wageFor(scene, club, subject, terms) ? "doubt" : "no";
}

/** Terms that the player should accept, as a place to start from. */
export function usualTerms(scene: Scene, club: Club, subject: Subject): Terms {
  const terms: Terms = {
    monthlyWage: 1,
    years: subject.age >= 33 ? 1 : subject.age >= 30 ? 2 : 3,
    signingFee: 0,
    role: likelyRole(scene, club.id, subject),
    releaseClause: rounded(2.5 * worthOf(scene, subject)),
  };
  return { ...terms, monthlyWage: wageFor(scene, club, subject, terms) };
}

// Clubs

export interface Finances {
  currency: string;
  cash: number;
  /** Half of the cash, which is what a club can spend on players. */
  budget: number;
  /** Held by offers under way. */
  reserved: number;
  payroll: number;
  ceiling: number;
  reservedWages: number;
}

/** What a club has for the market. `except` leaves one deal out, to put another in its place. */
export function financesOf(
  world: World,
  { deals, wageCeilings }: Pick<Market, "deals" | "wageCeilings">,
  clubId: ClubId,
  except?: number,
): Finances {
  const cash = world.clubs[clubId]?.cash ?? { amount: 0, currency: "BRL" };
  let [reserved, reservedWages] = [0, 0];
  for (const deal of deals) {
    if (deal.toId !== clubId || deal.id === except || !isOpenDeal(deal)) continue;
    reserved += deal.fee + (deal.terms?.signingFee ?? 0);
    if (!deal.terms) continue;
    const contract = contractsByPerson(world).get(deal.personId);
    const now = deal.kind === "renewal" ? (contract?.monthlyWage.amount ?? 0) : 0;
    reservedWages += Math.max(0, deal.terms.monthlyWage - now);
  }
  const payroll = payrollOf(world, clubId);
  return {
    currency: cash.currency,
    cash: cash.amount,
    budget: Math.max(0, Math.floor(cash.amount / 2)),
    reserved,
    payroll,
    ceiling: wageCeilings[clubId]?.amount ?? payroll,
    reservedWages,
  };
}
export const freeBudget = ({ budget, reserved }: Finances) => budget - reserved;
export const freeWages = ({ ceiling, payroll, reservedWages }: Finances) =>
  ceiling - payroll - reservedWages;
