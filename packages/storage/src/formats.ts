import { type Career, careerSchema, careerTitle, engineVersion, firstEvents } from "@mister/core";
import { demoCompetition } from "@mister/generator";
import { firstPlan, firstTactic, withEditions } from "@mister/simulation";
import { z } from "zod";
import { StorageError } from "./errors";

/** How to bring older careers up to date. Each step turns version N into N + 1. */
export interface CareerFormats {
  current: number;
  migrations: Record<number, (career: Record<string, unknown>) => Record<string, unknown>>;
}

export const careerFormats: CareerFormats = {
  current: 4,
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
