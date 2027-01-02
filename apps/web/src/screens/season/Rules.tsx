import type { Stage } from "@mister/core";
import { groupCount, type RulesView } from "@mister/simulation";
import { Panel, type PyramidText, usePyramidText } from "@mister/ui";
import { useParams, useSearchParams } from "react-router";
import { calendarDate, monthDay } from "../../format";
import { useAnswer } from "../../game/GameProvider";
import { Loading, NotFound, Screen, Section } from "../shared";
import { competitionPath } from "./paths";
import { stageName } from "./stages";

type Key = Parameters<PyramidText>[0];

/** What a stage is like, in sentences made from its rules. */
function stageText(tp: PyramidText, stage: Stage, stages: readonly Stage[]): string[] {
  const { calendar, clubs } = stage;
  const groups = groupCount(stage);
  const texts: string[] = [];
  if (stage.type === "roundRobin") {
    const size = clubs / groups;
    const format =
      groups === 1
        ? tp("rules.everyone", { clubs })
        : tp(stage.groups?.by === "region" ? "rules.groupsRegion" : "rules.groupsSeed", {
            groups,
            size,
          });
    // With an odd number of clubs, each one rests on a matchday of every leg.
    const matchdays = stage.legs * (size % 2 === 0 ? size - 1 : size);
    texts.push(tp("rules.legs", { format, matchdays, count: stage.legs }));
  } else {
    texts.push(
      tp("rules.ties", { count: stage.ties.length }),
      tp(stage.host === "first" ? "rules.hostFirst" : "rules.hostCampaign"),
      tp(stage.level === "shootout" ? "rules.shootout" : "rules.host"),
    );
  }
  if (stage.clearsCautions) texts.push(tp("rules.cautions"));
  for (const next of stage.type === "roundRobin" ? stages : []) {
    for (const berth of next.berths) {
      if (berth.from !== "stage" || berth.stageId !== stage.id) continue;
      const { first, last } = berth;
      const key =
        first > 1 ? "rules.nextRange" : groups > 1 ? "rules.nextBestGroup" : "rules.nextBest";
      texts.push(tp(key, { first, last, count: last, stage: stageName(tp, next.id) }));
    }
  }
  const { from, until, breaks = [] } = calendar;
  texts.push(tp("rules.window", { from: monthDay(from), until: monthDay(until) }));
  for (const pause of breaks) {
    texts.push(tp("rules.pause", { from: monthDay(pause.from), until: monthDay(pause.until) }));
  }
  return texts;
}

/** Who goes to each division, in one line for every way to get there. */
function moveTexts(tp: PyramidText, { regulation, names }: RulesView) {
  const moves = new Map<string, string[]>();
  for (const { stageId, first, last, award, to } of regulation.outputs) {
    const stage = regulation.stages.find(({ id }) => id === stageId);
    if (award === "champion" || !to || !stage) continue;
    const values = { stage: stageName(tp, stageId), first, last, count: last - first + 1 };
    const range = first === last ? "placeOne" : "placeRange";
    const text =
      stage.type === "knockout"
        ? tp("rules.winners", values)
        : tp(`rules.${range}${groupCount(stage) > 1 ? "Group" : ""}` as Key, values);
    const title = tp(award === "promotion" ? "rules.promotion" : "rules.relegation", {
      to: names[to] ?? "",
    });
    moves.set(title, [...(moves.get(title) ?? []), text]);
  }
  return [...moves];
}

/** How a competition works in a season, and how sure the game is about it. */
export function Rules() {
  const tp = usePyramidText();
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const season = Number(params.get("temporada"));
  const view = useAnswer((game) => game.rules(id, season), `${id} ${season}`);
  if (view === undefined) return <Loading />;
  if (!view) return <NotFound />;
  const { stages, sources = [] } = view.regulation;
  const table = stages.find((stage) => stage.type === "roundRobin");
  const facts = (items: readonly [string, readonly string[]][]) => (
    <Panel className="px-4">
      <dl className="divide-y divide-soft">
        {items.map(([title, texts]) => (
          <div key={title} className="py-2.5">
            <dt className="font-bold">{title}</dt>
            {texts.map((text) => (
              <dd key={text}>{text}</dd>
            ))}
          </div>
        ))}
      </dl>
    </Panel>
  );
  return (
    <Screen
      title={tp("rules.titleOf", { name: view.shortName })}
      back={{
        to: `${competitionPath(id)}?temporada=${season}`,
        label: `${view.shortName} ${season}`,
      }}
    >
      <div className="grid items-start gap-5 md:grid-cols-2 md:gap-8">
        <Section title={tp("rules.how")}>
          {facts(
            [
              ...stages.map(
                (stage) => [stageName(tp, stage.id), stageText(tp, stage, stages)] as const,
              ),
              ...moveTexts(tp, view),
            ].map(([title, texts]) => [title, texts]),
          )}
        </Section>
        <div className="flex min-w-0 flex-col gap-5">
          {table && (
            <Section title={tp("rules.tieBreakers")}>
              <Panel className="px-4 py-3">
                <ol className="list-inside list-decimal">
                  {table.tieBreakers.map((name) => (
                    <li key={name}>{tp(`rules.${name}`)}</li>
                  ))}
                </ol>
              </Panel>
            </Section>
          )}
          <Section title={tp("rules.sources")}>
            {sources.length > 0 ? (
              <Panel className="divide-y divide-soft px-4">
                {sources.map(({ topic, status, url, checkedOn }) => (
                  <div key={topic} className="py-2.5">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <b>{tp(`source.${topic}` as Key)}</b>
                      <span
                        className={`rounded-md px-2 py-0.5 text-sm font-semibold ${status === "approximation" ? "bg-warning" : "bg-info"}`}
                      >
                        {tp(`rules.${status}`)}
                      </span>
                    </p>
                    <p>{tp(`source.${topic}Detail` as Key)}</p>
                    {url && (
                      <p className="text-sm text-muted">
                        {checkedOn && tp("rules.checked", { date: calendarDate(checkedOn) })}{" "}
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-11 items-center text-accent underline"
                        >
                          {tp("rules.seeSource")}
                        </a>
                      </p>
                    )}
                  </div>
                ))}
              </Panel>
            ) : (
              <p className="text-muted">{tp("rules.noSources")}</p>
            )}
          </Section>
        </div>
      </div>
    </Screen>
  );
}
