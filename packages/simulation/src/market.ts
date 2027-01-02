import {
  type Career,
  type Club,
  type Contract,
  calendarDateSchema,
  careerTitle,
  contractEnd,
  type Deal,
  dateOfDay,
  type EntityId,
  isOpenDeal,
  isWindowOpen,
  localDay,
  type Market,
  type Message,
  morning,
  nextInteger,
  nextWindow,
  type Position,
  squadLimits,
  squadPlan,
  type Terms,
  type World,
} from "@mister/core";
import { contractsByPerson, wageCeilings, withCash, withoutPlayers, withPlayer } from "./contracts";
import type { CommandContext } from "./processor";
import { seniorTeam } from "./teams";
import {
  canLose,
  clauseOf,
  financesOf,
  freeBudget,
  freeWages,
  interestOf,
  isSpare,
  likelyRole,
  rounded,
  type Scene,
  type Subject,
  sceneOf,
  squadProblem,
  subjectOf,
  usualTerms,
  wageFor,
  worthOf,
} from "./value";

type PersonId = EntityId<"person">;
type ClubId = Club["id"];

/** An offer waits this many days for the manager, and then expires. */
export const offerDays = 7;
/** After so many counteroffers without an agreement, the talk ends. */
export const roundLimit = 3;
/** And nobody talks about that player again for this many days. */
export const silenceDays = 30;
/** Ended negotiations that stay. */
const historyLimit = 60;
/** Offers for players of the manager at the same time. */
const incomingLimit = 3;
/** The usual size of a squad that the game runs. */
const usualSquad = Object.values(squadPlan).reduce((total, count) => total + count, 0);

/** The market while it changes: functions read and replace the world. */
export interface Run {
  career: Career;
  context: Pick<
    CommandContext,
    "market" | "messages" | "editions" | "queue" | "random" | "newId" | "newNumber" | "isAway"
  >;
  world: World;
  today: number;
  timeZone: string;
  /** The club of the manager. */
  own: ClubId | undefined;
  hasNews: boolean;
}

export function runOf(career: Career, context: Run["context"]): Run {
  const { world, teamId, clock } = career;
  const { timeZone } = careerTitle(career);
  const own = teamId ? world.teams[teamId]?.clubId : undefined;
  return {
    career,
    context,
    world,
    today: localDay(clock, timeZone),
    timeZone,
    own,
    hasNews: false,
  };
}

const sceneNow = ({ career, world, context }: Run): Scene =>
  sceneOf(career, world, context.editions);
const inDays = ({ today, timeZone }: Run, days: number) => morning(today + days, timeZone);
const draw = ({ context }: Run, min: number, max: number) =>
  nextInteger(context.random("market"), min, max);
const clubOf = ({ world }: Run, id: ClubId) => world.clubs[id] as Club;

export function saveDeal({ context: { market } }: Run, deal: Deal): Deal {
  const index = market.deals.findIndex(({ id }) => id === deal.id);
  if (index < 0) market.deals.push(deal);
  else market.deals[index] = deal;
  return deal;
}

/** Tells the manager, who stops unless on holiday. */
function tell(run: Run, type: string, deal: Deal, amount?: number) {
  const { context, career } = run;
  const other = deal.toId === run.own ? deal.fromId : deal.toId;
  const message: Message = {
    id: context.newNumber(),
    at: career.clock,
    type,
    personIds: [deal.personId],
    deal: {
      id: deal.id,
      ...(other && other !== run.own && { clubId: other }),
      ...(amount !== undefined && { amount: { amount, currency: deal.currency } }),
    },
    read: false,
  };
  context.messages.push(message);
  run.hasNews = true;
}

