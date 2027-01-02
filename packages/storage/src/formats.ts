import {
  type Career,
  careerSchema,
  careerTitle,
  type Edition,
  type EditionMatch,
  type EntityId,
  engineVersion,
  firstEvents,
  messageLimit,
  type ScheduledEvent,
} from "@mister/core";
import { demoCompetition } from "@mister/generator";
import { firstMarket, firstPlan, firstTactic, withEditions, withKickoff } from "@mister/simulation";
import { z } from "zod";
import { StorageError } from "./errors";

type ClubId = EntityId<"club">;
type OldEdition = Omit<Edition, "stages" | "matches" | "final"> & {
  matches: Omit<EditionMatch, "stageId">[];
  final?: { championId: ClubId; standings: { clubId: ClubId }[] };
};

/** How to bring older careers up to date. Each step turns version N into N + 1. */
export interface CareerFormats {
  current: number;
  migrations: Record<number, (career: Record<string, unknown>) => Record<string, unknown>>;
}

export const careerFormats: CareerFormats = {
  current: 7,
  migrations: {
    // Version 2 added the queue and the messages.
    1(data) {
      const career = data as unknown as Career;
      const { clock, nextEntityNumber } = career;
      const queue = firstEvents(clock, careerTitle(career).timeZone, nextEntityNumber);
      return { ...data, queue, messages: [], nextEntityNumber: nextEntityNumber + queue.length };
    },
    // Version 3 added competitions and their editions.
    2(data) {
      const career = { ...data, competitions: [demoCompetition], editions: [] };
      return { ...withEditions(career as unknown as Career), engineVersion };
    },
    // Version 4 added the tactics and the lineup. The team stays as it was being picked.
    3: (data) => ({ ...data, plan: firstPlan(data as unknown as Career, firstTactic) }),
    // Version 5 added the matches of the manager. Results from before stay without who scored.
    4(data) {
      const career = data as unknown as Career;
      const rules = { cautionLimit: 3, forfeitGoals: 3 };
      const upgraded: Career = {
        ...career,
        match: null,
        messages: career.messages.slice(-messageLimit),
        competitions: career.competitions.map((competition) => ({
          ...competition,
          regulations: competition.regulations.map((found) => ({ ...rules, ...found })),
        })),
        editions: career.editions.map((edition) => ({
          ...edition,
          regulation: { ...rules, ...edition.regulation },
          players: edition.players ?? {},
        })),
      };
      return { ...withKickoff(upgraded), engineVersion };
    },
    // Version 6 added stages to the editions. Until then there was only one, with every club.
    5(data) {
      const editions = (data.editions as (Edition | OldEdition)[]).map((edition) => {
        // Already there when an earlier step created it.
        if ("stages" in edition) return edition;
        const { lots, regulation, matches, final, ...rest } = edition;
        const stageId = regulation.stages[0]?.id ?? "";
        const order = final && [final.standings.map(({ clubId }) => clubId)];
        return {
          ...rest,
          lots,
          regulation,
          stages: [{ id: stageId, firstMatchday: 1, groups: [lots], ...(order && { order }) }],
          matches: matches.map((match) => ({ ...match, stageId })),
          ...(final && { final: { championId: final.championId } }),
        };
      });
      return { ...data, engineVersion, editions };
    },
    // Version 7 added the market. The assistant goes on renewing contracts, as it always did here.
    6(data) {
      const career = data as unknown as Career;
      const { clock, queue, nextEntityNumber, world } = career;
      const isMissing = ({ type }: ScheduledEvent) => !queue.some((event) => event.type === type);
      // Some are already there when an earlier step created the queue.
      const added = firstEvents(clock, careerTitle(career).timeZone, nextEntityNumber)
        .filter(isMissing)
        .map((event, index) => ({ ...event, id: nextEntityNumber + index }));
      return {
        ...data,
        engineVersion,
        market: firstMarket(world, true),
        queue: [...queue, ...added],
        nextEntityNumber: nextEntityNumber + added.length,
      };
    },
  },
};

const versionSchema = z.looseObject({
  schemaVersion: z.int().nonnegative(),
  engineVersion: z.int().positive(),
});

/** Reads a stored career, migrating this copy when it is older. The stored text never changes. */
export function readCareer(
  json: string,
  { current, migrations }: CareerFormats,
): { career: Career; migrated: boolean } {
  let data: Record<string, unknown>;
  try {
    data = versionSchema.parse(JSON.parse(json));
  } catch {
    throw new StorageError("damaged");
  }
  const version = data.schemaVersion as number;
  if (version > current || (data.engineVersion as number) > engineVersion) {
    throw new StorageError("newerVersion");
  }
  for (let step = version; step < current; step++) {
    const migrate = migrations[step];
    if (!migrate) throw new StorageError("damaged", `No migration from version ${step}`);
    try {
      data = { ...migrate(data), schemaVersion: step + 1 };
    } catch {
      throw new StorageError("damaged", `Migration from version ${step} failed`);
    }
  }
  const career = careerSchema.safeParse(data);
  if (!career.success) throw new StorageError("damaged", career.error.issues[0]?.path.join("."));
  return { career: career.data, migrated: version < current };
}
