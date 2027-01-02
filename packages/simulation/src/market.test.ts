import {
  type Career,
  careerIdSchema,
  careerSchema,
  type Deal,
  type Instant,
  isOpenDeal,
  squadLimits,
  type Terms,
  type World,
} from "@mister/core";
import { demoCompetition, demoDatabase, generateWorld } from "@mister/generator";
import { describe, expect, it } from "vitest";
import {
  availableSquad,
  contractsView,
  dealViews,
  gameHandlers,
  marketSummary,
  messageList,
  messageView,
  playerMarket,
  processCommand,
  searchMarket,
  startCareer,
  termsOutlook,
  watchedRows,
  withEditions,
} from ".";
import { contractsByPerson, payrollOf, unregisteredIn, withPlayer } from "./contracts";
import { testCommand } from "./scenario";
import { seniorTeam } from "./teams";
import { squadProblem } from "./value";

const clubId = "BRA-CLUB-0001" as Deal["toId"];
const world = generateWorld(demoDatabase.seed);
const first = startCareer(
  { manager: "Ana", birthDate: "1985-01-01", clubId, seed: "s" },
  {
    id: careerIdSchema.parse("00000000-0000-4000-8000-000000000001"),
    database: { id: "test", version: "1.0.0" },
    packs: [],
    competitions: [],
    world,
  },
);
const at = (date: string) => Date.parse(`${date}T12:00Z`) as Instant;
/** The same career on another morning. */
const on = (date: string, from = first): Career => ({
  ...from,
  clock: at(date),
  queue: [{ id: 900_000, at: (at(date) + 86_400_000) as Instant, type: "market" }],
});

function send(career: Career, type: string, payload: unknown = {}) {
  const command = testCommand(career, career.revision + 1, type, payload);
  return processCommand(career, gameHandlers, command);
}
function done(career: Career, type: string, payload: unknown = {}): Career {
  const { career: next, response } = send(career, type, payload);
  if (response.status !== "accepted") throw new Error(JSON.stringify(response));
  return next;
}
const reasonOf = (career: Career, type: string, payload: unknown) => {
  const { response } = send(career, type, payload);
  return response.status === "rejected" ? response.error.reason : undefined;
};
const nextDay = (career: Career, holidayUntil: string | null = null) =>
  done(career, "AdvanceDay", { holidayUntil });
const days = (career: Career, count: number) => {
  let next = career;
  for (let day = 0; day < count; day++) next = nextDay(next);
  return next;
};
const dealOf = ({ market }: Career, id: string) =>
  market.deals.findLast(({ personId }) => personId === id) as Deal;
/** What the other side has in mind, which is drawn, is not up to luck here. */
const withDeal = (career: Career, id: string, change: Partial<Deal>): Career => ({
  ...career,
  market: {
    ...career.market,
    deals: career.market.deals.map((deal) =>
      deal.personId === id && isOpenDeal(deal) ? { ...deal, ...change } : deal,
    ),
  },
});
/** Goes on until the deal changes its state. */
function answered(career: Career, id: string): Career {
  const { state } = dealOf(career, id);
  let next = career;
  for (let day = 0; day < 12 && dealOf(next, id).state === state; day++) next = nextDay(next);
  return next;
}

const cashOf = (career: Career, id: string) => career.world.clubs[id as typeof clubId]?.cash.amount;
const squadOf = (career: Career, id: string = clubId) => seniorTeam(career.world, id)?.squad ?? [];
const forSale = searchMarket(first, { status: "forSale", count: 50 }).rows;
const target = forSale.find(
  ({ id, value }) =>
    value.amount > 20_000_000 && playerMarket(first, id)?.report?.interest === "yes",
);
if (!target) throw new Error("Nobody to buy");
const sellerId = target.club?.id as string;
const free = searchMarket(first, { status: "free", count: 50 }).rows.find(
  ({ id }) => playerMarket(first, id)?.report?.interest === "yes",
);
if (!free) throw new Error("Nobody is free");
const own = first.world.teams[first.teamId as never]?.squad as string[];
const generous = (career: Career, id: string): Terms => {
  const terms = playerMarket(career, id)?.suggestion as Terms;
  return { ...terms, monthlyWage: Math.round(terms.monthlyWage * 1.2) };
};

