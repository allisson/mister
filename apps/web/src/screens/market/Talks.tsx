import { calendarDateSchema, contractEnd, squadRoleSchema, type Terms } from "@mister/core";
import type { PlayerMarket } from "@mister/simulation";
import { Button, Panel, SelectField, useMarketText } from "@mister/ui";
import { type ReactNode, useState } from "react";
import { useParams } from "react-router";
import { calendarDate, shortMoney, shortName } from "../../format";
import { useAnswer, useCareer } from "../../game/GameProvider";
import { Loading, NotFound, Screen, Section, useToday } from "../shared";
import { MoneyField, Notice, PlayerHeading, reais, Sums, useMarketAction } from "./parts";
import { contractsPath, dealPath, dealsPath } from "./paths";

/** Reads the player of the address, and shows the screen only with one. */
function WithPlayer({ children }: { children: (player: PlayerMarket) => ReactNode }) {
  const { id = "" } = useParams();
  const player = useAnswer((game) => game.marketPlayer(id), id);
  if (player === undefined) return <Loading />;
  return player ? children(player) : <NotFound />;
}

export const Offer = () => <WithPlayer>{(player) => <OfferForm market={player} />}</WithPlayer>;

/** Money to the club of the player. */
function OfferForm({ market }: { market: PlayerMarket }) {
  const tm = useMarketText();
  const { readOnly } = useCareer();
  const act = useMarketAction();
  const { row, deal, clause, finances } = market;
  const step = 1000;
  const [fee, setFee] = useState(() => {
    const first = deal?.ask ? (deal.fee.amount + deal.ask.amount) / 2 : 0.8 * row.value.amount;
    return Math.max(step, Math.round(first / 100 / step) * step);
  });
  const left = finances.freeBudget.amount - fee * 100;
  const canOffer = !market.isOwn && row.club && (!deal || deal.state === "countered");
  return (
    <Screen
      title={tm("offer.title")}
      back={
        deal
          ? { to: dealPath(deal.id), label: tm("tab.deals") }
          : { to: `/jogadores/${row.id}`, label: row.name }
      }
      heading={<PlayerHeading player={row} />}
    >
      <h2 className="text-xl font-bold">{tm("offer.title")}</h2>
      {market.isSilent && <p>{tm("player.silent")}</p>}
      <div className="flex max-w-xl flex-col gap-4">
        <MoneyField
          label={tm("offer.fee")}
          hint={tm("offer.feeHint", { value: shortMoney(row.value) })}
          value={fee}
          min={1}
          onChange={setFee}
        />
        <Sums
          items={[
            [tm("offer.budget"), shortMoney(finances.freeBudget)],
            [tm("offer.holds"), shortMoney(reais(fee))],
            [tm("offer.left"), shortMoney({ ...finances.freeBudget, amount: left })],
          ]}
        />
        {left < 0 && (
          <Notice look="warning" title={tm("offer.over")}>
            {tm("offer.overBody", { value: shortMoney({ ...finances.freeBudget, amount: -left }) })}
          </Notice>
        )}
        <p className="text-sm text-muted">
          {tm("offer.about")} {clause && tm("offer.clause", { value: shortMoney(clause) })}
        </p>
        <Button
          disabled={left < 0 || readOnly || !canOffer || market.isSilent}
          onClick={() =>
            act(
              "MakeOffer",
              { personId: row.id, fee: fee * 100 },
              {
                message: tm("offer.sent"),
                next: dealsPath,
              },
            )
          }
        >
          {tm("offer.send")}
        </Button>
      </div>
    </Screen>
  );
}

export const ContractTerms = () => (
  <WithPlayer>
    {(player) =>
      player.suggestion ? (
        <TermsForm market={player} suggestion={player.suggestion} />
      ) : (
        <OfferForm market={player} />
      )
    }
  </WithPlayer>
);

