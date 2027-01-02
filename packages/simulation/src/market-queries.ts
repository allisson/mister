import {
  type Attribute,
  type Career,
  type Club,
  type ClubCard,
  careerTitle,
  clubCard,
  type Deal,
  dateOfDay,
  type Instant,
  isOpenDeal,
  isWindowOpen,
  keyAttributes,
  localDay,
  type Money,
  morning,
  nextWindow,
  type Person,
  type Position,
  type Terms,
  termsSchema,
  transferWindows,
} from "@mister/core";
import { dismissalCost, isSilent, roundLimit, waitsForManager } from "./market";
import { openDivisions } from "./queries";
import { seniorTeam } from "./teams";
import {
  clauseOf,
  financesOf,
  freeBudget,
  freeWages,
  type Interest,
  interestOf,
  isSpare,
  likelyRole,
  outlookOf,
  ratingOf,
  rounded,
  type Scene,
  type Subject,
  sceneOf,
  squadProblem,
  subjectOf,
  usualTerms,
  worthOf,
} from "./value";

// What the market screens may see. What a club really accepts and the mood of a player stay here,
// and the potential leaves only as one of three levels.

export interface MarketRow {
  id: string;
  name: string;
  birthDate: string;
  photo?: Person["photo"];
  position: Position;
  club: ClubCard | null;
  /** The name of the division of the club. */
  division: string | null;
  value: Money;
  /** What a free player asks for, per month. */
  wage: Money;
  /** Null for a free player. */
  end: string | null;
  isForSale: boolean;
  isWatched: boolean;
}

export const marketSorts = ["suggested", "dearest", "cheapest", "youngest", "name"] as const;
export interface MarketSearch {
  text?: string;
  position?: string;
  minAge?: number;
  maxAge?: number;
  /** In minor units. */
  maxValue?: number;
  /** The ID of a competition. */
  division?: string;
  region?: string;
  /** The year when the contract ends. */
  end?: string;
  status?: "free" | "forSale";
  sort?: (typeof marketSorts)[number];
  /** How many rows to return. */
  count: number;
}

export interface MarketFinances {
  cash: Money;
  budget: Money;
  reserved: Money;
  freeBudget: Money;
  payroll: Money;
  ceiling: Money;
  freeWages: Money;
}

export interface MarketSummary {
  isWindowOpen: boolean;
  /** The last day of the open window, or the first of the next one. */
  windowDate: Instant;
  finances: MarketFinances;
}

export interface DealView {
  id: number;
  kind: Deal["kind"];
  state: Deal["state"];
  /** Whether another club wants a player of the manager. */
  isIncoming: boolean;
  isOpen: boolean;
  /** Whether nothing happens until the manager answers. */
  isWaiting: boolean;
  player: MarketRow;
  /** The other club. Null for a free player and a renewal. */
  club: ClubCard | null;
  clubDivision: string | null;
  fee: Money;
  ask: Money | null;
  terms: Terms | null;
  wantedWage: Money | null;
  rounds: number;
  roundLimit: number;
  due: Instant;
  talk: Deal["talk"];
}

/** What the assistant thinks of a player. */
export interface AssistantReport {
  position: Position;
  strengths: [Attribute, number][];
  weakness: [Attribute, number] | null;
  /** Against the best of the squad in that position. */
  rival: { id: string; name: string; verdict: "better" | "even" | "worse" } | null;
  growth: "little" | "some" | "much";
  interest: Interest;
}

/** What the market knows about one player. */
export interface PlayerMarket {
  row: MarketRow;
  isOwn: boolean;
  clause: Money | null;
  role: Terms["role"] | null;
  mark: "forSale" | "untouchable" | null;
  report: AssistantReport | null;
  /** The negotiation under way. */
  deal: DealView | null;
  /** The talk ended badly a short time ago. */
  isSilent: boolean;
  /** Where the terms can start. Null when the player has another club and no agreement. */
  suggestion: Terms | null;
  likelyRole: Terms["role"];
  finances: MarketFinances;
  /** Only for the manager's own. */
  dismissal: {
    months: number;
    amount: Money;
    squad: number;
    problem: "squadTooSmall" | "tooFewGoalkeepers" | "noCash" | "leaving" | null;
  } | null;
  /** How many others of the squad play in the same position. */
  others: number;
}

export interface ContractsView {
  assistantRenews: boolean;
  finances: MarketFinances;
  marks: Record<string, "forSale" | "untouchable">;
  /** Who is talking about a new contract. */
  talking: string[];
}