/** A negotiation that was just opened. What the other side accepts is drawn once and kept. */
export function openDeal(
  run: Run,
  given: Pick<Deal, "kind" | "personId" | "fromId" | "toId"> & Partial<Pick<Deal, "fee">>,
): Deal {
  const { context, world } = run;
  const scene = sceneNow(run);
  const subject = subjectOf(scene, given.personId) as Subject;
  const { kind, personId, fromId, toId, fee = 0 } = given;
  const isBuying = toId === run.own;
  let share = draw(run, 95, 110);
  if (kind === "transfer" && !isBuying) {
    // What another club would pay, which the manager can look for.
    share = draw(run, 105, 140);
  } else if (isSpare(scene, subject)) share *= 0.9;
  else if (fromId && likelyRole(scene, fromId, subject) === "starter") share *= 1.35;
  else share *= 1.1;
  const limit = kind === "transfer" ? rounded((worthOf(scene, subject) * share) / 100) : 0;
  return {
    id: context.newNumber(),
    kind,
    state: "offered",
    personId,
    fromId,
    toId,
    currency: world.clubs[toId]?.cash.currency ?? "BRL",
    fee,
    ask: null,
    terms: null,
    wantedWage: null,
    rounds: 0,
    limit,
    mood: draw(run, -2, 2),
    due: inDays(run, draw(run, 1, 3)),
    talk: [],
  };
}

/** Adds what somebody said. */
export const said = (
  { career: { clock } }: Run,
  deal: Deal,
  by: Deal["talk"][number]["by"],
  about: Deal["talk"][number]["about"],
  amount: number,
): Deal["talk"] => [...deal.talk, { at: clock, by, about, amount }];

/** Ends a negotiation. What it held is free again, because only open ones hold anything. */
function close(run: Run, deal: Deal, state: "rejected" | "expired" | "canceled", message?: string) {
  saveDeal(run, { ...deal, state, due: run.career.clock });
  if (message) tell(run, message, deal);
}

export const agreed = (run: Run, deal: Deal): Deal => ({
  ...deal,
  state: "agreed",
  rounds: 0,
  due: inDays(run, offerDays),
});

/** Why a deal that was settled cannot happen any more. */
function obstacle(run: Run, deal: Deal): boolean {
  const { world, context, own } = run;
  const { personId, fromId, toId, kind } = deal;
  const finances = financesOf(world, context.market, toId, deal.id);
  if (finances.cash < deal.fee + (deal.terms?.signingFee ?? 0)) return true;
  if (kind === "renewal") return false;
  if ((seniorTeam(world, toId)?.squad.length ?? 0) >= squadLimits.max) return true;
  return fromId !== null && fromId === own && squadProblem(world, own, [personId]) !== undefined;
}

/** Moves the money and the player, and writes the contract. */
function complete(run: Run, deal: Deal) {
  const { context, career, own } = run;
  const { personId, fromId, toId, terms, fee, currency, kind } = deal;
  const before = contractsByPerson(run.world).get(personId);
  if (!terms || obstacle(run, deal)) return close(run, deal, "canceled", "dealCanceled");
  const date = dateOfDay(run.today);
  const contract: Contract = {
    id: before && kind === "renewal" ? before.id : context.newId("contract"),
    personId,
    clubId: toId,
    start: before && kind === "renewal" ? before.start : date,
    end: contractEnd(date, terms.years, kind === "renewal" ? before?.end : undefined),
    monthlyWage: { amount: terms.monthlyWage, currency },
    role: terms.role,
    releaseClause: { amount: terms.releaseClause, currency },
  };
  if (kind === "renewal") {
    const contracts = { ...run.world.contracts, [contract.id]: contract };
    run.world = { ...run.world, contracts };
  } else {
    run.world = withPlayer(run.world, contract, context.editions);
    delete context.market.marks[personId];
  }
  run.world = withCash(run.world, toId, -fee - terms.signingFee);
  if (fromId) run.world = withCash(run.world, fromId, kind === "transfer" ? fee : 0);
  saveDeal(run, { ...deal, state: "completed", due: career.clock });
  if (toId === own) {
    context.market.watched = context.market.watched.filter((id) => id !== personId);
    tell(run, kind === "renewal" ? "renewed" : "playerArrived", deal, terms.monthlyWage);
  } else tell(run, "playerSold", deal, fee);
}