describe("buying a player", () => {
  const fee = target.value.amount;
  const offer = { personId: target.id, fee };
  const offered = withDeal(done(on("2027-01-10"), "MakeOffer", offer), target.id, { limit: fee });
  const agreed = answered(offered, target.id);
  const talking = done(agreed, "SendTerms", {
    personId: target.id,
    terms: { ...generous(agreed, target.id), signingFee: 500_000 },
  });

  it("holds the money from the offer on, and gives it back when the manager leaves", () => {
    const before = marketSummary(first).finances;
    const during = marketSummary(offered).finances;
    expect(during.reserved.amount).toBe(fee);
    expect(during.freeBudget.amount).toBe(before.freeBudget.amount - fee);
    expect(cashOf(offered, clubId)).toBe(cashOf(first, clubId));
    const left = done(offered, "LeaveDeal", { dealId: dealOf(offered, target.id).id });
    expect(marketSummary(left).finances).toEqual(before);
    expect(dealOf(left, target.id).state).toBe("canceled");
    expect(reasonOf(left, "LeaveDeal", { dealId: dealOf(left, target.id).id })).toBe("dealOver");
  });

  it("does not let two offers spend the same money", () => {
    const money = marketSummary(offered).finances.freeBudget.amount;
    const other = forSale.find(({ id }) => id !== target.id)?.id;
    expect(reasonOf(offered, "MakeOffer", { personId: other, fee: money + 1 })).toBe("overBudget");
    expect(reasonOf(offered, "MakeOffer", { personId: target.id, fee })).toBe("alreadyTalking");
    expect(reasonOf(first, "MakeOffer", { personId: own[0], fee })).toBe("notForSale");
    expect(reasonOf(first, "MakeOffer", { personId: free.id, fee })).toBe("notForSale");
    expect(reasonOf(first, "MakeOffer", { personId: target.id, fee: 0.5 })).toBe("invalidPayload");
  });

  it("moves the player, the money and the contract at once when everybody agrees", () => {
    expect(messageList(agreed)[0]).toMatchObject({
      type: "dealAccepted",
      deal: { name: target.name, club: target.club?.name, amount: { amount: fee } },
    });
    const after = answered(talking, target.id);
    expect(dealOf(after, target.id).state).toBe("completed");
    expect(squadOf(after)).toContain(target.id);
    expect(squadOf(after, sellerId)).not.toContain(target.id);
    const contracts = Object.values(after.world.contracts).filter(
      ({ personId }) => personId === target.id,
    );
    const { terms } = dealOf(after, target.id);
    expect(contracts).toMatchObject([
      { clubId, monthlyWage: { amount: terms?.monthlyWage }, role: terms?.role },
    ]);
    expect(cashOf(after, clubId)).toBe((cashOf(first, clubId) ?? 0) - fee - 500_000);
    expect(cashOf(after, sellerId)).toBe((cashOf(first, sellerId) ?? 0) + fee);
    expect(marketSummary(after).finances.reserved.amount).toBe(0);
    expect(messageList(after)[0]?.type).toBe("playerArrived");
    // And only once.
    const later = days(after, 3);
    expect(cashOf(later, clubId)).toBe(cashOf(after, clubId));
    expect(squadOf(later).filter((id) => id === target.id)).toHaveLength(1);
  });

  it("waits for the window, and keeps the money until then", () => {
    const outside = {
      ...talking,
      ...on("2027-07-10", talking),
      market: talking.market,
    };
    const waiting = answered(withDeal(outside, target.id, { due: at("2027-07-11") }), target.id);
    expect(dealOf(waiting, target.id)).toMatchObject({ state: "window", due: at("2027-07-19") });
    expect(squadOf(waiting)).not.toContain(target.id);
    expect(marketSummary(waiting)).toMatchObject({
      isWindowOpen: false,
      windowDate: at("2027-07-19"),
      finances: { reserved: { amount: fee + 500_000 } },
    });
    expect(reasonOf(waiting, "LeaveDeal", { dealId: dealOf(waiting, target.id).id })).toBe(
      "alreadySettled",
    );
    const arrived = answered(waiting, target.id);
    expect(arrived.clock).toBe(at("2027-07-19"));
    expect(squadOf(arrived)).toContain(target.id);
  });

  it("gets a higher price back at most three times, and then silence for 30 days", () => {
    let career = withDeal(offered, target.id, { limit: 3 * fee });
    for (const round of [1, 2, 3]) {
      career = answered(career, target.id);
      const deal = dealOf(career, target.id);
      expect(deal).toMatchObject({ state: "countered", rounds: round });
      expect(deal.ask).toBeGreaterThanOrEqual(3 * fee * 0.95);
      career = done(career, "MakeOffer", { personId: target.id, fee: fee + round * 100_000 });
    }
    const over = answered(career, target.id);
    expect(dealOf(over, target.id).state).toBe("rejected");
    expect(reasonOf(over, "MakeOffer", offer)).toBe("silent");
    expect(playerMarket(over, target.id)?.isSilent).toBe(true);
    const later = on("2027-03-20", over);
    expect(reasonOf(later, "MakeOffer", offer)).toBeUndefined();
  });

  it("accepts what the club asked, and ends by itself when nobody answers in a week", () => {
    const countered = answered(withDeal(offered, target.id, { limit: 2 * fee }), target.id);
    const ask = dealOf(countered, target.id).ask as number;
    const money = { ...countered.world.clubs[clubId]?.cash, amount: ask * 4 };
    const rich = {
      ...countered,
      world: {
        ...countered.world,
        clubs: {
          ...countered.world.clubs,
          [clubId]: { ...countered.world.clubs[clubId], cash: money },
        },
      },
    } as Career;
    const paid = done(rich, "MakeOffer", { personId: target.id, fee: ask });
    expect(dealOf(paid, target.id).state).toBe("agreed");
    const expired = days(countered, 7);
    expect(dealOf(expired, target.id).state).toBe("expired");
    expect(marketSummary(expired).finances.reserved.amount).toBe(0);
  });

  it("listens to what the player asks for, and the assistant guesses it", () => {
    const suggestion = playerMarket(agreed, target.id)?.suggestion as Terms;
    expect(termsOutlook(agreed, target.id, suggestion)).not.toBe("no");
    expect(termsOutlook(agreed, target.id, generous(agreed, target.id))).toBe("yes");
    const poor = { ...suggestion, monthlyWage: Math.round(suggestion.monthlyWage / 3) };
    expect(termsOutlook(agreed, target.id, poor)).toBe("no");
    const payload = { personId: target.id, terms: poor };
    const asked = answered(done(agreed, "SendTerms", payload), target.id);
    const { state, wantedWage } = dealOf(asked, target.id);
    expect(state).toBe("termsCountered");
    const terms = { ...poor, monthlyWage: wantedWage as number };
    const signed = answered(done(asked, "SendTerms", { ...payload, terms }), target.id);
    expect(dealOf(signed, target.id).state).toBe("completed");
  });

  it("pays the clause without asking the club", () => {
    const clause = playerMarket(first, target.id)?.clause?.amount as number;
    const cash = { amount: clause * 2, currency: "BRL" };
    const clubs = { ...world.clubs, [clubId]: { ...world.clubs[clubId], cash } };
    const rich = { ...on("2027-01-10"), world: { ...world, clubs } } as Career;
    const paid = done(rich, "MakeOffer", { personId: target.id, fee: clause });
    expect(dealOf(paid, target.id).state).toBe("agreed");
  });
});

