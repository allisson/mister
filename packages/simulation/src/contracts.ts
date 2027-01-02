import {
  type Career,
  type Club,
  type Contract,
  dateOfDay,
  type Edition,
  type EntityId,
  type Instant,
  localDay,
  type Market,
  type Money,
  type SeasonPlayer,
  type World,
} from "@mister/core";
import { remembered, seniorTeam } from "./teams";

type PersonId = EntityId<"person">;
type ClubId = Club["id"];

const byPerson = remembered(
  (contracts: World["contracts"]): ReadonlyMap<string, Contract> =>
    new Map(Object.values(contracts).map((contract) => [contract.personId, contract])),
);
export const contractsByPerson = ({ contracts }: Pick<World, "contracts">) => byPerson(contracts);

/** What each club pays in wages per month. */
const byClub = remembered((contracts: World["contracts"]): ReadonlyMap<string, number> => {
  const totals = new Map<string, number>();
  for (const { clubId, monthlyWage } of Object.values(contracts)) {
    totals.set(clubId, (totals.get(clubId) ?? 0) + monthlyWage.amount);
  }
  return totals;
});
export const payrollOf = ({ contracts }: Pick<World, "contracts">, clubId: string) =>
  byClub(contracts).get(clubId) ?? 0;

/** The most each club can pay in wages for the next year: 15% above what it pays now. */
export function wageCeilings(world: World): Record<ClubId, Money> {
  return Object.fromEntries(
    Object.values(world.clubs).map(({ id, cash }) => [
      id,
      { amount: Math.round(payrollOf(world, id) * 1.15), currency: cash.currency },
    ]),
  );
}

/** The market of a career that has none yet. */
export const firstMarket = (world: World, assistantRenews = false): Market => ({
  deals: [],
  watched: [],
  marks: {},
  assistantRenews,
  wageCeilings: wageCeilings(world),
});

// Registration. Changing clubs costs nothing on paper, but a player needs time and has a limit.

/** The clubs a player already played for in a season, over every competition. */
function clubsPlayedFor(editions: readonly Edition[], season: number, id: PersonId): Set<string> {
  const clubs = new Set<string>();
  for (const edition of editions) {
    const found = edition.season === season ? edition.players[id] : undefined;
    if (!found) continue;
    if (found.formerClubId) clubs.add(found.formerClubId);
    if (found.played > 0) clubs.add(found.clubId);
  }
  return clubs;
}

/**
 * Who cannot play for a club yet: it takes until the day after the contract starts, and nobody plays
 * for three clubs in a season.
 */
export function unregisteredIn(
  { world, editions }: Pick<Career, "world" | "editions">,
  { season, regulation }: Pick<Edition, "season" | "regulation">,
  kickoff: Instant,
  clubId: string,
): Set<string> {
  const day = dateOfDay(localDay(kickoff, regulation.timeZone));
  const contracts = contractsByPerson(world);
  const unregistered = new Set<string>();
  for (const id of seniorTeam(world, clubId)?.squad ?? []) {
    const clubs = clubsPlayedFor(editions, season, id);
    const isNew = (contracts.get(id)?.start ?? "") >= day;
    if (isNew || (clubs.size >= 2 && !clubs.has(clubId))) unregistered.add(id);
  }
  return unregistered;
}

/** Cards and suspensions follow the player to a club of the same edition. Changes `editions`. */
function followPlayer(editions: Edition[], id: PersonId, clubId: ClubId) {
  for (const [index, edition] of editions.entries()) {
    const found = edition.players[id];
    if (edition.final || !found || found.clubId === clubId || !edition.lots.includes(clubId)) {
      continue;
    }
    const { clubId: from, formerClubId, ...numbers } = found;
    // shortcut: a club counts as one of the two even if the player never played there after leaving
    // another. Count matches by club if a player ever changes three times in a season.
    if (formerClubId && formerClubId !== clubId) continue;
    const former = found.played > 0 ? from : formerClubId;
    const moved: SeasonPlayer = { clubId, ...(former && { formerClubId: former }), ...numbers };
    editions[index] = { ...edition, players: { ...edition.players, [id]: moved } };
  }
}

// Movements. Each returns the new world.

/** Takes players out of their squads and ends their contracts. */
export function withoutPlayers(world: World, ids: ReadonlySet<string>): World {
  if (ids.size === 0) return world;
  const contracts = Object.entries(world.contracts).filter(
    ([, { personId }]) => !ids.has(personId),
  );
  const teams = Object.entries(world.teams).map(([id, team]) => [
    id,
    team.squad.some((id) => ids.has(id))
      ? { ...team, squad: team.squad.filter((id) => !ids.has(id)) }
      : team,
  ]);
  return {
    ...world,
    contracts: Object.fromEntries(contracts),
    teams: Object.fromEntries(teams),
  };
}

/** Gives a player a new contract and a place in the squad of its club. */
export function withPlayer(world: World, contract: Contract, editions: Edition[]): World {
  const { personId, clubId } = contract;
  const team = seniorTeam(world, clubId);
  if (!team) throw new Error(`No senior team in ${clubId}`);
  const left = contractsByPerson(world).has(personId)
    ? withoutPlayers(world, new Set([personId]))
    : world;
  followPlayer(editions, personId, clubId);
  return {
    ...left,
    contracts: { ...left.contracts, [contract.id]: contract },
    teams: { ...left.teams, [team.id]: { ...team, squad: [...team.squad, personId] } },
  };
}

export function withCash(world: World, clubId: ClubId, change: number): World {
  const club = world.clubs[clubId];
  if (!club || change === 0) return world;
  const cash = { ...club.cash, amount: club.cash.amount + change };
  return { ...world, clubs: { ...world.clubs, [clubId]: { ...club, cash } } };
}
