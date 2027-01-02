import {
  type Career,
  type CommandError,
  type Deal,
  dateOfDay,
  entityIdSchemas,
  isOpenDeal,
  morning,
  squadLimits,
  termsSchema,
} from "@mister/core";
import { z } from "zod";
import { contractsByPerson, withCash, withoutPlayers } from "./contracts";
import {
  affordable,
  agreed,
  approach,
  dismissalCost,
  isSilent,
  openDeal,
  type Run,
  runOf,
  said,
  saveDeal,
  waitsForManager,
} from "./market";
import { withoutStrangers } from "./plan";
import { type CommandContext, type CommandOutcome, defineCommand } from "./processor";
import { seniorTeam } from "./teams";
import { clauseOf, sceneOf, squadProblem, subjectOf } from "./value";

const personId = entityIdSchemas.person;
const amount = z.int().positive().max(1e13);
const refuse = (reason: string, field?: string): { error: CommandError } => ({
  error: { reason, ...(field && { field: `payload.${field}` }) },
});
type Refusal = ReturnType<typeof refuse>;
type Own = Run & { own: NonNullable<Run["own"]> };

/** Runs a command of the manager's club, which changes the market. */
function inMarket<T extends object>(work: (run: Own, payload: T) => Refusal | undefined) {
  return (career: Career, payload: T, context: CommandContext): CommandOutcome => {
    const run = runOf(career, context);
    if (!run.own) return refuse("noTeam");
    const refused = work(run as Own, payload);
    if (refused) return refused;
    const id = "personId" in payload ? String(payload.personId) : run.own;
    return { world: run.world, changes: [{ entity: "market", id }] };
  };
}

const openWith = ({ context, own }: Own, id: string, isBuying: boolean) =>
  context.market.deals.find(
    (deal) =>
      deal.personId === id &&
      isOpenDeal(deal) &&
      (isBuying ? deal.toId === own : deal.fromId === own && deal.toId !== own),
  );

const turnsIn = (run: Run, days: number) => morning(run.today + days, run.timeZone);
/** The other side takes from one to three days, always the same for the same moment of a deal. */
const answerDays = (run: Run, { id }: Deal) => 1 + ((id + run.today) % 3);

/** Why a player cannot come. */
function arrivalProblem(run: Own): string | undefined {
  const { world, context, own } = run;
  const arriving = context.market.deals.filter(
    (deal) => deal.toId === own && deal.kind !== "renewal" && isOpenDeal(deal),
  );
  const size = (seniorTeam(world, own)?.squad.length ?? 0) + arriving.length;
  return size >= squadLimits.max ? "squadFull" : undefined;
}

/** Offers money to the club of a player, or answers what it asked. */
const makeOffer = defineCommand({
  payload: z.strictObject({ personId, fee: amount }),
  execute: inMarket<{ personId: Deal["personId"]; fee: number }>((run, { personId, fee }) => {
    const scene = sceneOf(run.career);
    const subject = subjectOf(scene, personId);
    const { own, context } = run;
    if (!subject?.club || subject.club.id === own) return refuse("notForSale", "personId");
    const open = openWith(run, personId, true);
    if (open && open.state !== "countered") return refuse("alreadyTalking", "personId");
    if (!open) {
      if (isSilent(run, context.market.deals, personId)) return refuse("silent", "personId");
      const problem = arrivalProblem(run);
      if (problem) return refuse(problem);
    }
    const given = { kind: "transfer", personId, fromId: subject.club.id, toId: own } as const;
    const deal = open ?? openDeal(run, given);
    const offered = { ...deal, fee };
    if (affordable(run, offered)) return refuse("overBudget", "fee");
    const talk = said(run, deal, "buyer", "fee", fee);
    const isEnough = fee >= clauseOf(scene, subject) || (open?.ask && fee >= open.ask);
    saveDeal(
      run,
      isEnough
        ? { ...agreed(run, offered), talk }
        : { ...offered, state: "offered", due: turnsIn(run, answerDays(run, deal)), talk },
    );
    return undefined;
  }),
});

/** Sends terms to a player: of an agreed transfer, without a club, or already in the squad. */
const sendTerms = defineCommand({
  payload: z.strictObject({ personId, terms: termsSchema }),
  execute: inMarket<{ personId: Deal["personId"]; terms: z.infer<typeof termsSchema> }>(
    (run, { personId, terms }) => {
      const { own, context } = run;
      const subject = subjectOf(sceneOf(run.career), personId);
      if (!subject) return refuse("playerNotFound", "personId");
      const open = openWith(run, personId, true);
      const isOwn = subject.club?.id === own;
      if (open ? !["agreed", "termsCountered"].includes(open.state) : subject.club && !isOwn) {
        return refuse(open ? "alreadyTalking" : "clubFirst", "personId");
      }
      if (!open) {
        if (isSilent(run, context.market.deals, personId)) return refuse("silent", "personId");
        if (isOwn && openWith(run, personId, false)?.state === "window") return refuse("leaving");
        const problem = isOwn ? undefined : arrivalProblem(run);
        if (problem) return refuse(problem);
      }
      const kind = isOwn ? "renewal" : "free";
      const given = { kind, personId, fromId: isOwn ? own : null, toId: own } as const;
      const deal = open ?? openDeal(run, given);
      const problem = affordable(run, { ...deal, terms });
      if (problem) return refuse(problem === "budget" ? "overBudget" : "overCeiling", "terms");
      saveDeal(run, {
        ...deal,
        state: "terms",
        terms,
        due: turnsIn(run, answerDays(run, deal)),
        talk: said(run, deal, "buyer", "wage", terms.monthlyWage),
      });
      return undefined;
    },
  ),
});