describe("players without a club", () => {
  it("are signed outside the window, and play from the next day on", () => {
    const career = withEditions({ ...on("2027-03-05"), competitions: [demoCompetition] });
    const payload = { personId: free.id, terms: generous(career, free.id) };
    const signed = answered(done(career, "SendTerms", payload), free.id);
    expect(dealOf(signed, free.id).state).toBe("completed");
    expect(squadOf(signed)).toContain(free.id);
    const edition = signed.editions[0];
    if (!edition) throw new Error("No edition");
    const isOut = (kickoff: number) =>
      unregisteredIn(signed, edition, kickoff as Instant, clubId).has(free.id);
    expect(isOut(signed.clock + 7 * 3_600_000)).toBe(true);
    expect(isOut(signed.clock + 31 * 3_600_000)).toBe(false);
    expect(availableSquad(signed)?.map(({ personId }) => personId)).toContain(free.id);
  });

  it("ask for more than a club that pays them nothing can offer", () => {
    expect(
      reasonOf(first, "SendTerms", { personId: target.id, terms: generous(first, free.id) }),
    ).toBe("clubFirst");
    const terms = { ...generous(first, free.id), monthlyWage: 1e12 };
    expect(reasonOf(first, "SendTerms", { personId: free.id, terms })).toBe("overCeiling");
    expect(reasonOf(first, "SendTerms", { personId: free.id, terms: { ...terms, years: 6 } })).toBe(
      "invalidPayload",
    );
  });

  it("do not fit in a full squad", () => {
    const extra = Array.from({ length: squadLimits.max - own.length }, (_, i) => `X${i}`);
    const team = world.teams[first.teamId as never] as World["teams"][never];
    const teams = {
      ...world.teams,
      [first.teamId as string]: { ...team, squad: [...own, ...extra] },
    };
    const full = { ...first, world: { ...world, teams } } as Career;
    expect(
      reasonOf(full, "SendTerms", { personId: free.id, terms: generous(first, free.id) }),
    ).toBe("squadFull");
  });
});

