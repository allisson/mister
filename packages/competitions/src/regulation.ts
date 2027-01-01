import type { Regulation, Stage } from "@mister/core";

/** The version in force in a season, or undefined before the first one. */
export function regulationFor(versions: Regulation[], season: number): Regulation | undefined {
  return versions
    .filter(({ fromSeason }) => fromSeason <= season)
    .sort((a, b) => b.fromSeason - a.fromSeason || b.version - a.version)[0];
}

export type RegulationProblem = {
  competitionId: string;
  version: number;
  stageId?: string;
  reason:
    | "repeatedVersion"
    | "repeatedStage"
    | "missingStage"
    | "missingCompetition"
    | "stageCycle"
    | "stageStartsTooEarly"
    | "endsBeforeStart"
    | "wrongClubCount"
    | "repeatedClub"
    | "repeatedPlace"
    | "placeOutOfRange"
    | "championCount";
  /** What is missing, repeated or out of range. */
  value: string;
};

/** Finds what regulationSchema cannot see: references, cycles and totals that do not match. */
export function checkRegulations(regulations: Regulation[]): RegulationProblem[] {
  const problems: RegulationProblem[] = [];
  const versions = new Set<string>();
  for (const regulation of regulations) {
    const { competitionId, version, stages, seasonStart } = regulation;
    const report = (
      reason: RegulationProblem["reason"],
      value: string | number,
      stageId?: string,
    ) =>
      problems.push({
        competitionId,
        version,
        ...(stageId !== undefined && { stageId }),
        reason,
        value: String(value),
      });

    const key = `${competitionId} ${version}`;
    if (versions.has(key)) report("repeatedVersion", version);
    versions.add(key);

    /** Sorts as the days come in the season. */
    const inSeason = (monthDay: string) => `${monthDay < seasonStart ? 1 : 0} ${monthDay}`;
    const byId = new Map<string, Stage>();
    for (const stage of stages) {
      if (byId.has(stage.id)) report("repeatedStage", stage.id);
      byId.set(stage.id, stage);
    }

    const checkPlaces = (
      source: Stage | undefined,
      { stageId, last }: { stageId: string; last: number },
      reporter?: string,
    ) => {
      if (!source) report("missingStage", stageId, reporter);
      else if (last > source.clubs) report("placeOutOfRange", last, reporter);
    };

    for (const stage of stages) {
      const { calendar } = stage;
      if (inSeason(calendar.until) < inSeason(calendar.from)) {
        report("endsBeforeStart", calendar.until, stage.id);
      }
      let count = 0;
      const taken = new Set<string>();
      for (const berth of stage.berths) {
        if (berth.from === "list") {
          count += berth.clubIds.length;
          for (const clubId of berth.clubIds) {
            if (taken.has(clubId)) report("repeatedClub", clubId, stage.id);
            taken.add(clubId);
          }
          continue;
        }
        count += berth.last - berth.first + 1;
        const competition = berth.from === "stage" ? "" : berth.competitionId;
        for (let place = berth.first; place <= berth.last; place++) {
          const claim = `${competition} ${berth.stageId} ${place}`;
          if (taken.has(claim)) report("repeatedPlace", place, stage.id);
          taken.add(claim);
        }
        if (berth.from === "stage") {
          const source = byId.get(berth.stageId);
          checkPlaces(source, berth, stage.id);
          if (source && inSeason(calendar.from) <= inSeason(source.calendar.until)) {
            report("stageStartsTooEarly", calendar.from, stage.id);
          }
          continue;
        }
        const others = regulations.filter((other) => other.competitionId === berth.competitionId);
        // The first season of all takes the earliest version, as there was none before it.
        const other =
          regulationFor(others, regulation.fromSeason - 1) ??
          others.toSorted((a, b) => a.fromSeason - b.fromSeason)[0];
        if (!other) report("missingCompetition", berth.competitionId, stage.id);
        else {
          checkPlaces(
            other.stages.find(({ id }) => id === berth.stageId),
            berth,
            stage.id,
          );
        }
      }
      if (count !== stage.clubs) report("wrongClubCount", count, stage.id);
    }

    for (const stageId of stagesInCycles(byId)) report("stageCycle", stageId, stageId);

    let champions = 0;
    for (const output of regulation.outputs) {
      checkPlaces(byId.get(output.stageId), output);
      champions += output.last - output.first + 1;
    }
    if (champions !== 1) report("championCount", champions);
  }
  return problems;
}

/** Stages that can never start, because they wait for one another. */
function stagesInCycles(stages: Map<string, Stage>): string[] {
  const waiting = new Map(
    [...stages].map(([id, { berths }]) => [
      id,
      berths.flatMap((berth) =>
        berth.from === "stage" && stages.has(berth.stageId) ? [berth.stageId] : [],
      ),
    ]),
  );
  for (let changed = true; changed; ) {
    changed = false;
    for (const [id, sources] of waiting) {
      if (sources.some((source) => waiting.has(source))) continue;
      waiting.delete(id);
      changed = true;
    }
  }
  return [...waiting.keys()];
}
