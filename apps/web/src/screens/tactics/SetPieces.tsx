import {
  attackingSpotSchema,
  defendingSpotSchema,
  type Plan,
  positionOf,
  type SetPiece,
  setPieces,
} from "@mister/core";
import { IconButton, SelectField, useTacticsText, useTranslation } from "@mister/ui";
import { changeSlot, type PersonId, type Players, tacticOf, withTactic } from "./moves";

/** Who takes set pieces, who leads the team, and where the others go. */
export function SetPieces({
  plan,
  players,
  onChange,
}: {
  plan: Plan;
  players: Players;
  onChange: (plan: Plan) => void;
}) {
  const { t } = useTranslation();
  const tt = useTacticsText();
  const tactic = tacticOf(plan);
  const { lineup } = plan;
  const starters = lineup.starters.filter((id) => id !== null);
  const nameOf = (id: PersonId | null | undefined) =>
    id ? (players.get(id)?.name ?? id) : tt("vacancy");
  const setTakers = (piece: SetPiece, order: PersonId[]) =>
    onChange({ ...plan, lineup: { ...lineup, takers: { ...lineup.takers, [piece]: order } } });

  return (
    <div className="grid items-start gap-5 md:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h2 className="text-lg font-bold">{tt("takers")}</h2>
          <p className="text-sm text-muted">{tt("takersDetail")}</p>
        </div>
        {setPieces.map((piece) => {
          const order = lineup.takers[piece];
          const title = tt(`setPiece.${piece}`);
          const spare = starters.filter((id) => id !== lineup.starters[0] && !order.includes(id));
          return (
            <section key={piece} className="flex flex-col gap-2">
              <h3 className="font-bold">{title}</h3>
              <div className="rounded-xl border border-soft bg-surface px-4">
                {order.length > 0 && (
                  <ol className="divide-y divide-soft">
                    {order.map((id, index) => (
                      <li key={id} className="flex min-h-14 items-center gap-2.5">
                        <b className="tabular-nums">{tt("order", { count: index + 1 })}</b>
                        <span className="min-w-0 flex-1 wrap-anywhere">{nameOf(id)}</span>
                        {index > 0 && (
                          <IconButton
                            icon="up"
                            look="plain"
                            label={tt("raise", { name: nameOf(id) })}
                            onClick={() => {
                              const next = order.filter((other) => other !== id);
                              next.splice(index - 1, 0, id);
                              setTakers(piece, next);
                            }}
                          />
                        )}
                        <IconButton
                          icon="close"
                          look="plain"
                          label={tt("drop", { name: nameOf(id) })}
                          onClick={() =>
                            setTakers(
                              piece,
                              order.filter((other) => other !== id),
                            )
                          }
                        />
                      </li>
                    ))}
                  </ol>
                )}
                {spare.length > 0 && (
                  <div className={`py-1.5 ${order.length > 0 ? "border-t border-soft" : ""}`}>
                    <SelectField
                      label={tt("addTakerTo", { piece: title })}
                      className="w-full"
                      value=""
                      onChange={({ target }) =>
                        setTakers(piece, [...order, target.value as PersonId])
                      }
                    >
                      <option value="" disabled>
                        {tt("addTaker")}
                      </option>
                      {spare.map((id) => (
                        <option key={id} value={id}>
                          {nameOf(id)}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">{tt("captain")}</h2>
          <SelectField
            label={tt("captain")}
            className="min-h-12"
            value={lineup.captainId ?? ""}
            onChange={({ target }) =>
              onChange({
                ...plan,
                lineup: { ...lineup, captainId: target.value as PersonId },
              })
            }
          >
            {!lineup.captainId && <option value="" />}
            {starters.map((id) => (
              <option key={id} value={id}>
                {nameOf(id)}
              </option>
            ))}
          </SelectField>
          <p className="text-sm text-muted">{tt("captainDetail")}</p>
        </div>
        <h2 className="text-lg font-bold">{tt("spots")}</h2>
        <ul className="divide-y divide-soft rounded-xl border border-soft bg-surface px-4">
          {tactic.slots.map((place, slot) => {
            if (slot === 0) return null;
            const name = nameOf(lineup.starters[slot]);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: the index is what identifies a slot
              <li key={slot} className="flex flex-col gap-2 py-2.5">
                <p className="flex items-center gap-2.5 font-semibold">
                  <span className="flex h-7 w-10.5 items-center justify-center rounded-md bg-soft text-[0.8125rem] font-extrabold">
                    {t(`positionShort.${positionOf(place, slot)}`)}
                  </span>
                  {name}
                </p>
                <div className="grid grid-cols-2 gap-2 text-sm text-muted">
                  <span aria-hidden="true">{tt("attack")}</span>
                  <span aria-hidden="true">{tt("defense")}</span>
                  <SelectField
                    label={tt("attackOf", { name })}
                    value={place.attacking}
                    onChange={({ target }) => {
                      const attacking = attackingSpotSchema.parse(target.value);
                      onChange(withTactic(plan, changeSlot(tactic, slot, { attacking })));
                    }}
                  >
                    {attackingSpotSchema.options.map((spot) => (
                      <option key={spot} value={spot}>
                        {tt(`attacking.${spot}`)}
                      </option>
                    ))}
                  </SelectField>
                  <SelectField
                    label={tt("defenseOf", { name })}
                    value={place.defending}
                    onChange={({ target }) => {
                      const defending = defendingSpotSchema.parse(target.value);
                      onChange(withTactic(plan, changeSlot(tactic, slot, { defending })));
                    }}
                  >
                    {defendingSpotSchema.options.map((spot) => (
                      <option key={spot} value={spot}>
                        {tt(`defending.${spot}`)}
                      </option>
                    ))}
                  </SelectField>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