describe("registration", () => {
  const begun = withEditions({ ...first, competitions: [demoCompetition] });
  const edition = begun.editions[0];
  const [a, b] = edition?.lots ?? [];
  if (!edition || !a || !b) throw new Error("No edition");
  const id = squadOf(begun, a)[0] as Deal["personId"];
  const numbers = { goals: 1, assists: 0, yellows: 2, reds: 0, cautions: 2, ban: 1 };
  const contract = contractsByPerson(world).get(id);
  if (!contract) throw new Error("No contract");

  it("takes goals and suspensions along to another club of the same edition", () => {
    const editions = [{ ...edition, players: { [id]: { clubId: a, played: 3, ...numbers } } }];
    const moved = withPlayer(world, { ...contract, clubId: b }, editions);
    expect(editions[0]?.players[id]).toEqual({
      clubId: b,
      formerClubId: a,
      played: 3,
      ...numbers,
    });
    expect(unregisteredIn({ world: moved, editions }, edition, at("2027-05-01"), b).has(id)).toBe(
      false,
    );
  });

  it("does not let anybody play for three clubs in a season", () => {
    const players = { [id]: { clubId: b, formerClubId: a, played: 5, ...numbers } };
    const editions = [{ ...edition, players }];
    const third = edition.lots[2] as typeof a;
    const moved = withPlayer(world, { ...contract, clubId: third }, editions);
    const day = at("2027-09-01");
    expect(unregisteredIn({ world: moved, editions }, edition, day, third).has(id)).toBe(true);
    const next = { ...edition, season: 2028 };
    expect(unregisteredIn({ world: moved, editions }, next, day, third).has(id)).toBe(false);
  });
});