interface Look {
  career: Career;
  scene: Scene;
  own: Club["id"] | undefined;
  currency: string;
  watched: Set<string>;
}

function lookAt(career: Career): Look {
  const teamId = career.teamId;
  const own = teamId ? career.world.teams[teamId]?.clubId : undefined;
  return {
    career,
    scene: sceneOf(career),
    own,
    currency: (own && career.world.clubs[own]?.cash.currency) || "BRL",
    watched: new Set(career.market.watched),
  };
}

const timeOf = (career: Career) => ({ timeZone: careerTitle(career).timeZone });

const moneyIn =
  ({ currency }: Look) =>
  (amount: number): Money => ({ amount, currency });

function divisionName({ career, scene }: Look, clubId: string): string | null {
  const competition = career.competitions[scene.divisions.get(clubId) ?? -1];
  return competition ? (competition.shortName ?? competition.name) : null;
}

/** Players of the manager are for sale when the manager says so, and the others when they are spare. */
function forSale(look: Look, subject: Subject): boolean {
  return subject.club?.id === look.own
    ? look.career.market.marks[subject.id] === "forSale"
    : isSpare(look.scene, subject);
}

/** What a free player would ask from the club of the manager. */
function askedWage(look: Look, subject: Subject): number {
  const club = look.own && look.scene.world.clubs[look.own];
  return club ? usualTerms(look.scene, club, subject).monthlyWage : 0;
}

