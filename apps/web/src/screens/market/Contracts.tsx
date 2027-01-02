import { List, useMarketText, useTranslation } from "@mister/ui";
import { shortMoney } from "../../format";
import { useAnswer, useCareer } from "../../game/GameProvider";
import { Loading, PlayerFace, RowLink, Screen, Section, Tag, useToday } from "../shared";
import { Numbers, useMarketAction } from "./parts";

/** Every contract of the squad, the ones that end first at the top. */
export function Contracts() {
  const { t } = useTranslation();
  const tm = useMarketText();
  const { club, readOnly } = useCareer();
  const { today, age } = useToday();
  const act = useMarketAction();
  const view = useAnswer((game) => game.club(club?.id ?? ""), club?.id);
  const contracts = useAnswer((game) => game.contracts());
  if (!view || !contracts) return <Loading />;
  const { assistantRenews, finances, marks, talking } = contracts;
  const now = today.slice(0, 4);
  const years = [
    ...Map.groupBy(view.squad, ({ contract }) => contract?.end.slice(0, 4) ?? now),
  ].sort(([a], [b]) => a.localeCompare(b));
  const ending = years.find(([year]) => year === now)?.[1].length ?? 0;
  return (
    <Screen title={tm("contracts.title")} back={{ to: "/elenco", label: t("squad.title") }}>
      <Numbers
        items={[
          [tm("contracts.payroll"), shortMoney(finances.payroll)],
          [tm("contracts.ceiling"), shortMoney(finances.ceiling)],
          [tm("contracts.ending", { year: now }), String(ending)],
        ]}
      />
      <List>
        <li>
          <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block font-bold">{tm("contracts.assistant")}</span>
              <span className="block text-sm text-muted">
                {tm(assistantRenews ? "contracts.assistantOn" : "contracts.assistantOff")}
              </span>
            </span>
            <input
              type="checkbox"
              className="size-6 shrink-0 accent-accent"
              checked={assistantRenews}
              disabled={readOnly}
              onChange={({ target }) => act("DelegateRenewals", { on: target.checked })}
            />
          </label>
        </li>
      </List>
      <div className="grid items-start gap-5 md:grid-cols-2 md:gap-8">
        {years.map(([year, players]) => (
          <Section
            key={year}
            title={tm("contracts.until", { year })}
            action={
              year === now &&
              !assistantRenews && (
                <Tag look="warning">{tm("contracts.toSolve", { count: players.length })}</Tag>
              )
            }
          >
            <List>
              {players.map((player) => {
                const mark = marks[player.id];
                return (
                  <li key={player.id}>
                    <RowLink
                      to={`/jogadores/${player.id}`}
                      icon={<PlayerFace player={player} club={club} />}
                      title={player.name}
                      detail={[
                        player.positions[0] && t(`positionShort.${player.positions[0].position}`),
                        t("unit.years", { count: age(player) }),
                        mark && tm(`mark.${mark}`),
                        talking.includes(player.id) && tm("contracts.talking"),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      end={
                        <span className="block text-right text-base leading-tight font-bold tabular-nums">
                          {player.contract && shortMoney(player.contract.monthlyWage)}
                          <span className="block text-sm font-normal text-muted">
                            {tm("contracts.monthly")}
                          </span>
                        </span>
                      }
                    />
                  </li>
                );
              })}
            </List>
          </Section>
        ))}
      </div>
    </Screen>
  );
}