describe("the manager's own players", () => {
  const sold = own.find((id) => !world.players[id as never]?.positions.goalkeeper) as string;
  const buyer = Object.keys(world.clubs)[3] as Deal["toId"];
  const deal: Deal = {
    id: 800_000,
    kind: "transfer",
    state: "offered",
    personId: sold as Deal["personId"],
    fromId: clubId,
    toId: buyer,
    currency: "BRL",
    fee: 10_000_000,
    ask: null,
    terms: null,
    wantedWage: null,
    rounds: 0,
    limit: 12_000_000,
    mood: 10,
    due: at("2027-01-17"),
    talk: [],
  };
  const receiving = on("2027-01-10", { ...first, market: { ...first.market, deals: [deal] } });

  it("are sold only after the manager accepts", () => {
    expect(dealViews(receiving)).toMatchObject([{ isIncoming: true, isWaiting: true }]);
    const accepted = done(receiving, "AnswerOffer", { dealId: deal.id, ask: null });
    expect(dealOf(accepted, sold).state).toBe("terms");
    const happy = withDeal(accepted, sold, {
      terms: { ...(dealOf(accepted, sold).terms as Terms), monthlyWage: 1e10 },
    });
    const after = answered(happy, sold);
    if (dealOf(after, sold).state === "completed") {
      expect(squadOf(after)).not.toContain(sold);
      expect(after.plan.lineup.starters).not.toContain(sold);
      expect(cashOf(after, clubId)).toBe((cashOf(first, clubId) ?? 0) + deal.fee);
    } else expect(messageList(after)[0]?.type).toBe("playerStays");
  });

  it("leave for the price the manager asks when the other club can pay it, and no more", () => {
    const asking = (ask: number) =>
      answered(done(receiving, "AnswerOffer", { dealId: deal.id, ask }), sold);
    expect(dealOf(asking(11_000_000), sold)).toMatchObject({ state: "terms", fee: 11_000_000 });
    const raised = asking(50_000_000);
    expect(dealOf(raised, sold).state).toBe("offered");
    expect(dealOf(raised, sold).fee).toBeGreaterThan(deal.fee);
    expect(dealOf(raised, sold).fee).toBeLessThanOrEqual(deal.limit);
  });

  it("are not sold by the assistant during a holiday", () => {
    const away = nextDay(receiving, "2027-01-20");
    expect(dealOf(away, sold).state).toBe("rejected");
  });

  it("are marked for the other clubs, and only the ones of the squad", () => {
    const marked = done(first, "MarkPlayer", { personId: sold, mark: "forSale" });
    expect(contractsView(marked).marks).toEqual({ [sold]: "forSale" });
    expect(done(marked, "MarkPlayer", { personId: sold, mark: null }).market.marks).toEqual({});
    expect(reasonOf(first, "MarkPlayer", { personId: target.id, mark: "forSale" })).toBe(
      "notInSquad",
    );
  });

  it("leave at a cost when dismissed, and the lineup forgets them", () => {
    const view = playerMarket(first, sold)?.dismissal;
    const contract = contractsByPerson(world).get(sold);
    const ending = Number(contract?.end.slice(0, 4)) === 2027;
    expect(view).toMatchObject({ months: 12, squad: own.length - 1, problem: null });
    expect(view?.amount.amount).toBe(12 * (contract?.monthlyWage.amount ?? 0));
    expect(ending || view?.months === 12).toBe(true);
    const after = done(first, "DismissPlayer", { personId: sold });
    expect(cashOf(after, clubId)).toBe((cashOf(first, clubId) ?? 0) - (view?.amount.amount ?? 0));
    expect(squadOf(after)).not.toContain(sold);
    expect(playerMarket(after, sold)?.row.club).toBeNull();
    expect(reasonOf(after, "DismissPlayer", { personId: sold })).toBe("notInSquad");
  });

  it("cannot be fewer than 18, or without two goalkeepers", () => {
    expect(squadProblem(world, clubId, own.slice(0, own.length - 17))).toBe("squadTooSmall");
    const keepers = own.filter((id) => world.players[id as never]?.positions.goalkeeper);
    expect(squadProblem(world, clubId, keepers.slice(1))).toBe("tooFewGoalkeepers");
    expect(squadProblem(world, clubId, [sold])).toBeUndefined();
  });

  it("renew from the end of the contract, once, and for no more than five years from now", () => {
    const before = contractsByPerson(world).get(sold);
    const terms = { ...generous(first, sold), years: 5 };
    const renewed = answered(done(first, "SendTerms", { personId: sold, terms }), sold);
    expect(dealOf(renewed, sold).state).toBe("completed");
    const after = contractsByPerson(renewed.world).get(sold);
    expect(after).toMatchObject({ id: before?.id, start: before?.start, end: "2031-12-31" });
    expect(Object.keys(renewed.world.contracts)).toHaveLength(Object.keys(world.contracts).length);
    expect(payrollOf(renewed.world, clubId) - payrollOf(world, clubId)).toBe(
      terms.monthlyWage - (before?.monthlyWage.amount ?? 0),
    );
  });
});

describe("the end of the year", () => {
  const ending = Object.values(world.contracts)
    .filter((contract) => contract.clubId === clubId && contract.end === "2027-12-31")
    .map(({ personId }) => personId);
  const december = (career: Career): Career => ({
    ...career,
    clock: at("2027-12-30"),
    queue: [{ id: 900_000, at: at("2027-12-31"), type: "contractsRenewed" }],
  });

  it("takes away whoever the manager did not renew", () => {
    const watching = done(first, "WatchPlayer", { personId: target.id, watched: true });
    const after = nextDay(december(watching));
    expect(ending.length).toBeGreaterThan(0);
    expect(squadOf(after).filter((id) => ending.includes(id as never))).toEqual([]);
    const message = after.messages.find(({ type }) => type === "contractsEnded");
    expect(message?.personIds.toSorted()).toEqual(ending.toSorted());
    expect(messageView(after, message?.id ?? 0)?.players).toHaveLength(ending.length);
    expect(Object.values(after.world.contracts).every(({ end }) => end > "2027-12-31")).toBe(true);
  });

  it("keeps them when the assistant renews, or on holiday", () => {
    const delegated = done(first, "DelegateRenewals", { on: true });
    for (const after of [nextDay(december(delegated)), nextDay(december(first), "2028-01-10")]) {
      expect(squadOf(after)).toEqual(own);
      expect(after.messages.map(({ type }) => type)).toContain("contractsRenewed");
    }
  });
});