function rowOf(look: Look, subject: Subject): MarketRow {
  const { world } = look.scene;
  const person = world.people[subject.id] as Person;
  const { club, contract, position } = subject;
  const money = moneyIn(look);
  return {
    id: person.id,
    name: person.name,
    birthDate: person.birthDate,
    ...(person.photo && { photo: person.photo }),
    position,
    club: club ? clubCard(world, club) : null,
    division: club ? divisionName(look, club.id) : null,
    value: money(rounded(worthOf(look.scene, subject))),
    wage: contract?.monthlyWage ?? money(askedWage(look, subject)),
    end: contract?.end ?? null,
    isForSale: forSale(look, subject),
    isWatched: look.watched.has(subject.id),
  };
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The best of the manager's squad in each position. */
function starters({
  scene: { world },
  own,
}: Look): Map<Position, { id: string; ability: number }[]> {
  const found = new Map<Position, { id: string; ability: number }[]>();
  for (const id of (own && seniorTeam(world, own)?.squad) || []) {
    const player = world.players[id];
    if (!player) continue;
    const { position, ability } = ratingOf(player);
    found.set(position, [...(found.get(position) ?? []), { id, ability }]);
  }
  for (const list of found.values()) list.sort((a, b) => b.ability - a.ability);
  return found;
}

/** How many of the best suggestions are looked at in detail. */
const closeLook = 200;

/** Puts who would come first, and mixes the positions. Changes the list. */
function suggest(found: { subject: Subject; order: number }[], scene: Scene, club: Club) {
  const places = new Map<Position, number>();
  const best = found.slice(0, closeLook).map((item) => {
    const interest = interestOf(scene, club, item.subject);
    const penalty = interest === "no" ? 1000 : interest === "doubt" ? 300 : 0;
    return { item, order: item.order - penalty, place: 0 };
  });
  best.sort((a, b) => b.order - a.order);
  for (const entry of best) {
    const { position } = entry.item.subject;
    entry.place = places.get(position) ?? 0;
    places.set(position, entry.place + 1);
  }
  best.sort((a, b) => a.place - b.place || b.order - a.order);
  found.splice(0, best.length, ...best.map(({ item }) => item));
}

/** The players that the manager can look for, without the ones of the squad. */
export function searchMarket(career: Career, search: MarketSearch) {
  const look = lookAt(career);
  const { scene, own } = look;
  const { world } = scene;
  const text = plain(search.text?.trim() ?? "");
  const divisions = new Map(
    openDivisions(career).map(({ id, clubIds }) => [id, new Set<string>(clubIds)]),
  );
  const inDivision = search.division ? (divisions.get(search.division) ?? new Set()) : undefined;
  const club = own && world.clubs[own];
  const finances = own && financesOf(world, career.market, own);
  const [money, wages] = finances ? [freeBudget(finances), freeWages(finances)] : [0, 0];
  const best = starters(look);

  const found: { subject: Subject; name: string; value: number; order: number }[] = [];
  for (const id of Object.keys(world.players)) {
    const subject = subjectOf(scene, id);
    if (!subject || subject.club?.id === own) continue;
    const { position, age, contract } = subject;
    const name = world.people[subject.id]?.name ?? "";
    if (search.position && position !== search.position) continue;
    if (age < (search.minAge ?? 0) || age > (search.maxAge ?? 99)) continue;
    if (search.status === "free" ? contract : search.status && !forSale(look, subject)) continue;
    if (search.end && contract?.end.slice(0, 4) !== search.end) continue;
    if (inDivision && !(subject.club && inDivision.has(subject.club.id))) continue;
    if (search.region) {
      const city = subject.club && world.cities[subject.club.cityId];
      if (city?.regionId !== search.region) continue;
    }
    if (text && !plain(`${name} ${subject.club?.name ?? ""}`).includes(text)) continue;
    const value = worthOf(scene, subject);
    if (search.maxValue !== undefined && rounded(value) > search.maxValue) continue;
    let order = 0;
    if ((search.sort ?? "suggested") === "suggested" && club) {
      const rival = best.get(position)?.[0]?.ability ?? 400;
      order =
        subject.ability -
        rival -
        ((contract && value > money) ||
        (contract?.monthlyWage.amount ?? askedWage(look, subject)) > wages
          ? 2000
          : 0) -
        Math.max(0, age - 29) * 30;
    }
    found.push({ subject, name, value, order });
  }
  const birth = ({ subject: { id } }: (typeof found)[number]) => world.people[id]?.birthDate ?? "";
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  found.sort((a, b) => {
    switch (search.sort) {
      case "dearest":
        return b.value - a.value;
      case "cheapest":
        return a.value - b.value;
      case "youngest":
        return byText(birth(b), birth(a));
      case "name":
        return byText(plain(a.name), plain(b.name));
      default:
        return b.order - a.order;
    }
  });
  if (club && (search.sort ?? "suggested") === "suggested") suggest(found, scene, club);
  return {
    total: found.length,
    rows: found.slice(0, search.count).map(({ subject }) => rowOf(look, subject)),
  };
}

function moneyOf(look: Look, except?: number): MarketFinances {
  const { career, own } = look;
  const money = moneyIn(look);
  const none = { cash: 0, budget: 0, reserved: 0, payroll: 0, ceiling: 0, reservedWages: 0 };
  const finances = own
    ? financesOf(career.world, career.market, own, except)
    : { ...none, currency: look.currency };
  return {
    cash: money(finances.cash),
    budget: money(finances.budget),
    reserved: money(finances.reserved),
    freeBudget: money(freeBudget(finances)),
    payroll: money(finances.payroll),
    ceiling: money(finances.ceiling),
    freeWages: money(freeWages(finances)),
  };
}

export function marketSummary(career: Career): MarketSummary {
  const look = lookAt(career);
  const { timeZone } = timeOf(career);
  const today = localDay(career.clock, timeZone);
  const date = dateOfDay(today);
  const isOpen = isWindowOpen(date);
  let last = today;
  while (isOpen && isWindowOpen(dateOfDay(last + 1))) last++;
  return {
    isWindowOpen: isOpen,
    windowDate: morning(isOpen ? last : nextWindow(today), timeZone),
    finances: moneyOf(look),
  };
}

function dealView(look: Look, deal: Deal): DealView | undefined {
  const subject = subjectOf(look.scene, deal.personId);
  if (!subject) return undefined;
  const { world } = look.scene;
  const isIncoming = deal.toId !== look.own;
  const clubId = isIncoming ? deal.toId : deal.kind === "transfer" ? deal.fromId : null;
  const club = clubId && world.clubs[clubId];
  const money = (amount: number): Money => ({ amount, currency: deal.currency });
  return {
    id: deal.id,
    kind: deal.kind,
    state: deal.state,
    isIncoming,
    isOpen: isOpenDeal(deal),
    isWaiting: isOpenDeal(deal) && waitsForManager(deal, look.own),
    player: rowOf(look, subject),
    club: club ? clubCard(world, club) : null,
    clubDivision: club ? divisionName(look, club.id) : null,
    fee: money(deal.fee),
    ask: deal.ask === null ? null : money(deal.ask),
    terms: deal.terms,
    wantedWage: deal.wantedWage === null ? null : money(deal.wantedWage),
    rounds: deal.rounds,
    roundLimit,
    due: deal.due,
    talk: deal.talk,
  };
}

/** Newest first. */
export function dealViews(career: Career): DealView[] {
  const look = lookAt(career);
  return career.market.deals.flatMap((deal) => dealView(look, deal) ?? []).reverse();
}

export function watchedRows(career: Career): MarketRow[] {
  const look = lookAt(career);
  return career.market.watched.flatMap((id) => {
    const subject = subjectOf(look.scene, id);
    return subject ? [rowOf(look, subject)] : [];
  });
}

function reportOn(look: Look, subject: Subject): AssistantReport | null {
  const { scene, own } = look;
  const club = own && scene.world.clubs[own];
  if (!club) return null;
  const { position, player, ability, age } = subject;
  const values = keyAttributes[position]
    .map((key): [Attribute, number] => [key, Math.round(player.attributes[key] / 100)])
    .sort(([, a], [, b]) => b - a);
  const rival = starters(look)
    .get(position)
    ?.find(({ id }) => id !== subject.id);
  const room = player.hidden.potential - ability;
  const gap = ability - (rival?.ability ?? 0);
  return {
    position,
    strengths: values.slice(0, 2),
    weakness: values.at(-1) ?? null,
    rival: rival
      ? {
          id: rival.id,
          name: scene.world.people[rival.id as Subject["id"]]?.name ?? "",
          verdict: gap > 60 ? "better" : gap > -60 ? "even" : "worse",
        }
      : null,
    growth: age > 28 || room < 50 ? "little" : room < 200 ? "some" : "much",
    interest: interestOf(scene, club, subject),
  };
}

export function playerMarket(career: Career, id: string): PlayerMarket | null {
  const look = lookAt(career);
  const { scene, own } = look;
  const subject = subjectOf(scene, id);
  const club = own && scene.world.clubs[own];
  if (!subject || !own || !club) return null;
  const money = moneyIn(look);
  const { contract } = subject;
  const { deals, marks } = career.market;
  const isOwn = subject.club?.id === own;
  const open = deals.find((deal) => deal.personId === id && isOpenDeal(deal));
  const canTalk = isOwn || !contract || (open?.terms ?? open?.state === "agreed");
  const time = timeOf(career);
  const today = localDay(career.clock, time.timeZone);
  const cost = isOwn && contract ? dismissalCost(contract, scene.date) : undefined;
  const squad = seniorTeam(scene.world, own)?.squad ?? [];
  return {
    row: rowOf(look, subject),
    isOwn,
    clause: contract ? money(clauseOf(scene, subject)) : null,
    role:
      contract?.role ??
      (contract && subject.club ? likelyRole(scene, subject.club.id, subject) : null),
    mark: isOwn ? (marks[subject.id] ?? null) : null,
    report: isOwn ? null : reportOn(look, subject),
    deal: (open && dealView(look, open)) ?? null,
    isSilent: isSilent({ today, ...time }, deals, id),
    suggestion: canTalk ? usualTerms(scene, club, subject) : null,
    likelyRole: likelyRole(scene, own, subject),
    finances: moneyOf(look, open?.toId === own ? open.id : undefined),
    dismissal: cost
      ? {
          months: cost.months,
          amount: money(cost.amount),
          squad: squad.length - 1,
          problem:
            open?.state === "window"
              ? "leaving"
              : (squadProblem(scene.world, own, [id]) ??
                (cost.amount > club.cash.amount ? "noCash" : null)),
        }
      : null,
    others: squad.filter((other) => {
      const player = scene.world.players[other];
      return other !== id && player && ratingOf(player).position === subject.position;
    }).length,
  };
}

/** What the assistant expects the player to answer. */
export function termsOutlook(career: Career, id: string, terms: unknown): Interest | null {
  const { scene, own } = lookAt(career);
  const subject = subjectOf(scene, id);
  const club = own && scene.world.clubs[own];
  const parsed = termsSchema.safeParse(terms);
  return subject && club && parsed.success ? outlookOf(scene, club, subject, parsed.data) : null;
}

export function contractsView(career: Career): ContractsView {
  const look = lookAt(career);
  const { deals, marks, assistantRenews } = career.market;
  return {
    assistantRenews,
    finances: moneyOf(look),
    marks,
    talking: deals.flatMap((deal) =>
      deal.kind === "renewal" && isOpenDeal(deal) ? [deal.personId] : [],
    ),
  };
}

/** The first and the last day of each window of a year. */
export const windowDays = (year: number) =>
  transferWindows.flatMap(({ from, until }) => [
    { type: "windowOpens", date: `${year}-${from}` },
    { type: "windowCloses", date: `${year}-${until}` },
  ]);