const dealPayload = z.strictObject({ dealId: z.int() });
function dealOf({ context }: Own, dealId: number): Deal | undefined {
  return context.market.deals.find((deal) => deal.id === dealId && isOpenDeal(deal));
}

/** Accepts the offer of another club, or asks for more. */
const answerOffer = defineCommand({
  payload: z.strictObject({ dealId: z.int(), ask: amount.nullable() }),
  execute: inMarket<{ dealId: number; ask: number | null }>((run, { dealId, ask }) => {
    const deal = dealOf(run, dealId);
    const { own, context } = run;
    if (!deal || deal.fromId !== own || !waitsForManager(deal, own)) return refuse("dealOver");
    const leaving = context.market.deals.flatMap((other) =>
      other.fromId === own &&
      other.toId !== own &&
      other.id !== deal.id &&
      (other.state === "terms" || other.state === "window")
        ? [other.personId]
        : [],
    );
    const problem = squadProblem(run.world, own, [...leaving, deal.personId]);
    if (problem) return refuse(problem);
    if (ask === null || ask <= deal.fee) {
      approach(run, deal);
      return undefined;
    }
    saveDeal(run, {
      ...deal,
      state: "countered",
      ask,
      rounds: deal.rounds + 1,
      due: turnsIn(run, answerDays(run, deal)),
      talk: said(run, deal, "seller", "fee", ask),
    });
    return undefined;
  }),
});

/** The manager gives up a purchase or a renewal, or says no to an offer. */
const leaveDeal = defineCommand({
  payload: dealPayload,
  execute: inMarket<{ dealId: number }>((run, { dealId }) => {
    const deal = dealOf(run, dealId);
    if (!deal) return refuse("dealOver");
    const isBuying = deal.toId === run.own;
    if (deal.state === "window") return refuse("alreadySettled");
    // Once the price is accepted, only the player decides.
    if (!isBuying && !waitsForManager(deal, run.own) && deal.state !== "countered") {
      return refuse("alreadySettled");
    }
    const state = isBuying ? "canceled" : "rejected";
    saveDeal(run, { ...deal, state, due: run.career.clock });
    return undefined;
  }),
});

const watchPlayer = defineCommand({
  payload: z.strictObject({ personId, watched: z.boolean() }),
  execute: inMarket<{ personId: Deal["personId"]; watched: boolean }>(
    ({ world, context: { market } }, { personId, watched }) => {
      if (!world.players[personId]) return refuse("playerNotFound", "personId");
      market.watched = market.watched.filter((id) => id !== personId);
      if (watched) market.watched.push(personId);
      return undefined;
    },
  ),
});

const markPlayer = defineCommand({
  payload: z.strictObject({ personId, mark: z.enum(["forSale", "untouchable"]).nullable() }),
  execute: inMarket<{ personId: Deal["personId"]; mark: "forSale" | "untouchable" | null }>(
    ({ world, own, context: { market } }, { personId, mark }) => {
      if (contractsByPerson(world).get(personId)?.clubId !== own) return refuse("notInSquad");
      if (mark) market.marks[personId] = mark;
      else delete market.marks[personId];
      return undefined;
    },
  ),
});

/** Ends a contract now, and pays for it. */
const dismissPlayer = defineCommand({
  payload: z.strictObject({ personId }),
  execute(career, { personId }, context) {
    const run = runOf(career, context);
    const { own } = run;
    const contract = contractsByPerson(run.world).get(personId);
    if (!own || contract?.clubId !== own) return refuse("notInSquad", "personId");
    const talks = context.market.deals.filter((d) => d.personId === personId && isOpenDeal(d));
    if (talks.some(({ state }) => state === "window")) return refuse("leaving", "personId");
    const problem = squadProblem(run.world, own, [personId]);
    if (problem) return refuse(problem);
    const { amount } = dismissalCost(contract, dateOfDay(run.today));
    if (amount > (run.world.clubs[own]?.cash.amount ?? 0)) return refuse("noCash");
    for (const deal of talks) saveDeal(run, { ...deal, state: "canceled", due: career.clock });
    delete context.market.marks[personId];
    const world = withCash(withoutPlayers(run.world, new Set([personId])), own, -amount);
    return {
      world,
      plan: withoutStrangers({ ...career, world }),
      changes: [{ entity: "person", id: personId }],
    };
  },
});

const delegateRenewals = defineCommand({
  payload: z.strictObject({ on: z.boolean() }),
  execute: inMarket<{ on: boolean }>((run, { on }) => {
    run.context.market.assistantRenews = on;
    return undefined;
  }),
});

export const marketHandlers = [
  ["MakeOffer", makeOffer],
  ["SendTerms", sendTerms],
  ["AnswerOffer", answerOffer],
  ["LeaveDeal", leaveDeal],
  ["WatchPlayer", watchPlayer],
  ["MarkPlayer", markPlayer],
  ["DismissPlayer", dismissPlayer],
  ["DelegateRenewals", delegateRenewals],
] as const;
