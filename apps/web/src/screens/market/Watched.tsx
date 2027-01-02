import { type Attribute, keyAttributes } from "@mister/core";
import { buttonClass, List, SelectField, useMarketText, useTranslation } from "@mister/ui";
import { Link, useSearchParams } from "react-router";
import { calendarDate, shortMoney, shortName } from "../../format";
import { useAnswer, useCareer } from "../../game/GameProvider";
import { Loading, PlayerFace, Screen, useToday } from "../shared";
import { MarketScreen, PlayerLine } from "./parts";
import { comparePath, marketPath } from "./paths";

const compareLimit = 3;

export function Watched() {
  const tm = useMarketText();
  const players = useAnswer((game) => game.watched());
  return (
    <MarketScreen>
      {!players ? (
        <Loading />
      ) : players.length > 0 ? (
        <List>
          {players.map((player) => (
            <li key={player.id}>
              <PlayerLine player={player} />
            </li>
          ))}
        </List>
      ) : (
        <p className="text-muted">{tm("watched.empty")}</p>
      )}
      <p className="text-sm text-muted">{tm("watched.hint")}</p>
      {players && players.length > 1 && (
        <Link
          to={comparePath(players.slice(0, compareLimit).map(({ id }) => id))}
          className={`self-start ${buttonClass("line")}`}
        >
          {tm("watched.compare")}
        </Link>
      )}
    </MarketScreen>
  );
}

/** Up to three players side by side, with the best of each line marked. */
export function Compare() {
  const { t } = useTranslation();
  const tm = useMarketText();
  const { club } = useCareer();
  const { age } = useToday();
  const [params, setParams] = useSearchParams();
  const ids = (params.get("ids") ?? "").split(",").filter(Boolean).slice(0, compareLimit);
  const key = ids.join();
  const found = useAnswer(
    (game) =>
      Promise.all(
        ids.map(async (id) => {
          const [player, market] = await Promise.all([game.player(id), game.marketPlayer(id)]);
          return player && market ? { id, player, market } : null;
        }),
      ),
    key,
  );
  const watched = useAnswer((game) => game.watched());
  const own = useAnswer((game) => game.club(club?.id ?? ""), club?.id);
  const choose = (next: string[]) => setParams({ ids: next.join() }, { replace: true });

  const columns = (found ?? []).flatMap((item) => item ?? []);
  const attributes = [
    ...new Set(columns.flatMap(({ market }) => keyAttributes[market.row.position])),
  ].slice(0, 10);
  const levelOf = (column: (typeof columns)[number], name: Attribute) =>
    column.player.attributes.flatMap(({ values }) => values).find(([found]) => found === name)?.[1];
  const line = (name: string, cells: (string | number | undefined)[], best?: number) => (
    <tr key={name} className="border-t border-soft">
      <th scope="row" className="py-2 pr-2 pl-3 text-left text-sm font-normal text-muted">
        {name}
      </th>
      {cells.map((cell, index) => {
        const isBest = best !== undefined && cell === best && columns.length > 1;
        return (
          <td
            // biome-ignore lint/suspicious/noArrayIndexKey: one cell for each column, in order
            key={index}
            className={`px-1.5 py-2 text-center wrap-anywhere ${isBest ? "font-extrabold text-accent" : ""}`}
          >
            {cell ?? "—"}
            {isBest && <span className="sr-only"> ({tm("compare.best")})</span>}
          </td>
        );
      })}
    </tr>
  );
  const others = [
    ...(watched ?? []).map(({ id, name }) => ({ id, name })),
    ...(own?.squad ?? []).map(({ id, name }) => ({ id: id as string, name })),
  ].filter(
    ({ id }, index, all) => !ids.includes(id) && all.findIndex((o) => o.id === id) === index,
  );

  return (
    <Screen title={tm("compare.title")} back={{ to: marketPath, label: tm("title") }}>
      {!found ? (
        <Loading />
      ) : (
        columns.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-soft bg-surface">
            <table className="w-full table-fixed border-collapse tabular-nums">
              <thead>
                <tr className="align-top">
                  <td className="w-[28%]" />
                  {columns.map(({ id, market: { row, isOwn } }) => (
                    <th key={id} scope="col" className="px-1.5 py-3 text-center font-bold">
                      <span className="flex flex-col items-center gap-1 wrap-anywhere">
                        <PlayerFace player={row} club={row.club} className="size-11" />
                        <Link to={`/jogadores/${id}`} className="leading-tight underline">
                          {row.name}
                        </Link>
                        <span className="text-sm font-normal text-muted">
                          {isOwn
                            ? tm("compare.own")
                            : row.club
                              ? shortName(row.club.name)
                              : tm("free")}
                        </span>
                        {columns.length > 1 && (
                          <button
                            type="button"
                            aria-label={tm("compare.removeName", { name: row.name })}
                            onClick={() => choose(ids.filter((other) => other !== id))}
                            className="min-h-11 cursor-pointer px-2 text-sm font-semibold text-accent"
                          >
                            {tm("compare.remove")}
                          </button>
                        )}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {line(
                  tm("compare.position"),
                  columns.map(({ market }) => t(`positionShort.${market.row.position}`)),
                )}
                {line(
                  tm("compare.age"),
                  columns.map(({ market }) => age(market.row)),
                )}
                {line(
                  tm("compare.value"),
                  columns.map(({ market }) => shortMoney(market.row.value)),
                )}
                {line(
                  tm("compare.wage"),
                  columns.map(({ market }) => shortMoney(market.row.wage)),
                )}
                {line(
                  tm("compare.contract"),
                  columns.map(({ market }) =>
                    market.row.end ? calendarDate(market.row.end).slice(3) : undefined,
                  ),
                )}
                {attributes.map((name) => {
                  const cells = columns.map((column) => levelOf(column, name));
                  return line(
                    t(`attribute.${name}`),
                    cells,
                    Math.max(...cells.map((cell) => cell ?? 0)),
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}
      {ids.length < compareLimit && others.length > 0 && (
        <SelectField
          label={tm("compare.add")}
          className="max-w-md"
          value=""
          onChange={({ target }) => choose([...ids, target.value])}
        >
          <option value="" disabled>
            {tm("compare.add")}
          </option>
          {others.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectField>
      )}
      <p className="text-sm text-muted">{tm("compare.hint")}</p>
    </Screen>
  );
}
