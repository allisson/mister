import type { Regulation, Stage } from "@mister/core";
import { groupCount } from "./stages";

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
    | "unevenGroups"
    | "wrongSeeds"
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
      else if (last > source.clubs / groupCount(source)) report("placeOutOfRange", last, reporter);
    };
    /** How many clubs the places hold, in all the groups. */
    const held = (source: Stage | undefined, { first, last }: { first: number; last: number }) =>
      (last - first + 1) * (source ? groupCount(source) : 1);

    for (const stage of stages) {
      const { calendar } = stage;
      if (inSeason(calendar.until) < inSeason(calendar.from)) {
        report("endsBeforeStart", calendar.until, stage.id);
      }
      for (const pause of calendar.breaks ?? []) {
        if (inSeason(pause.until) < inSeason(pause.from)) {
          report("endsBeforeStart", pause.until, stage.id);
        }
      }
      if (stage.clubs % groupCount(stage) !== 0) {
        report("unevenGroups", groupCount(stage), stage.id);
      }
      const seeds =
        stage.type === "knockout"
          ? stage.ties.flat()
          : stage.groups?.by === "seed"
            ? stage.groups.seeds.flat()
            : undefined;
      if (seeds?.toSorted((a, b) => a - b).some((seed, index) => seed !== index + 1)) {
        report("wrongSeeds", seeds.join(" "), stage.id);
      } else if (seeds && seeds.length !== stage.clubs) {
        report("wrongSeeds", seeds.length, stage.id);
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
        const competition = berth.from === "stage" ? "" : berth.competitionId;
        for (let place = berth.first; place <= berth.last; place++) {
          const claim = `${competition} ${berth.stageId} ${place}`;
          if (taken.has(claim)) report("repeatedPlace", place, stage.id);
          taken.add(claim);
        }
        if (berth.from === "stage") {
          const source = byId.get(berth.stageId);
          count += held(source, berth);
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
        if (!other) {
          report("missingCompetition", berth.competitionId, stage.id);
          count += held(undefined, berth);
          continue;
        }
        const find = ({ stageId }: { stageId: string }) =>
          other.stages.find(({ id }) => id === stageId);
        checkPlaces(find(berth), berth, stage.id);
        count += held(find(berth), berth);
        for (const places of berth.except ?? []) {
          checkPlaces(find(places), places, stage.id);
          count -= held(find(places), places);
        }
      }
      if (count !== stage.clubs) report("wrongClubCount", count, stage.id);
    }

    for (const stageId of stagesInCycles(byId)) report("stageCycle", stageId, stageId);

    let champions = 0;
    for (const output of regulation.outputs) {
      checkPlaces(byId.get(output.stageId), output);
      if (output.award === "champion") champions += held(byId.get(output.stageId), output);
    }
    // A competition that only gives access to another has none.
    if (champions > 1) report("championCount", champions);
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