/** Everybody agrees: it happens now, or when the window opens. */
function settle(run: Run, deal: Deal) {
  if (deal.kind !== "transfer" || isWindowOpen(dateOfDay(run.today))) return complete(run, deal);
  const due = morning(nextWindow(run.today), run.timeZone);
  saveDeal(run, { ...deal, state: "window", due });
  tell(run, "dealWaiting", deal, deal.fee);
  // Nobody else can take the player now.
  for (const other of run.context.market.deals) {
    if (other.personId === deal.personId && other.id !== deal.id && isOpenDeal(other)) {
      close(run, other, "canceled");
    }
  }
}

/** The club that the game runs answers an offer of the manager. */
function answerOffer(run: Run, deal: Deal) {
  const scene = sceneNow(run);
  const subject = subjectOf(scene, deal.personId) as Subject;
  if (!canLose(run.world, deal.fromId as ClubId, subject)) {
    return close(run, deal, "rejected", "dealRefused");
  }
  if (deal.fee >= deal.limit) {
    saveDeal(run, agreed(run, deal));
    return tell(run, "dealAccepted", deal, deal.fee);
  }
  if (deal.rounds >= roundLimit) return close(run, deal, "rejected", "dealRejected");
  const ask = rounded(deal.limit * ([1.15, 1.07, 1][deal.rounds] as number));
  const talk = said(run, deal, "seller", "fee", ask);
  saveDeal(run, {
    ...deal,
    state: "countered",
    ask,
    rounds: deal.rounds + 1,
    due: inDays(run, offerDays),
    talk,
  });
  tell(run, "dealCountered", deal, ask);
}

/** The club that the game runs answers the price that the manager asked. */
function answerAsk(run: Run, deal: Deal) {
  const ask = deal.ask ?? 0;
  const { world, context } = run;
  const money = freeBudget(financesOf(world, context.market, deal.toId, deal.id));
  const limit = Math.min(deal.limit, money);
  if (ask <= limit) return approach(run, { ...deal, fee: ask });
  const fee = rounded((deal.fee + limit) / 2);
  if (deal.rounds >= roundLimit || fee <= deal.fee || fee > limit) {
    return close(run, deal, "canceled", "offerWithdrawn");
  }
  saveDeal(run, {
    ...deal,
    state: "offered",
    fee,
    due: inDays(run, offerDays),
    talk: said(run, deal, "buyer", "fee", fee),
  });
  tell(run, "offerRaised", deal, fee);
}

/** A club that the game runs, already free to do it, talks to the player. */
export function approach(run: Run, deal: Deal) {
  const scene = sceneNow(run);
  const subject = subjectOf(scene, deal.personId) as Subject;
  const terms = usualTerms(scene, clubOf(run, deal.toId), subject);
  // Most offers please the player, and some do not.
  const monthlyWage = Math.round((terms.monthlyWage * draw(run, 97, 112)) / 100 / 50_000) * 50_000;
  const due = inDays(run, draw(run, 1, 3));
  saveDeal(run, { ...deal, state: "terms", terms: { ...terms, monthlyWage }, due });
}

/** The player answers the terms. */
function answerTerms(run: Run, deal: Deal) {
  const scene = sceneNow(run);
  const subject = subjectOf(scene, deal.personId) as Subject;
  const club = clubOf(run, deal.toId);
  const terms = deal.terms as Terms;
  const isOwn = deal.toId === run.own;
  const wanted = wageFor(scene, club, subject, terms, deal.mood);
  if (deal.kind !== "renewal" && interestOf(scene, club, subject) === "no") {
    return close(run, deal, "rejected", isOwn ? "termsRefused" : "playerStays");
  }
  if (terms.monthlyWage >= wanted) return settle(run, deal);
  if (!isOwn) return close(run, deal, "rejected", "playerStays");
  if (deal.rounds >= roundLimit) return close(run, deal, "rejected", "termsRejected");
  saveDeal(run, {
    ...deal,
    state: "termsCountered",
    wantedWage: wanted,
    rounds: deal.rounds + 1,
    due: inDays(run, offerDays),
    talk: said(run, deal, "player", "wage", wanted),
  });
  tell(run, "termsCountered", deal, wanted);
}