/** Wage and length to the player: of an agreed transfer, without a club, or to stay. */
function TermsForm({ market, suggestion }: { market: PlayerMarket; suggestion: Terms }) {
  const tm = useMarketText();
  const { today } = useToday();
  const { readOnly } = useCareer();
  const act = useMarketAction();
  const { row, deal, finances, isOwn, likelyRole } = market;
  const own = deal && !deal.isIncoming ? deal : null;
  const asked = own?.wantedWage ?? null;
  const [terms, setTerms] = useState<Terms>(() => ({
    ...(own?.terms ?? suggestion),
    ...(asked && { monthlyWage: asked.amount }),
  }));
  const outlook = useAnswer((game) => game.outlook(row.id, terms), JSON.stringify(terms));
  const change = (next: Partial<Terms>) => setTerms({ ...terms, ...next });
  const kind = isOwn ? "renewal" : row.club ? "transfer" : "free";

  const currency = finances.cash.currency;
  const money = (amount: number) => shortMoney({ amount, currency });
  const date = calendarDateSchema.parse(today);
  const endOf = (years: number) =>
    calendarDate(contractEnd(date, years, isOwn ? (row.end ?? undefined) : undefined));
  // Lengths that end on the same day say the same.
  const years = [1, 2, 3, 4, 5].filter(
    (count, index, all) => index === 0 || endOf(count) !== endOf(all[index - 1] as number),
  );
  const raise = terms.monthlyWage - (isOwn ? row.wage.amount : 0);
  const missingWages = Math.max(0, raise) - finances.freeWages.amount;
  const missingMoney = (own?.fee.amount ?? 0) + terms.signingFee - finances.freeBudget.amount;
  const isOver = (raise > 0 && missingWages > 0) || missingMoney > 0;
  const canSend = !own || own.state === "agreed" || own.state === "termsCountered";
  const isLeaving = deal?.isIncoming && deal.state === "window";

  return (
    <Screen
      title={tm(`terms.${kind}`)}
      back={
        own
          ? { to: dealPath(own.id), label: tm("tab.deals") }
          : { to: `/jogadores/${row.id}`, label: row.name }
      }
      heading={<PlayerHeading player={row} />}
    >
      <h2 className="text-xl font-bold">{tm(`terms.${kind}`)}</h2>
      <p>
        {kind === "renewal"
          ? tm("terms.renewalBody", {
              date: row.end ? calendarDate(row.end) : "",
              value: shortMoney(row.wage),
            })
          : kind === "free"
            ? tm("terms.freeBody")
            : tm("terms.transferBody", {
                club: row.club ? shortName(row.club.name) : "",
                value: own ? shortMoney(own.fee) : "",
              })}
      </p>
      <div className="grid items-start gap-5 md:grid-cols-2 md:gap-8">
        <Section title={tm("terms.wants")}>
          <Panel className="px-4 py-3">
            <ul className="flex list-disc flex-col gap-1.5 pl-4">
              <li>
                {asked
                  ? tm("terms.askedWage", { value: shortMoney(asked) })
                  : tm("terms.wantsWage", { value: money(suggestion.monthlyWage) })}
              </li>
              <li>{tm("terms.wantsRole", { role: tm(`role.${likelyRole}`).toLowerCase() })}</li>
            </ul>
          </Panel>
        </Section>
        <div className="flex min-w-0 flex-col gap-4">
          <MoneyField
            label={tm("terms.wage")}
            value={Math.round(terms.monthlyWage / 100)}
            min={1}
            onChange={(value) => change({ monthlyWage: value * 100 })}
          />
          <Choice
            label={tm("terms.years")}
            value={String(terms.years)}
            onChange={(value) => change({ years: Number(value) })}
            options={years.map((count) => [
              String(count),
              tm("terms.year", { count, date: endOf(count) }),
            ])}
          />
          <Choice
            label={tm("role.label")}
            value={terms.role}
            onChange={(value) => change({ role: squadRoleSchema.parse(value) })}
            options={squadRoleSchema.options.toReversed().map((role) => [role, tm(`role.${role}`)])}
          />
          <MoneyField
            label={tm("terms.signingFee")}
            hint={tm("terms.signingHint")}
            value={Math.round(terms.signingFee / 100)}
            onChange={(value) => change({ signingFee: value * 100 })}
          />
          <MoneyField
            label={tm("terms.clause")}
            hint={tm("terms.clauseHint")}
            value={Math.round(terms.releaseClause / 100)}
            min={1}
            onChange={(value) => change({ releaseClause: value * 100 })}
          />
          <Sums
            items={[
              [tm("freeWages"), tm("perMonth", { value: shortMoney(finances.freeWages) })],
              [
                tm(isOwn ? "terms.raise" : "terms.thisWage"),
                tm("perMonth", { value: money(raise) }),
              ],
              [tm("freeBudget"), shortMoney(finances.freeBudget)],
            ]}
          />
          {outlook && (
            <Notice
              look={outlook === "yes" ? "info" : "warning"}
              title={tm(
                outlook === "yes"
                  ? "terms.outlookYes"
                  : outlook === "doubt"
                    ? "terms.outlookDoubt"
                    : "terms.outlookNo",
              )}
            >
              {tm("terms.outlookBody")}
            </Notice>
          )}
          {raise > 0 && missingWages > 0 && (
            <Notice look="warning" title={tm("terms.overWages")}>
              {tm("terms.overWagesBody", { value: money(missingWages) })}
            </Notice>
          )}
          {missingMoney > 0 && (
            <Notice look="warning" title={tm("terms.overBudget")}>
              {tm("terms.overBudgetBody", { value: money(missingMoney) })}
            </Notice>
          )}
          {market.isSilent && <p>{tm("player.silent")}</p>}
          <Button
            disabled={isOver || readOnly || !canSend || isLeaving || market.isSilent}
            onClick={() =>
              act(
                "SendTerms",
                { personId: row.id, terms },
                {
                  message: tm("terms.sent"),
                  next: isOwn ? contractsPath : dealsPath,
                },
              )
            }
          >
            {tm("terms.send")}
          </Button>
        </div>
      </div>
    </Screen>
  );
}

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="font-semibold">
        {label}
      </span>
      <SelectField
        label={label}
        className="min-h-12"
        value={value}
        onChange={({ target }) => onChange(target.value)}
      >
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </SelectField>
    </div>
  );
}

