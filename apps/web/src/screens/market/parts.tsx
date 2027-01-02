import type { Money } from "@mister/core";
import type { DealView, MarketRow } from "@mister/simulation";
import { Button, Icon, Panel, useMarketText, useTranslation } from "@mister/ui";
import { type ReactNode, useId, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router";
import { calendarDate, number, shortDate, shortMoney, shortName } from "../../format";
import { useAnswer, useCareer, useGame } from "../../game/GameProvider";
import { PlayerFace, Screen, Tag, useToday } from "../shared";
import { dealsPath, marketPath, watchedPath } from "./paths";

/** 14 jul, in the zone of the career. */
export function useDay() {
  const { timeZone } = useCareer();
  return (at: number) => shortDate(at, timeZone).replace(/ \d+$/, "");
}

const errors = [
  "noTeam",
  "notForSale",
  "alreadyTalking",
  "silent",
  "overBudget",
  "overCeiling",
  "squadFull",
  "clubFirst",
  "leaving",
  "playerNotFound",
  "dealOver",
  "alreadySettled",
  "notInSquad",
  "squadTooSmall",
  "tooFewGoalkeepers",
  "noCash",
] as const;

/** Sends a command of the market and says what came of it. `next` is the screen to go to. */
export function useMarketAction() {
  const tm = useMarketText();
  const { send, attempt, refresh, say } = useGame();
  const navigate = useNavigate();
  return async (type: string, payload: unknown, done?: { message?: string; next?: string }) => {
    const response = await attempt(() => send(type, payload));
    if (!response) return;
    if (response.status === "rejected") {
      const reason = errors.find((known) => known === response.error.reason) ?? "other";
      say(tm(`error.${reason}`));
      return;
    }
    await refresh();
    if (done?.message) say(done.message, done.next);
    if (done?.next) navigate(done.next);
  };
}

/** Three numbers across the top of a screen. */
export function Numbers({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid grid-cols-3 divide-x divide-soft rounded-xl border border-soft bg-surface py-2.5">
      {items.map(([name, value]) => (
        <div key={name} className="flex min-w-0 flex-col-reverse justify-end px-1 text-center">
          <dt className="text-sm text-muted">{name}</dt>
          <dd className="text-[0.9375rem] font-bold tabular-nums wrap-anywhere min-[30rem]:text-base">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What the three lists of the market have in common. */
export function MarketScreen({ children }: { children: ReactNode }) {
  const tm = useMarketText();
  const day = useDay();
  const market = useAnswer((game) => game.market());
  const tabs = [
    ["search", marketPath],
    ["watched", watchedPath],
    ["deals", dealsPath],
  ] as const;
  return (
    <Screen title={tm("title")}>
      <nav aria-label={tm("title")} className="flex border-b border-line">
        {tabs.map(([key, to]) => (
          <NavLink
            key={key}
            to={to}
            end
            className="-mb-px flex min-h-11 min-w-0 flex-1 items-center justify-center border-b-4 border-transparent px-1 text-center text-[0.9375rem] font-semibold text-muted aria-[current=page]:border-accent aria-[current=page]:text-ink md:flex-none md:px-5"
          >
            {tm(`tab.${key}`)}
          </NavLink>
        ))}
      </nav>
      {market && (
        <Numbers
          items={[
            [tm(market.isWindowOpen ? "windowCloses" : "windowOpens"), day(market.windowDate)],
            [tm("freeBudget"), shortMoney(market.finances.freeBudget)],
            [tm("freeWages"), shortMoney(market.finances.freeWages)],
          ]}
        />
      )}
      {children}
    </Screen>
  );
}

export function WatchButton({
  id,
  name,
  isWatched,
}: {
  id: string;
  name: string;
  isWatched: boolean;
}) {
  const tm = useMarketText();
  const { readOnly } = useCareer();
  const act = useMarketAction();
  return (
    <button
      type="button"
      aria-pressed={isWatched}
      aria-label={tm("watchName", { name })}
      disabled={readOnly}
      onClick={() => act("WatchPlayer", { personId: id, watched: !isWatched })}
      className="-mr-2.5 flex size-11 shrink-0 cursor-pointer items-center justify-center text-muted aria-pressed:text-accent"
    >
      <Icon name="star" className={`size-6 ${isWatched ? "[&_path]:fill-current" : ""}`} />
    </button>
  );
}

/** A player that is looked for, with the price. */
export function PlayerLine({ player }: { player: MarketRow }) {
  const { t } = useTranslation();
  const tm = useMarketText();
  const { age } = useToday();
  const { club, division, end } = player;
  return (
    <div className="flex items-center gap-2">
      <Link
        to={`/jogadores/${player.id}`}
        className="flex min-w-0 flex-1 items-center gap-3 py-2.5"
      >
        <PlayerFace player={player} club={club} />
        <span className="flex min-w-0 flex-1 flex-col min-[30rem]:flex-row min-[30rem]:items-center min-[30rem]:gap-3">
          <span className="min-w-0 flex-1">
            <span className="block font-bold wrap-anywhere">{player.name}</span>
            <span className="block text-sm text-muted">
              {[
                t(`positionShort.${player.position}`),
                t("unit.years", { count: age(player) }),
                [club ? shortName(club.name) : tm("noClub"), division].filter(Boolean).join(", "),
              ].join(" · ")}
            </span>
            {player.isForSale && <span className="text-sm font-bold">{tm("filter.forSale")}</span>}
          </span>
          <span className="hidden w-24 text-right text-sm text-muted md:block">
            {end && calendarDate(end)}
          </span>
          <span className="flex shrink-0 items-baseline gap-2 tabular-nums min-[30rem]:block min-[30rem]:text-right">
            <span className="block font-bold">{club ? shortMoney(player.value) : tm("free")}</span>
            <span className="block text-sm text-muted">
              {tm("perMonth", { value: shortMoney(player.wage) })}
            </span>
          </span>
        </span>
      </Link>
      <WatchButton id={player.id} name={player.name} isWatched={player.isWatched} />
    </div>
  );
}

/** What is known about a player, at the top of the screens about a negotiation. */
export function PlayerHeading({ player }: { player: MarketRow }) {
  const { t } = useTranslation();
  const tm = useMarketText();
  const { age } = useToday();
  return (
    <div className="flex items-center gap-4">
      <PlayerFace player={player} club={player.club} className="size-15 text-xl" />
      <div className="min-w-0">
        <h1 className="text-2xl leading-tight font-bold wrap-anywhere">{player.name}</h1>
        <p className="text-sm text-muted">
          {[
            t(`position.${player.position}`),
            t("unit.years", { count: age(player) }),
            player.club
              ? [shortName(player.club.name), player.division].filter(Boolean).join(", ")
              : tm("noClub"),
          ].join(" · ")}
        </p>
      </div>
    </div>
  );
}

export function Notice({
  look,
  title,
  children,
}: {
  look: "info" | "warning";
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      className={`rounded-xl px-3.5 py-3 ${look === "info" ? "bg-info" : "bg-warning"}`}
    >
      <p className="font-bold">{title}</p>
      <p>{children}</p>
    </div>
  );
}

/** Steps that fit the size of an amount: 1, 2 or 5 times a power of ten, about a twentieth of it. */
export function stepFor(value: number, smallest = 500): number {
  const wanted = value / 20;
  let step = smallest;
  for (let power = smallest; power <= wanted * 10; power *= 10) {
    for (const size of [power, 2 * power, 4 * power]) if (size <= wanted) step = size;
  }
  return step;
}

/** An amount in units of the currency, typed or changed with the two buttons. */
export function MoneyField({
  label,
  hint,
  value,
  onChange,
  min = 0,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
}) {
  const tm = useMarketText();
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const set = (next: number) => onChange(Math.min(1e10, Math.max(min, next)));
  const step = stepFor(value);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <div className="flex gap-2">
        <Button
          look="line"
          className="w-12 shrink-0 text-xl"
          aria-label={tm("money.less", { label: label.toLowerCase() })}
          disabled={value <= min}
          onClick={() => set((Math.ceil(value / step) - 1) * step)}
        >
          −
        </Button>
        <span className="flex min-h-12 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
          <span aria-hidden="true" className="text-muted">
            R$
          </span>
          <input
            id={id}
            inputMode="numeric"
            autoComplete="off"
            value={draft ?? number(value)}
            aria-describedby={`${id}-hint`}
            className="w-full min-w-0 bg-transparent text-lg font-bold tabular-nums outline-none"
            onChange={({ target }) => {
              const digits = target.value.replace(/\D/g, "").slice(0, 10);
              setDraft(digits && number(Number(digits)));
              if (digits) set(Number(digits));
            }}
            onBlur={() => setDraft(undefined)}
          />
        </span>
        <Button
          look="line"
          className="w-12 shrink-0 text-xl"
          aria-label={tm("money.more", { label: label.toLowerCase() })}
          onClick={() => set((Math.floor(value / step) + 1) * step)}
        >
          +
        </Button>
      </div>
      <p id={`${id}-hint`} className={hint ? "text-sm text-muted" : "sr-only"}>
        {hint ?? tm("money.hint")}
      </p>
    </div>
  );
}

/** Names and amounts, which add up. */
export function Sums({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <Panel className="px-4 py-2">
      <dl>
        {items.map(([name, value]) => (
          <div key={name} className="flex items-baseline justify-between gap-3 py-1">
            <dt className="text-muted">{name}</dt>
            <dd className="text-right font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

/** Money in minor units, as the game keeps it. */
export const reais = (value: number, currency = "BRL"): Money =>
  ({ amount: value * 100, currency }) as Money;

/** The state of a negotiation in words, and until when it lasts. */
export function useDealText() {
  const tm = useMarketText();
  const day = useDay();
  return ({ state, isIncoming, isOpen, isWaiting, due, kind }: DealView) => {
    const side = isIncoming ? "In" : "Out";
    const isPlain = state === "rejected" || state === "expired" || state === "canceled";
    const date = day(due);
    return {
      kind: tm(`kind.${isIncoming ? "sale" : kind}`),
      tag: (
        <Tag
          look={
            isWaiting ? "warning" : state === "window" || state === "completed" ? "info" : "plain"
          }
        >
          {tm(isPlain ? `state.${state}` : `state.${state}${side}`)}
        </Tag>
      ),
      when: isWaiting
        ? tm("when.waiting", { date })
        : state === "window"
          ? tm(`when.window${side}`, { date })
          : tm(isOpen ? "when.answer" : "when.closed", { date }),
    };
  };
}
