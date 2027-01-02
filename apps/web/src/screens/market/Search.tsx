import { positionSchema } from "@mister/core";
import { type MarketSearch, marketSorts } from "@mister/simulation";
import {
  Button,
  buttonClass,
  Icon,
  List,
  SearchField,
  SelectField,
  useMarketText,
  useTranslation,
} from "@mister/ui";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { shortMoney } from "../../format";
import { useAnswer } from "../../game/GameProvider";
import { Loading, Screen, useToday } from "../shared";
import { MarketScreen, PlayerLine, reais } from "./parts";
import { filtersPath, marketPath } from "./paths";

const pageSize = 30;
const ages = ["0-20", "21-24", "25-29", "30-99"];
const values = [50_000, 100_000, 250_000, 1_000_000, 5_000_000];
/** In the address, and in the order they appear. */
const filters = ["status", "position", "age", "value", "end", "division", "state"] as const;
type Filter = (typeof filters)[number];

function searchOf(params: URLSearchParams, count: number): MarketSearch {
  const get = (key: string) => params.get(key) || undefined;
  const [minAge, maxAge] = (get("age") ?? "0-99").split("-").map(Number);
  const [value, status, sort] = [get("value"), get("status"), get("sort")];
  return {
    text: get("q") ?? "",
    count,
    minAge: minAge ?? 0,
    maxAge: maxAge ?? 99,
    sort: marketSorts.find((known) => known === sort) ?? "suggested",
    ...(get("position") && { position: get("position") as string }),
    ...(value && { maxValue: Number(value) * 100 }),
    ...(get("end") && { end: get("end") as string }),
    ...(get("division") && { division: get("division") as string }),
    ...(get("state") && { region: get("state") as string }),
    ...((status === "free" || status === "forSale") && { status }),
  };
}

/** The choices of each filter, with the names that the manager reads. */
function useOptions(): Record<Filter, [string, string][]> {
  const { t } = useTranslation();
  const tm = useMarketText();
  const { today } = useToday();
  const world = useAnswer((game) => game.clubs());
  const year = Number(today.slice(0, 4));
  const states = new Map(world?.clubs.map(({ region }) => [region.id, region.name]));
  return {
    status: [
      ["free", tm("filter.free")],
      ["forSale", tm("filter.forSale")],
    ],
    position: positionSchema.options.map((key) => [key, t(`position.${key}`)]),
    age: ages.map((key) => {
      const [min = "", max = ""] = key.split("-");
      if (min === "0") return [key, tm("filter.ageUpTo", { max })];
      return [
        key,
        max === "99" ? tm("filter.ageFrom", { min }) : tm("filter.ageBetween", { min, max }),
      ];
    }),
    value: values.map((value) => [
      String(value),
      tm("filter.upTo", { value: shortMoney(reais(value)) }),
    ]),
    end: Array.from({ length: 5 }, (_, index) => [
      String(year + index),
      tm("filter.endIn", { year: year + index }),
    ]),
    division: world?.divisions.map(({ id, name }) => [id, name]) ?? [],
    state: [...states].sort(([, a], [, b]) => a.localeCompare(b, "pt-BR")),
  };
}