/** Whether the player is still where the deal says. */
function isStale({ world }: Run, { personId, fromId, toId, kind }: Deal): boolean {
  const clubId = contractsByPerson(world).get(personId)?.clubId ?? null;
  return clubId !== (kind === "renewal" ? toId : fromId);
}

export const waitsForManager = ({ state, toId }: Deal, own: string | undefined) =>
  toId === own
    ? state === "countered" || state === "agreed" || state === "termsCountered"
    : state === "offered";

function goOn(run: Run, deal: Deal) {
  const { own, context, career } = run;
  if (isStale(run, deal)) return close(run, deal, "canceled", "dealCanceled");
  // The assistant does not sell anybody while the manager is away.
  if (context.isAway && deal.fromId === own && waitsForManager(deal, own)) {
    return close(run, deal, "rejected");
  }
  if (deal.due > career.clock) return;
  if (waitsForManager(deal, own)) return close(run, deal, "expired", "dealExpired");
  if (deal.state === "offered") return answerOffer(run, deal);
  if (deal.state === "countered") return answerAsk(run, deal);
  if (deal.state === "terms") return answerTerms(run, deal);
  complete(run, deal);
}

/** Whether a talk about the player ended without an agreement a short time ago. */
export function isSilent(run: Pick<Run, "today" | "timeZone">, deals: readonly Deal[], id: string) {
  const from = morning(run.today - silenceDays, run.timeZone);
  return deals.some(
    ({ personId, state, rounds, due }) =>
      personId === id && state === "rejected" && rounds >= roundLimit && due > from,
  );
}

/** Another club asks about a player of the manager. */
function receiveOffer(run: Run) {
  const { own, context, world } = run;
  const { market, isAway } = context;
  const squad = (own && seniorTeam(world, own)?.squad) || [];
  if (!own || squad.length === 0) return;
  const isOpen = isWindowOpen(dateOfDay(run.today));
  const hasMark = squad.some((id) => market.marks[id] === "forSale");
  const days = isOpen ? (hasMark ? 5 : 12) : hasMark ? 20 : 60;
  if (draw(run, 1, days) > 1) return;
  const recent = morning(run.today - silenceDays, run.timeZone);
  const open = market.deals.filter(
    (deal) => deal.fromId === own && deal.toId !== own && isOpenDeal(deal),
  );
  if (open.length >= incomingLimit) return;
  const names = squad.flatMap((id) => {
    const isBusy = market.deals.some(
      (deal) => deal.personId === id && (isOpenDeal(deal) || deal.due > recent),
    );
    return isBusy ? [] : Array<PersonId>(market.marks[id] === "forSale" ? 6 : 1).fill(id);
  });
  const personId = names[draw(run, 0, Math.max(0, names.length - 1))];
  const scene = sceneNow(run);
  const subject = personId && subjectOf(scene, personId);
  if (!subject) return;
  const clubs = Object.values(world.clubs).filter(({ id }) => id !== own && seniorTeam(world, id));
  for (let attempt = 0; attempt < 12; attempt++) {
    const club = clubs[draw(run, 0, Math.max(0, clubs.length - 1))];
    if (!club) return;
    if ((seniorTeam(world, club.id)?.squad.length ?? 0) >= usualSquad + 4) continue;
    if (["reserve", "prospect"].includes(likelyRole(scene, club.id, subject))) continue;
    if (interestOf(scene, club, subject) !== "yes") continue;
    const finances = financesOf(world, market, club.id);
    if (freeWages(finances) < usualTerms(scene, club, subject).monthlyWage) continue;
    const clause = clauseOf(scene, subject);
    const isClause = freeBudget(finances) >= clause && draw(run, 1, 8) === 1;
    const fee = isClause ? clause : rounded((worthOf(scene, subject) * draw(run, 80, 105)) / 100);
    if (freeBudget(finances) < fee) continue;
    if (!isClause && (isAway || market.marks[subject.id] === "untouchable")) return;
    const given = { kind: "transfer", personId: subject.id, fromId: own, toId: club.id } as const;
    const opened = openDeal(run, { ...given, fee });
    const deal = { ...opened, talk: said(run, opened, "buyer", "fee", fee) };
    if (isClause) approach(run, deal);
    else saveDeal(run, { ...deal, due: inDays(run, offerDays) });
    tell(run, isClause ? "clausePaid" : "offerReceived", deal, fee);
    return;
  }
}

