import {
  type Career,
  type CommandResponse,
  calendarDateSchema,
  careerSchema,
  engineVersion,
  entityIdSchemas,
  instantSchema,
  nextFraction,
  nextInteger,
  type World,
} from "@mister/core";
import { z } from "zod";
import { firstMarket } from "./contracts";
import { firstTactic } from "./new-career";
import { firstPlan } from "./plan";
import { type CommandHandlers, defineCommand, processCommand } from "./processor";

// Synthetic commands for tests, apart from the game's own in commands.ts.

const day = 86_400_000;
const country = entityIdSchemas.country.parse("TST-COUNTRY-1");

export const testHandlers: CommandHandlers = new Map([
  [
    "AdvanceDays",
    defineCommand({
      payload: z.strictObject({ days: z.int().min(1).max(365) }),
      execute(career, { days }, context) {
        const weather = context.random("weather");
        let clock = career.clock;
        for (let i = 0; i < days; i++) {
          clock = instantSchema.parse(clock + day);
          context.emit({ at: clock, type: "DayStarted", payload: { rain: nextFraction(weather) } });
        }
        return { clock, changes: [] };
      },
    }),
  ],
  [
    "AddPerson",
    defineCommand({
      payload: z.strictObject({ name: z.string().min(1) }),
      execute(career, { name }, context) {
        const id = context.newId("person");
        const month = String(nextInteger(context.random("people"), 1, 12)).padStart(2, "0");
        context.emit({ at: career.clock, type: "PersonAdded", payload: { id } });
        if (Object.values(career.world.people).some((person) => person.name === name)) {
          return { error: { reason: "nameTaken", field: "payload.name" } };
        }
        const person = {
          id,
          name,
          birthDate: calendarDateSchema.parse(`2000-${month}-01`),
          nationalities: [country],
        };
        const people = { ...career.world.people, [id]: person };
        return {
          world: { ...career.world, people },
          changes: [{ entity: "person", id }],
        };
      },
    }),
  ],
]);

const emptyWorld: World = {
  countries: {},
  regions: {},
  cities: {},
  stadiums: {},
  clubs: {},
  teams: {},
  people: {},
  players: {},
  contracts: {},
};

export function createTestCareer(seed = "seed"): Career {
  return careerSchema.parse({
    schemaVersion: 7,
    engineVersion,
    id: "00000000-0000-4000-8000-000000000001",
    seed,
    database: { id: "test", version: "1.0.0" },
    packs: [],
    managerId: "TST-PERSON-1",
    teamId: null,
    plan: firstPlan({ world: emptyWorld, teamId: null }, firstTactic),
    match: null,
    market: firstMarket(emptyWorld),
    clock: 1_798_761_600_000, // 2027-01-01T00:00:00Z
    revision: 0,
    nextEntityNumber: 1,
    nextEventSequence: 1,
    queue: [],
    messages: [],
    random: {},
    receipts: [],
    competitions: [],
    editions: [],
    world: emptyWorld,
  });
}

/** A valid message for the career's current revision. `number` makes its commandId unique. */
export function testCommand(career: Career, number: number, type: string, payload: unknown) {
  return {
    commandId: `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
    careerId: career.id,
    expectedRevision: career.revision,
    type,
    payload,
  };
}

/** Whether the calendar stopped only for the market, or for the contracts in the middle of the year. */
export function isMarketStop({ clock, messages }: Career): boolean {
  const last = messages.at(-1);
  if (last?.at !== clock) return false;
  return (
    Boolean(last.deal) || (last.type === "contractsEnding" && new Date(clock).getMonth() === 6)
  );
}

/** Plays a fixed sequence and returns the final career and every response as JSON. */
export function playTestSequence({ seed = "seed", sendTwice = false } = {}): string {
  let career = createTestCareer(seed);
  const responses: CommandResponse[] = [];
  for (let number = 1; number <= 30; number++) {
    const command =
      number % 3 === 0
        ? testCommand(career, number, "AddPerson", { name: `Person ${number}` })
        : testCommand(career, number, "AdvanceDays", { days: number });
    const result = processCommand(career, testHandlers, command);
    career = result.career;
    if (sendTwice) career = processCommand(career, testHandlers, command).career;
    responses.push(result.response);
  }
  return JSON.stringify({ career, responses });
}