export function MarketSearchScreen() {
  const tm = useMarketText();
  const [params, setParams] = useSearchParams();
  const count = Math.max(pageSize, Number(params.get("n")) || 0);
  const found = useAnswer((game) => game.searchMarket(searchOf(params, count)), params.toString());
  const options = useOptions();
  /** Everything stays in the address, so coming back from a player finds the same list. */
  const set = (key: string, value: string) =>
    setParams(
      (params) => {
        if (value) params.set(key, value);
        else params.delete(key);
        if (key !== "n") params.delete("n");
        return params;
      },
      { replace: true },
    );
  const active = filters.flatMap((key) => {
    const text = options[key].find(([value]) => value === params.get(key))?.[1];
    return text ? [[key, text] as const] : [];
  });
  return (
    <MarketScreen>
      <div className="flex flex-col gap-2.5">
        <SearchField
          label={tm("search.field")}
          value={params.get("q") ?? ""}
          onChange={(value) => set("q", value)}
        />
        <div className="flex gap-2">
          <Link to={`${filtersPath}?${params}`} className={buttonClass("line", "sm")}>
            <Icon name="options" className="size-4.5" />
            {active.length > 0
              ? tm("search.filtersOn", { count: active.length })
              : tm("search.filters")}
          </Link>
          <SelectField
            label={tm("search.sort")}
            className="flex-1"
            value={params.get("sort") ?? "suggested"}
            onChange={({ target }) => set("sort", target.value)}
          >
            {marketSorts.map((key) => (
              <option key={key} value={key}>
                {tm(`search.${key}`)}
              </option>
            ))}
          </SelectField>
        </div>
        {active.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {active.map(([key, name]) => (
              <button
                key={key}
                type="button"
                aria-label={tm("search.drop", { name })}
                onClick={() => set(key, "")}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-accent bg-info px-3 text-[0.9375rem] font-semibold"
              >
                {name}
                <Icon name="close" className="size-3.5" />
              </button>
            ))}
          </div>
        )}
        <p role="status" className="text-sm text-muted">
          {found && tm("search.count", { count: found.total })}
        </p>
      </div>
      {!found ? (
        <Loading />
      ) : found.rows.length > 0 ? (
        <List>
          {found.rows.map((player) => (
            <li key={player.id}>
              <PlayerLine player={player} />
            </li>
          ))}
        </List>
      ) : (
        <p className="text-muted">{tm("search.empty")}</p>
      )}
      {found && found.total > found.rows.length && (
        <Button look="line" onClick={() => set("n", String(count + pageSize))}>
          {tm("search.more")}
        </Button>
      )}
    </MarketScreen>
  );
}

const Field = ({ name, children }: { name: string; children: ReactNode }) => (
  // The control inside has the same name for who does not see this one.
  <div className="flex min-w-0 flex-col gap-1.5">
    <span aria-hidden="true" className="font-semibold">
      {name}
    </span>
    {children}
  </div>
);

export function Filters() {
  const tm = useMarketText();
  const [params, setParams] = useSearchParams();
  const options = useOptions();
  const total = useAnswer(
    (game) => game.searchMarket(searchOf(params, 0)),
    params.toString(),
  )?.total;
  return (
    <Screen
      title={tm("filter.title")}
      back={{ to: `${marketPath}?${params}`, label: tm("tab.search") }}
    >
      <div className="grid max-w-2xl gap-4 min-[22rem]:grid-cols-2">
        {filters.map((key) => (
          <div key={key} className={key === "status" ? "min-[22rem]:col-span-2" : ""}>
            <Field name={tm(`filter.${key}`)}>
              <SelectField
                label={tm(`filter.${key}`)}
                value={params.get(key) ?? ""}
                onChange={({ target }) =>
                  setParams(
                    (params) => {
                      if (target.value) params.set(key, target.value);
                      else params.delete(key);
                      params.delete("n");
                      return params;
                    },
                    { replace: true },
                  )
                }
              >
                <option value="">{tm("filter.any")}</option>
                {options[key].map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </SelectField>
            </Field>
          </div>
        ))}
        <div className="flex gap-2.5 min-[22rem]:col-span-2">
          <Button
            look="line"
            className="flex-1"
            onClick={() =>
              setParams(
                (params) => {
                  for (const key of [...filters, "n"]) params.delete(key);
                  return params;
                },
                { replace: true },
              )
            }
          >
            {tm("filter.clear")}
          </Button>
          <Link to={`${marketPath}?${params}`} className={`flex-1 ${buttonClass()}`}>
            {tm("filter.see", { count: total ?? 0 })}
          </Link>
        </div>
      </div>
    </Screen>
  );
}