/** Clubs that the game runs complete their squads with free players, each on its day of the week. */
function fillSquads(run: Run) {
  const { world, own, context } = run;
  const talking = new Set(
    context.market.deals.flatMap((deal) => (isOpenDeal(deal) ? [deal.personId] : [])),
  );
  let free: Subject[] | undefined;
  for (const [index, team] of Object.values(world.teams).entries()) {
    const { clubId, category, squad } = team;
    if (index % 7 !== run.today % 7 || clubId === own || category !== "senior") continue;
    if (squad.length >= usualSquad) continue;
    const scene = sceneNow(run);
    const missing = new Map(Object.entries(squadPlan) as [Position, number][]);
    for (const id of squad) {
      const position = subjectOf(scene, id)?.position;
      if (position) missing.set(position, (missing.get(position) ?? 0) - 1);
    }
    const [position] = [...missing].sort(([, a], [, b]) => b - a)[0] as [Position, number];
    if (!free) {
      const contracts = contractsByPerson(world);
      free = Object.keys(world.players).flatMap((id) =>
        contracts.has(id) || talking.has(id as PersonId) ? [] : (subjectOf(scene, id) ?? []),
      );
      free.sort((a, b) => b.ability - a.ability);
    }
    const club = clubOf(run, clubId);
    const money = freeWages(financesOf(run.world, context.market, clubId));
    const found = free.find(
      (subject) =>
        subject.position === position &&
        interestOf(scene, club, subject) !== "no" &&
        usualTerms(scene, club, subject).monthlyWage <= money,
    );
    if (!found) continue;
    free.splice(free.indexOf(found), 1);
    const { monthlyWage } = usualTerms(scene, club, found);
    const contract: Contract = {
      id: context.newId("contract"),
      personId: found.id,
      clubId,
      start: scene.date,
      end: contractEnd(scene.date, found.age >= 32 ? 1 : 2),
      monthlyWage: { amount: monthlyWage, currency: club.cash.currency },
    };
    run.world = withPlayer(run.world, contract, context.editions);
    tellWatched(run, [found.id], "watchedSigned", clubId);
  }
}

/** News about players that the manager follows. */
function tellWatched(run: Run, ids: readonly string[], type: string, clubId?: ClubId) {
  const { context, career } = run;
  for (const personId of context.market.watched.filter((id) => ids.includes(id))) {
    context.messages.push({
      id: context.newNumber(),
      at: career.clock,
      type,
      personIds: [personId],
      deal: { id: context.newNumber(), ...(clubId && { clubId }) },
      read: false,
    });
    run.hasNews = true;
  }
}

/** One morning of the market. Returns the new world. */
export function runMarket(career: Career, context: Run["context"]): World {
  const run = runOf(career, context);
  for (const { id } of [...context.market.deals]) {
    // One deal can end another.
    const deal = context.market.deals.find((deal) => deal.id === id);
    if (deal && isOpenDeal(deal)) goOn(run, deal);
  }
  receiveOffer(run);
  fillSquads(run);
  trimDeals(context.market);
  const { queue, newNumber } = context;
  queue.push({ id: newNumber(), at: morning(run.today + 1, run.timeZone), type: "market" });
  if (run.hasNews) queue.push({ id: newNumber(), at: career.clock, type: "marketNews" });
  return run.world;
}

