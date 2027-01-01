import { calendarDateSchema, entityIdSchemas as ids, timeZoneSchema } from "@mister/core";
import { z } from "zod";

const stageIdSchema = z
  .string()
  .max(32)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/** Month and day, such as 03-13. February 29 does not exist every year, so it is refused. */
const monthDaySchema = z
  .string()
  .refine(
    (value) => calendarDateSchema.safeParse(`2027-${value}`).success,
    "Invalid month and day",
  );

const maxClubs = 64;

/** Places in standings, both included. The first place is 1. */
const place = z.int().min(1).max(maxClubs);
const places = { first: place, last: place };
const inOrder = ({ first, last }: { first: number; last: number }) => first <= last;
const notInOrder = { path: ["last"], error: "Comes before the first" };

/** Where the clubs of a stage come from. */
const berthSchema = z.discriminatedUnion("from", [
  z.strictObject({ from: z.literal("list"), clubIds: z.array(ids.club).min(1) }),
  /** The final standings of the season before. */
  z
    .strictObject({
      from: z.literal("priorStandings"),
      competitionId: ids.competition,
      stageId: stageIdSchema,
      ...places,
      /** When a club already has a berth in the stage, the next one in the standings takes it. */
      replace: z.boolean(),
    })
    .refine(inOrder, notInOrder),
  /** Another stage of the same edition. */
  z
    .strictObject({
      from: z.literal("stage"),
      stageId: stageIdSchema,
      ...places,
      replace: z.boolean(),
    })
    .refine(inOrder, notInOrder),
]);
export type Berth = z.infer<typeof berthSchema>;

export const weekdays = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const slotSchema = z.strictObject({
  weekday: z.enum(weekdays),
  /** Kickoff in the time zone of the competition. */
  time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
});
export type Slot = z.infer<typeof slotSchema>;

const stageCalendarSchema = z.strictObject({
  /** The first matchday is in the first week on or after this day. Then there is one a week. */
  from: monthDaySchema,
  /** No match is later than this day. */
  until: monthDaySchema,
  /** The matches of a matchday are spread evenly over these. A week starts on the first one. */
  slots: z.array(slotSchema).min(1),
  /** When every match of the last matchday kicks off. */
  lastMatchday: slotSchema,
  /** Extra moments of every week, only for matches that do not fit in their matchday. */
  spareSlots: z.array(slotSchema),
  /** From the planned end of a match to the next kickoff of the same club. */
  minRestHours: z.int().nonnegative(),
  /** How many moments to try for one match before giving up. */
  attempts: z.int().positive(),
});
export type StageCalendar = z.infer<typeof stageCalendarSchema>;

const tieBreakers = ["wins", "goalDifference", "goalsScored", "headToHead", "drawLots"] as const;
export type TieBreaker = (typeof tieBreakers)[number];

const stageSchema = z.strictObject({
  id: stageIdSchema,
  type: z.literal("roundRobin", "Unsupported format. Only roundRobin is available"),
  clubs: z.int().min(2).max(maxClubs),
  /** In order of priority: a club with two berths keeps the first. */
  berths: z.array(berthSchema).min(1),
  legs: z.int().min(1).max(8),
  points: z.strictObject({
    win: z.int().nonnegative(),
    draw: z.int().nonnegative(),
    loss: z.int().nonnegative(),
  }),
  tieBreakers: z
    .array(z.enum(tieBreakers))
    .refine((list) => new Set(list).size === list.length, "Repeated tie-breaker")
    // Without it two clubs could end in the same place.
    .refine((list) => list.at(-1) === "drawLots", "The last tie-breaker must be drawLots"),
  calendar: stageCalendarSchema,
});
export type Stage = z.infer<typeof stageSchema>;

/** The rules of a competition. An edition keeps the version it started with. */
export const regulationSchema = z.strictObject({
  competitionId: ids.competition,
  version: z.int().positive(),
  /** The first season it applies to, by the year the season starts. */
  fromSeason: z.int().min(1900).max(9999),
  /** A month and day before this one belongs to the next year, as in an August to May season. */
  seasonStart: monthDaySchema,
  timeZone: timeZoneSchema,
  stages: z.array(stageSchema).min(1),
  outputs: z.array(
    z
      .strictObject({ stageId: stageIdSchema, ...places, award: z.enum(["champion"]) })
      .refine(inOrder, notInOrder),
  ),
});
export type Regulation = z.infer<typeof regulationSchema>;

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