export const Dismiss = () => <WithPlayer>{(player) => <DismissForm market={player} />}</WithPlayer>;

function DismissForm({ market }: { market: PlayerMarket }) {
  const tm = useMarketText();
  const { readOnly } = useCareer();
  const act = useMarketAction();
  const { row, dismissal, finances } = market;
  if (!dismissal) return <NotFound />;
  const { months, amount, squad, problem } = dismissal;
  const after = { ...finances.cash, amount: finances.cash.amount - amount.amount };
  return (
    <Screen
      title={tm("dismiss.title")}
      back={{ to: `/jogadores/${row.id}`, label: row.name }}
      heading={<PlayerHeading player={row} />}
    >
      <div className="flex max-w-xl flex-col gap-4">
        <h2 className="text-xl font-bold">{tm("dismiss.title")}</h2>
        <p>{tm("dismiss.body")}</p>
        <Sums
          items={[
            [
              tm("dismiss.wages"),
              tm("dismiss.wagesValue", { count: months, value: shortMoney(row.wage) }),
            ],
            [tm("dismiss.now"), shortMoney(amount)],
            [tm("dismiss.after"), shortMoney(after)],
          ]}
        />
        <p className="text-sm text-muted">{tm("dismiss.rule", { count: squad })}</p>
        {problem && <p role="alert">{tm(`error.${problem}`)}</p>}
        <Button
          look="danger"
          disabled={readOnly || problem !== null}
          onClick={() =>
            act(
              "DismissPlayer",
              { personId: row.id },
              {
                message: tm("dismiss.done", { name: row.name }),
                next: contractsPath,
              },
            )
          }
        >
          {tm("dismiss.action")}
        </Button>
      </div>
    </Screen>
  );
}