function trimDeals(market: Market) {
  let extra = market.deals.filter((deal) => !isOpenDeal(deal)).length - historyLimit;
  if (extra > 0) market.deals = market.deals.filter((deal) => isOpenDeal(deal) || extra-- <= 0);
}

/**
 * The last day of the contracts that end this year. The other clubs renew most of them. The manager
 * loses whoever was not renewed, unless the assistant does it.
 */
export function endContracts(career: Career, context: Run["context"]) {
  const run = runOf(career, context);
  const { market, isAway } = context;
  const { own } = run;
  const scene = sceneNow(run);
  const year = scene.date.slice(0, 4);
  market.wageCeilings = wageCeilings(run.world);
  const moving = new Set(
    market.deals.flatMap(({ state, personId }) => (state === "window" ? [personId] : [])),
  );
  const contracts = { ...run.world.contracts };
  const left = new Set<PersonId>();
  const [renewed, lost]: [PersonId[], PersonId[]] = [[], []];
  const leaving = new Map<string, number>();
  let wages = own ? freeWages(financesOf(run.world, market, own)) : 0;
  for (const contract of Object.values(run.world.contracts)) {
    const { personId, clubId, monthlyWage } = contract;
    if (contract.end.slice(0, 4) > year) continue;
    const subject = subjectOf(scene, personId);
    if (!subject) continue;
    const renew = (years: number, amount = monthlyWage.amount) => {
      contracts[contract.id] = {
        ...contract,
        end: calendarDateSchema.parse(`${Number(year) + years}-12-31`),
        monthlyWage: { ...monthlyWage, amount },
      };
    };
    // Whoever already has an agreement stays until the window opens.
    if (moving.has(personId)) renew(1);
    else if (clubId === own) {
      if (!market.assistantRenews && !isAway) {
        left.add(personId);
        lost.push(personId);
        continue;
      }
      const raised = Math.round((monthlyWage.amount * 1.05) / 50_000) * 50_000;
      const raise = Math.max(0, raised - monthlyWage.amount);
      renew(subject.age < 31 ? 2 : 1, monthlyWage.amount + (raise <= wages ? raise : 0));
      if (raise <= wages) wages -= raise;
      renewed.push(personId);
    } else {
      const gone = leaving.get(clubId) ?? 0;
      const isLeaving =
        subject.age >= 32 &&
        draw(run, 1, 100) <= 30 &&
        gone < 2 &&
        canLose(run.world, clubId, subject, left);
      if (isLeaving) {
        leaving.set(clubId, gone + 1);
        left.add(personId);
      } else renew(subject.age >= 32 ? 1 : draw(run, 1, 3));
    }
  }
  run.world = withoutPlayers({ ...run.world, contracts }, left);
  for (const id of left) delete market.marks[id];
  tellWatched(run, [...left], "watchedFree");
  return { world: run.world, renewed, lost };
}

/** What a club pays to end a contract now: the wages until its end, up to a year. */
export function dismissalCost({ end, monthlyWage }: Contract, date: string) {
  const months = (day: string) => 12 * Number(day.slice(0, 4)) + Number(day.slice(5, 7));
  const left = Math.min(12, Math.max(1, months(end) - months(date) + 1));
  return { months: left, amount: left * monthlyWage.amount };
}

/** Whether an offer still fits the money of the club. */
export function affordable(
  { world, context }: Run,
  deal: Pick<Deal, "id" | "toId" | "fee" | "kind" | "personId"> & { terms: Terms | null },
): "budget" | "wages" | undefined {
  const finances = financesOf(world, context.market, deal.toId, deal.id);
  if (deal.fee + (deal.terms?.signingFee ?? 0) > freeBudget(finances)) return "budget";
  if (!deal.terms) return undefined;
  const now = deal.kind === "renewal" ? contractsByPerson(world).get(deal.personId) : undefined;
  const raise = Math.max(0, deal.terms.monthlyWage - (now?.monthlyWage.amount ?? 0));
  return raise > 0 && raise > freeWages(finances) ? "wages" : undefined;
}
