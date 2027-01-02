import { isOpenDeal } from "@mister/core";
import type { AssistantReport, PlayerMarket } from "@mister/simulation";
import { Button, buttonClass, Facts, Icon, Panel, useMarketText, useTranslation } from "@mister/ui";
import { Link } from "react-router";
import { calendarDate, shortMoney } from "../../format";
import { useCareer } from "../../game/GameProvider";
import { Chips } from "../season/stages";
import { Section } from "../shared";
import { useMarketAction } from "./parts";
import { comparePath, dealPath, dismissPath, offerPath, termsPath } from "./paths";

/** What the manager can do about a player. */
export function MarketActions({ market }: { market: PlayerMarket }) {
  const tm = useMarketText();
  const { readOnly } = useCareer();
  const act = useMarketAction();
  const { row, isOwn, deal, report, isSilent } = market;
  if (readOnly) return null;
  const { id, isWatched } = row;
  const rival = report?.rival?.id;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap gap-2.5 *:min-w-40 *:flex-1 md:*:flex-none">
        {deal && isOpenDeal(deal) ? (
          <Link to={dealPath(deal.id)} className={buttonClass()}>
            {tm("player.deal")}
          </Link>
        ) : (
          !isSilent && (
            <Link to={row.club && !isOwn ? offerPath(id) : termsPath(id)} className={buttonClass()}>
              {tm(isOwn ? "player.renew" : row.club ? "player.offer" : "player.sign")}
            </Link>
          )
        )}
        {isOwn && (
          <Link to={dismissPath(id)} className={buttonClass("line")}>
            {tm("player.dismiss")}
          </Link>
        )}
        {!isOwn && (
          <Button
            look="line"
            aria-pressed={isWatched}
            onClick={() => act("WatchPlayer", { personId: id, watched: !isWatched })}
          >
            <Icon
              name="star"
              className={`size-5 ${isWatched ? "text-accent [&_path]:fill-current" : ""}`}
            />
            {tm(isWatched ? "watching" : "watch")}
          </Button>
        )}
        {!isOwn && (
          <Link to={comparePath(rival ? [id, rival] : [id])} className={buttonClass("line")}>
            {tm("player.compare")}
          </Link>
        )}
      </div>
      {isSilent && !deal && <p className="text-sm text-muted">{tm("player.silent")}</p>}
    </div>
  );
}

export function MarketFacts({ market }: { market: PlayerMarket }) {
  const tm = useMarketText();
  const { readOnly } = useCareer();
  const act = useMarketAction();
  const { row, isOwn, clause, role, mark, report } = market;
  return (
    <>
      {isOwn && !readOnly && (
        <Section title={tm("mark.title")}>
          <Chips
            label={tm("mark.title")}
            options={(["none", "forSale", "untouchable"] as const).map((value) => ({
              value,
              text: tm(`mark.${value}`),
            }))}
            value={mark ?? "none"}
            onChange={(value) =>
              act("MarkPlayer", { personId: row.id, mark: value === "none" ? null : value })
            }
          />
        </Section>
      )}
      <Section title={tm("player.contract")}>
        <Facts
          items={[
            [tm("player.value"), shortMoney(row.value)],
            [
              tm("player.wage"),
              tm(row.club ? "perMonth" : "player.asks", { value: shortMoney(row.wage) }),
            ],
            [tm("player.end"), row.end ? calendarDate(row.end) : tm("noClub")],
            ...(clause ? [[tm("player.clause"), shortMoney(clause)] as const] : []),
            ...(role ? [[tm("role.label"), tm(`role.${role}`)] as const] : []),
          ]}
        />
      </Section>
      {report && (
        <Section title={tm("report.title")}>
          <Report report={report} />
        </Section>
      )}
    </>
  );
}

function Report({ report }: { report: AssistantReport }) {
  const { t } = useTranslation();
  const tm = useMarketText();
  const { position, strengths, weakness, rival, growth, interest } = report;
  const attribute = (entry: AssistantReport["weakness"]) =>
    entry
      ? tm("report.attribute", {
          name: t(`attribute.${entry[0]}`).toLowerCase(),
          value: entry[1],
        })
      : "";
  const verdicts = {
    better: "report.rivalBetter",
    even: "report.rivalEven",
    worse: "report.rivalWorse",
  } as const;
  const growths = {
    little: "report.growthLittle",
    some: "report.growthSome",
    much: "report.growthMuch",
  } as const;
  const interests = {
    yes: "report.interestYes",
    doubt: "report.interestDoubt",
    no: "report.interestNo",
  } as const;
  const lines = [
    tm("report.position", { position: t(`position.${position}`).toLowerCase() }),
    tm("report.strengths", {
      first: attribute(strengths[0] ?? null),
      second: attribute(strengths[1] ?? null),
    }),
    tm("report.weakness", { first: attribute(weakness) }),
    rival ? tm(verdicts[rival.verdict], { name: rival.name }) : tm("report.rivalNone"),
    tm(growths[growth]),
    tm(interests[interest]),
  ];
  return (
    <Panel className="px-4 py-3">
      <ul className="flex list-disc flex-col gap-1.5 pl-4">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Panel>
  );
}
