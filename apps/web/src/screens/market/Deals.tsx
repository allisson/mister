import type { DealView } from "@mister/simulation";
import { Button, buttonClass, Facts, List, Panel, useMarketText, useTranslation } from "@mister/ui";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { calendarDate, shortMoney, shortName } from "../../format";
import { useAnswer, useCareer } from "../../game/GameProvider";
import { ClubCrest, Loading, PlayerFace, RowLink, Screen, Section, useToday } from "../shared";
import {
  MarketScreen,
  MoneyField,
  Notice,
  PlayerHeading,
  Sums,
  useDay,
  useDealText,
  useMarketAction,
} from "./parts";
import { dealPath, dealsPath, offerPath, termsPath } from "./paths";

function DealRows({ deals }: { deals: DealView[] }) {
  const textOf = useDealText();
  return (
    <List>
      {deals.map((deal) => {
        const { player, club, fee } = deal;
        const { kind, tag, when } = textOf(deal);
        return (
          <li key={deal.id}>
            <Link to={dealPath(deal.id)} className="flex min-h-11 items-center gap-3 py-2.5">
              <PlayerFace player={player} club={player.club} />
              <span className="flex min-w-0 flex-1 flex-col gap-x-3 min-[30rem]:flex-row min-[30rem]:items-center">
                <span className="min-w-0 flex-1">
                  <span className="block font-bold wrap-anywhere">{player.name}</span>
                  <span className="block text-sm text-muted">
                    {[kind, club && shortName(club.name)].filter(Boolean).join(" · ")}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    {tag}
                    <span className="text-sm text-muted">{when}</span>
                  </span>
                </span>
                {fee.amount > 0 && (
                  <span className="shrink-0 font-bold tabular-nums">{shortMoney(fee)}</span>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </List>
  );
}

export function Deals() {
  const tm = useMarketText();
  const deals = useAnswer((game) => game.deals());
  const market = useAnswer((game) => game.market());
  if (!deals || !market) return <MarketScreen>{<Loading />}</MarketScreen>;
  const open = deals.filter(({ isOpen }) => isOpen);
  const incoming = open.filter(({ isIncoming }) => isIncoming);
  const outgoing = open.filter(({ isIncoming }) => !isIncoming);
  const closed = deals.filter(({ isOpen }) => !isOpen);
  const { budget, reserved, freeBudget, payroll, ceiling } = market.finances;
  const monthly = (value: typeof payroll) => tm("perMonth", { value: shortMoney(value) });
  return (
    <MarketScreen>
      <div className="grid gap-5 md:grid-cols-2 md:gap-8">
        <div className="flex min-w-0 flex-col gap-5">
          <Section title={tm("deals.incoming")}>
            {incoming.length > 0 ? (
              <DealRows deals={incoming} />
            ) : (
              <p className="text-muted">{tm("deals.noIncoming")}</p>
            )}
          </Section>
          <Section title={tm("deals.outgoing")}>
            {outgoing.length > 0 ? (
              <DealRows deals={outgoing} />
            ) : (
              <p className="text-muted">{tm("deals.noOutgoing")}</p>
            )}
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Section title={tm("deals.money")}>
            <Sums
              items={[
                [tm("deals.budget"), shortMoney(budget)],
                [
                  tm("deals.reserved"),
                  shortMoney({ ...reserved, amount: reserved.amount && -reserved.amount }),
                ],
                [tm("freeBudget"), shortMoney(freeBudget)],
                [tm("deals.payroll"), monthly(payroll)],
                [tm("deals.ceiling"), monthly(ceiling)],
              ]}
            />
          </Section>
          {closed.length > 0 && (
            <Section title={tm("deals.closed")}>
              <DealRows deals={closed.slice(0, 20)} />
            </Section>
          )}
        </div>
      </div>
    </MarketScreen>
  );
}

/** What each side said, oldest first. */
function Talk({ deal }: { deal: DealView }) {
  const tm = useMarketText();
  const day = useDay();
  const { isIncoming, talk, club, player, fee } = deal;
  if (talk.length === 0) return null;
  const other = club ? shortName(club.name) : player.name;
  return (
    <Section title={tm("deal.talk")}>
      <ol className="flex flex-col gap-2">
        {talk.map(({ at, by, about, amount }, index) => {
          const isOwn = by === (isIncoming ? "seller" : "buyer");
          const value = shortMoney({ amount, currency: fee.currency });
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the talk only grows at its end
              key={index}
              className={`max-w-[85%] rounded-xl px-3.5 py-2 ${isOwn ? "self-end bg-info" : "self-start border border-soft bg-surface"}`}
            >
              <span className="block text-sm text-muted">
                {day(at)} · {isOwn ? tm("deal.you") : by === "player" ? player.name : other}
              </span>
              {by === "player"
                ? tm("deal.playerWage", { value })
                : by === "seller"
                  ? tm("deal.sellerFee", { value })
                  : tm(about === "fee" ? "deal.buyerFee" : "deal.buyerWage", { value })}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

export function Deal() {
  const tm = useMarketText();
  const id = Number(useParams().id);
  const textOf = useDealText();
  const deals = useAnswer((game) => game.deals());
  if (!deals) return <Loading />;
  const back = { to: dealsPath, label: tm("tab.deals") };
  const deal = deals.find((deal) => deal.id === id);
  if (!deal) {
    return (
      <Screen title={tm("tab.deals")} back={back}>
        <p className="text-muted">{tm("deal.gone")}</p>
      </Screen>
    );
  }
  const { tag, when } = textOf(deal);
  return (
    <Screen
      title={deal.player.name}
      back={back}
      heading={
        <Link to={`/jogadores/${deal.player.id}`}>
          <PlayerHeading player={deal.player} />
        </Link>
      }
    >
      <p className="flex flex-wrap items-center gap-2">
        {tag}
        <span className="text-muted">{when}</span>
      </p>
      {deal.isIncoming ? <Incoming deal={deal} /> : <Outgoing deal={deal} />}
    </Screen>
  );
}

function Waiting({ deal }: { deal: DealView }) {
  const tm = useMarketText();
  const day = useDay();
  const { state, isOpen, isIncoming, due } = deal;
  return (
    <p>
      {!isOpen
        ? tm("deal.closed")
        : state === "window"
          ? tm("deal.waitWindow", { date: day(due) })
          : state === "terms"
            ? tm(isIncoming ? "deal.waitSale" : "deal.waitPlayer")
            : tm(isIncoming ? "deal.waitAsk" : "deal.waitClub")}
    </p>
  );
}

/** A purchase, a free player or a renewal, which the manager started. */
function Outgoing({ deal }: { deal: DealView }) {
  const tm = useMarketText();
  const { readOnly } = useCareer();
  const act = useMarketAction();
  const market = useAnswer((game) => game.market());
  const { id, player, state, ask, fee, rounds, roundLimit, isOpen, isWaiting } = deal;
  if (!market) return <Loading />;
  const missing = ask ? ask.amount - fee.amount - market.finances.freeBudget.amount : 0;
  return (
    <div className="grid gap-5 md:grid-cols-2 md:gap-8">
      <Talk deal={deal} />
      <div className="flex min-w-0 flex-col gap-4">
        {!isWaiting && <Waiting deal={deal} />}
        {isOpen && state !== "window" && !readOnly && (
          <Section title={tm("deal.answer")}>
            <div className="flex flex-col gap-2.5">
              {state === "countered" && ask && (
                <>
                  <Button
                    disabled={missing > 0}
                    onClick={() =>
                      act(
                        "MakeOffer",
                        { personId: player.id, fee: ask.amount },
                        {
                          next: termsPath(player.id),
                        },
                      )
                    }
                  >
                    {tm("deal.accept", { value: shortMoney(ask) })}
                  </Button>
                  <Link to={offerPath(player.id)} className={buttonClass("line")}>
                    {tm("deal.counter")}
                  </Link>
                </>
              )}
              {(state === "agreed" || state === "termsCountered") && (
                <Link to={termsPath(player.id)} className={buttonClass()}>
                  {tm(deal.kind === "renewal" ? "terms.renewal" : "deal.termsNext")}
                </Link>
              )}
              <Button
                look="danger"
                onClick={() =>
                  act("LeaveDeal", { dealId: id }, { message: tm("deal.left"), next: dealsPath })
                }
              >
                {tm("deal.leave")}
              </Button>
            </div>
          </Section>
        )}
        {isWaiting && missing > 0 && (
          <Notice look="warning" title={tm("offer.over")}>
            {tm("offer.overBody", { value: shortMoney({ ...fee, amount: missing }) })}
          </Notice>
        )}
        {rounds > 0 && isWaiting && (
          <p className="text-sm text-muted">
            {tm("deal.round", { round: rounds, limit: roundLimit })}
          </p>
        )}
      </div>
    </div>
  );
}

/** Another club wants a player of the manager. */
function Incoming({ deal }: { deal: DealView }) {
  const { t } = useTranslation();
  const tm = useMarketText();
  const { readOnly } = useCareer();
  const { today } = useToday();
  const act = useMarketAction();
  const { id, player, club, clubDivision, fee, isWaiting, rounds, roundLimit } = deal;
  const market = useAnswer((game) => game.marketPlayer(player.id), player.id);
  const [asked, setAsked] = useState<number>();
  if (!market) return <Loading />;
  const ask = asked ?? Math.round((Math.max(fee.amount, player.value.amount) * 1.3) / 1e6) * 1e4;
  const isEnding = player.end?.slice(0, 4) === today.slice(0, 4);
  return (
    <>
      {club && (
        <Panel className="flex items-center gap-3.5 px-4 py-3">
          <ClubCrest club={club} className="h-12" />
          <div className="min-w-0">
            <p className="font-bold wrap-anywhere">{club.name}</p>
            {clubDivision && <p className="text-sm text-muted">{clubDivision}</p>}
            <p>{tm("deal.offers", { value: shortMoney(fee) })}</p>
          </div>
        </Panel>
      )}
      <div className="grid gap-5 md:grid-cols-2 md:gap-8">
        <div className="flex min-w-0 flex-col gap-4">
          <Section title={tm("deal.before")}>
            <Facts
              items={[
                [tm("player.value"), shortMoney(player.value)],
                [tm("player.end"), player.end ? calendarDate(player.end) : "—"],
                [tm("player.clause"), market.clause ? shortMoney(market.clause) : "—"],
                [
                  tm("deal.others", { position: t(`positionShort.${player.position}`) }),
                  market.others,
                ],
              ]}
            />
          </Section>
          {isEnding && (
            <Notice look="warning" title={tm("deal.endingTitle")}>
              {tm("deal.ending")}
            </Notice>
          )}
          <Talk deal={deal} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {!isWaiting || readOnly ? (
            <Waiting deal={deal} />
          ) : (
            <Section title={tm("deal.answer")}>
              <div className="flex flex-col gap-2.5">
                <Button
                  onClick={() =>
                    act(
                      "AnswerOffer",
                      { dealId: id, ask: null },
                      {
                        message: tm("deal.accepted"),
                        next: dealsPath,
                      },
                    )
                  }
                >
                  {tm("deal.accept", { value: shortMoney(fee) })}
                </Button>
                <Button
                  look="danger"
                  onClick={() =>
                    act(
                      "LeaveDeal",
                      { dealId: id },
                      {
                        message: tm("deal.refused"),
                        next: dealsPath,
                      },
                    )
                  }
                >
                  {tm("deal.refuse")}
                </Button>
                <div className="mt-2 flex flex-col gap-2.5">
                  <MoneyField label={tm("deal.ask")} value={ask} onChange={setAsked} />
                  <Button
                    look="line"
                    disabled={ask * 100 <= fee.amount}
                    onClick={() =>
                      act(
                        "AnswerOffer",
                        { dealId: id, ask: ask * 100 },
                        {
                          message: tm("deal.asked"),
                          next: dealsPath,
                        },
                      )
                    }
                  >
                    {tm("deal.askSend")}
                  </Button>
                </div>
                {rounds > 0 && (
                  <p className="text-sm text-muted">
                    {tm("deal.round", { round: rounds, limit: roundLimit })}
                  </p>
                )}
              </div>
            </Section>
          )}
        </div>
      </div>
    </>
  );
}

/** On Home, only when something waits for the manager. */
export function MarketNews() {
  const tm = useMarketText();
  const { today } = useToday();
  const { club } = useCareer();
  const deals = useAnswer((game) => game.deals());
  const contracts = useAnswer((game) => game.contracts());
  const view = useAnswer((game) => game.club(club?.id ?? ""), club?.id);
  const waiting = deals?.filter(({ isWaiting }) => isWaiting) ?? [];
  const year = today.slice(0, 4);
  const ending =
    contracts && !contracts.assistantRenews
      ? (view?.squad.filter(({ contract }) => contract?.end.startsWith(year)).length ?? 0)
      : 0;
  // Until the first warning there is half a year to decide, so they do not ask for attention.
  const isLate = today.slice(5) >= "07-01" && ending > 0;
  if (waiting.length === 0 && !isLate) return null;
  const textOf = ({ state, isIncoming, club, player, fee, ask, wantedWage }: DealView) => {
    const names = { club: club ? shortName(club.name) : "", name: player.name };
    if (isIncoming) {
      return [tm("home.offerFor", names), [names.club, shortMoney(fee)].join(" · ")] as const;
    }
    if (state === "countered" && ask) {
      const wants = { ...names, value: shortMoney(ask) };
      return [tm("home.answered", names), tm("home.wants", wants)] as const;
    }
    if (state === "agreed") return [tm("home.agreed", names), tm("home.settle", names)] as const;
    const value = wantedWage ? shortMoney(wantedWage) : "";
    return [tm("home.wantsMore", names), tm("home.wage", { value })] as const;
  };
  return (
    <Section
      title={tm("title")}
      action={
        <Link to={dealsPath} className={`-my-2 ${buttonClass("text", "sm")}`}>
          {tm("home.see")}
        </Link>
      }
    >
      <List>
        {waiting.map((deal) => {
          const [title, detail] = textOf(deal);
          return (
            <li key={deal.id}>
              <RowLink
                to={dealPath(deal.id)}
                icon={<PlayerFace player={deal.player} club={deal.player.club} />}
                title={title}
                detail={detail}
              />
            </li>
          );
        })}
        {isLate && (
          <li>
            <RowLink
              to="/contratos"
              title={tm("home.ending", { count: ending })}
              detail={tm("home.endingDetail")}
            />
          </li>
        )}
      </List>
    </Section>
  );
}
