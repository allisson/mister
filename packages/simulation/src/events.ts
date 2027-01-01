import {
  type Career,
  calendarDateSchema,
  careerTitle,
  dateOfDay,
  localDay,
  nextYearly,
  type ScheduledEvent,
  type World,
  type YearlyEvent,
} from "@mister/core";
import { closeEditions, playMatches, startEditions } from "./editions";
import type { CommandContext } from "./processor";

export interface EventDefinition {
  /** At the same moment the lowest goes first: who can play, then matches, tables and notices. */
  priority: number;
  /** Hands control back to the user. A manager on holiday only returns for what is required. */
  stop?: "notice" | "required";
  /**
   * `career` is at the moment of the event, but what other events changed in the context is only
   * there. Returns the new world when it changes.
   */
  run(career: Career, event: ScheduledEvent, context: CommandContext): World | undefined;
}
export type EventDefinitions = ReadonlyMap<string, EventDefinition>;

/** The manager's players whose contract ends by the last day of `year`. */
export function endingContracts({ world, teamId }: Career, year: string) {
  const squad = new Set(teamId ? world.teams[teamId]?.squad : []);
  return Object.values(world.contracts)
    .filter(({ personId, end }) => squad.has(personId) && end.slice(0, 4) <= year)
    .map(({ personId }) => personId);
}

export function yearOf({ at }: { at: ScheduledEvent["at"] }, timeZone: string): string {
  return dateOfDay(localDay(at, timeZone)).slice(0, 4);
}

/** Happens every year and always leaves a message. */
function yearly(type: YearlyEvent, priority: number, run: EventDefinition["run"]) {
  const definition: EventDefinition = {
    priority,
    stop: "notice",
    run(career, event, context) {
      const { timeZone } = careerTitle(career);
      const personIds = type === "newYear" ? [] : endingContracts(career, yearOf(event, timeZone));
      context.messages.push({
        id: context.newNumber(),
        at: event.at,
        type,
        personIds,
        read: false,
      });
      const at = nextYearly(type, event.at, timeZone);
      context.queue.push({ id: context.newNumber(), at, type });
      return run(career, event, context);
    },
  };
  return [type, definition] as const;
}

export const gameEvents: EventDefinitions = new Map([
  yearly("contractsEnding", 90, () => undefined),
  // shortcut: clubs renew every contract for a year, until the market of phase 14 decides it.
  yearly("contractsRenewed", 10, ({ world, ...career }, event) => {
    const year = yearOf(event, careerTitle({ world, ...career }).timeZone);
    const end = calendarDateSchema.parse(`${Number(year) + 1}-12-31`);
    const contracts = Object.entries(world.contracts).map(([id, contract]) => [
      id,
      contract.end.slice(0, 4) <= year ? { ...contract, end } : contract,
    ]);
    return { ...world, contracts: Object.fromEntries(contracts) };
  }),
  yearly("newYear", 90, (career, _, context) => {
    startEditions(career, context);
    return undefined;
  }),
  /** Every match that ends at this moment, in every edition. */
  [
    "matches",
    {
      priority: 50,
      run(career, _, context) {
        playMatches(career, context);
        return undefined;
      },
    },
  ],
  [
    "editionEnd",
    {
      priority: 60,
      stop: "notice",
      run(career, _, context) {
        closeEditions(career, context);
        return undefined;
      },
    },
  ],
  /** The club of the manager has just played. The score is in the edition, not in a message. */
  ["managerMatch", { priority: 90, stop: "notice", run: () => undefined }],
]);
