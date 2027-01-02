import type { PlayerRow } from "@mister/simulation";
import { Icon, SearchField, useSeasonText, useTranslation } from "@mister/ui";
import { Link, useSearchParams } from "react-router";
import { matches, money } from "../format";
import { Card, useToday } from "./shared";

const sectors = {
  goalkeeping: ["goalkeeper"],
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
type Sector = keyof typeof sectors;
const sectorNames = Object.keys(sectors) as Sector[];
/** From the goal to the attack. */
const positionOrder = Object.values(sectors).flat();

const inSector = (player: PlayerRow, sector: Sector) =>
  sectors[sector].includes(player.positions[0]?.position ?? "");

// Width on a phone, in rem. The name stays in place while the others scroll.
const columns = [
  { key: "name", width: 9.75, end: false },
  { key: "position", width: 6.5, end: false },
  { key: "age", width: 3.9, end: true },
  { key: "fitness", width: 5.5, end: true },
  { key: "morale", width: 6, end: false },
  { key: "contract", width: 5.5, end: true },
  { key: "wage", width: 6.6, end: true },
] as const;
type Column = (typeof columns)[number]["key"];

const moraleOrder = ["low", "fair", "good", "excellent"];

function sortValue(player: PlayerRow, column: Column): string | number {
  switch (column) {
    case "name":
      return player.name;
    case "position":
      return positionOrder.indexOf(player.positions[0]?.position ?? "");
    case "age":
      // The youngest has the latest birth date.
      return -Number(player.birthDate.replaceAll("-", ""));
    case "fitness":
      return player.fitness;
    case "morale":
      return moraleOrder.indexOf(player.morale);
    case "contract":
      return player.contract?.end ?? "";
    case "wage":
      return player.contract?.monthlyWage.amount ?? 0;
  }
}

const collator = new Intl.Collator("pt-BR");

/** Search, sector filter and sorting live in the address, so going back keeps them. */
export function SquadTable({ squad }: { squad: readonly PlayerRow[] }) {
  const { t } = useTranslation();
  const ts = useSeasonText();
  const { today, age } = useToday();
  const [params, setParams] = useSearchParams();
  const search = params.get("busca") ?? "";
  const sector = sectorNames.find((name) => name === params.get("setor"));
  const order = params.get("ordem") ?? "position";
  const isDescending = order.startsWith("-");
  const sorted = columns.find(({ key }) => key === order.replace("-", ""))?.key ?? "position";

  function change(name: string, value: string) {
    setParams(
      (params) => {
        if (value) params.set(name, value);
        else params.delete(name);
        return params;
      },
      { replace: true },
    );
  }

  const rows = squad
    .filter((player) => (!sector || inSector(player, sector)) && matches(player.name, search))
    .sort((a, b) => {
      const [x, y] = [sortValue(a, sorted), sortValue(b, sorted)];
      const difference =
        typeof x === "string" ? collator.compare(x, String(y)) : Number(x) - Number(y);
      return (isDescending ? -difference : difference) || collator.compare(a.name, b.name);
    });

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="min-w-0 md:flex-1">
          <SearchField
            label={t("squad.search")}
            value={search}
            onChange={(value) => change("busca", value)}
          />
        </div>
        <fieldset className="flex min-w-0 flex-wrap gap-1">
          <legend className="sr-only">{t("squad.sector")}</legend>
          {[undefined, ...sectorNames].map((name) => (
            <button
              key={name ?? "all"}
              type="button"
              aria-pressed={sector === name}
              onClick={() => change("setor", name ?? "")}
              className="min-h-11 grow cursor-pointer rounded-lg border border-line bg-surface px-1.5 text-sm font-semibold aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent md:px-4"
            >
              {t(`squad.${name ?? "all"}`)}
              {/* Five buttons with numbers do not fit in one row of the narrowest phones. */}
              <span className="max-[22.4rem]:sr-only">
                {" "}
                {name ? squad.filter((player) => inSector(player, name)).length : squad.length}
              </span>
            </button>
          ))}
        </fieldset>
      </div>
      <section
        aria-label={t("squad.title")}
        className="overflow-x-auto rounded-xl border border-soft bg-surface"
      >
        <table className="w-full min-w-175 table-fixed border-separate border-spacing-0 text-[0.9375rem] tabular-nums">
          <thead>
            <tr>
              {columns.map(({ key, width, end }) => (
                <th
                  key={key}
                  scope="col"
                  aria-sort={sorted === key ? (isDescending ? "descending" : "ascending") : "none"}
                  style={{ width: `${width}rem` }}
                  className={`border-b border-line bg-surface p-0 text-sm font-semibold text-muted ${key === "name" ? "sticky left-0" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      change("ordem", sorted === key && !isDescending ? `-${key}` : key)
                    }
                    className={`flex min-h-11 w-full cursor-pointer items-center gap-0.5 px-2.5 whitespace-nowrap ${end ? "justify-end" : ""}`}
                  >
                    {t(`squad.column.${key}`)}
                    {sorted === key && (
                      <Icon name={isDescending ? "down" : "up"} className="size-3.5" />
                    )}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&>tr:last-child>*]:border-b-0">
            {rows.map((player) => {
              const [main, ...others] = player.positions.map(({ position }) =>
                t(`positionShort.${position}`),
              );
              const cell = "border-b border-soft px-2.5 whitespace-nowrap";
              const end = player.contract?.end ?? "";
              return (
                <tr key={player.id}>
                  <th scope="row" className={`${cell} sticky left-0 bg-surface text-left`}>
                    <Link
                      to={`/jogadores/${player.id}`}
                      className="flex min-h-11 items-center overflow-hidden font-semibold text-ellipsis"
                    >
                      {player.isSuspended && (
                        <span className="mr-1.5 flex">
                          <Card card="red" />
                          <span className="sr-only">{ts("suspended")}: </span>
                        </span>
                      )}
                      {player.name}
                    </Link>
                  </th>
                  <td className={cell}>
                    <strong>{main}</strong> <span className="text-muted">{others.join(", ")}</span>
                  </td>
                  <td className={`${cell} text-right`}>{age(player)}</td>
                  <td className={`${cell} text-right`}>{player.fitness}%</td>
                  <td className={cell}>{t(`morale.${player.morale}`)}</td>
                  <td
                    className={`${cell} text-right ${end.slice(0, 4) === today.slice(0, 4) ? "font-bold" : ""}`}
                  >
                    {end ? `${end.slice(5, 7)}/${end.slice(0, 4)}` : "—"}
                  </td>
                  <td className={`${cell} text-right`}>
                    {player.contract ? money(player.contract.monthlyWage) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="sticky left-0 p-4 text-muted">{t("squad.empty")}</p>}
      </section>
    </div>
  );
}