describe("searching", () => {
  it("filters, sorts and counts without the manager's own players", () => {
    const all = searchMarket(first, { count: 30 });
    expect(all.rows).toHaveLength(30);
    expect(all.total).toBe(Object.keys(world.players).length - own.length);
    const keepers = searchMarket(first, {
      position: "goalkeeper",
      maxAge: 22,
      maxValue: 50_000_000,
      sort: "dearest",
      count: 500,
    }).rows;
    expect(keepers.length).toBeGreaterThan(5);
    for (const [index, row] of keepers.entries()) {
      expect(row.position).toBe("goalkeeper");
      expect(row.birthDate >= "2004-01-01").toBe(true);
      expect(row.value.amount).toBeLessThanOrEqual(50_000_000);
      if (index > 0) expect(row.birthDate).not.toBe("");
    }
    const unattached = searchMarket(first, { status: "free", count: 500 });
    expect(unattached.total).toBe(200);
    expect(unattached.rows.every(({ club, end }) => !club && !end)).toBe(true);
    const named = searchMarket(first, { text: target.name.toUpperCase(), count: 5 }).rows;
    expect(named.map(({ id }) => id)).toContain(target.id);
  });

  it("never gives the exact potential, limit or mood", () => {
    const offered = done(first, "MakeOffer", { personId: target.id, fee: target.value.amount });
    const text = JSON.stringify([
      searchMarket(offered, { count: 30 }),
      dealViews(offered),
      playerMarket(offered, target.id),
    ]);
    for (const secret of ["potential", 'limit"', "mood", "ability", "hidden"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("follows a player and forgets them", () => {
    const watching = done(first, "WatchPlayer", { personId: target.id, watched: true });
    expect(watchedRows(watching).map(({ id }) => id)).toEqual([target.id]);
    const payload = { personId: target.id, watched: false };
    expect(watchedRows(done(watching, "WatchPlayer", payload))).toEqual([]);
  });
});

describe("years of market", () => {
  const until = (career: Career, day: string, reload = false) => {
    let next = career;
    for (let count = 0; next.clock < at(day); count++) {
      next = nextDay(next, day);
      if (reload && count % 40 === 0) next = careerSchema.parse(JSON.parse(JSON.stringify(next)));
    }
    return next;
  };
  // A holiday is never longer than a year.
  const after = [2028, 2029, 2030, 2031, 2032].reduce(
    (career, year) => until(career, `${year}-01-01`),
    first,
  );

  it("keeps every squad playable, and every player in one club with one contract", () => {
    const squads = Object.values(after.world.teams);
    const ids = squads.flatMap(({ squad }) => squad);
    expect(new Set(ids).size).toBe(ids.length);
    expect(
      Object.values(after.world.contracts)
        .map(({ personId }) => personId)
        .sort(),
    ).toEqual(ids.toSorted());
    for (const { squad, clubId } of squads) {
      expect(squad.length).toBeGreaterThanOrEqual(squadLimits.min);
      expect(squad.length).toBeLessThanOrEqual(squadLimits.max);
      expect(squadProblem(after.world, clubId, [])).toBeUndefined();
      expect(
        squad.filter((id) => after.world.players[id]?.positions.goalkeeper).length,
      ).toBeGreaterThan(1);
      expect(after.world.clubs[clubId]?.cash.amount).toBeGreaterThanOrEqual(0);
    }
  });

  it("is the same when it is saved and opened again", () => {
    const plain = until(first, "2027-08-10");
    expect(JSON.stringify(until(first, "2027-08-10", true))).toBe(JSON.stringify(plain));
  });
});
