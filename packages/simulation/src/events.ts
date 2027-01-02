import {
  type Career,
  careerTitle,
  dateOfDay,
  localDay,
  type Message,
  nextYearly,
  type ScheduledEvent,
  type World,
  type YearlyEvent,
} from "@mister/core";
import { closeEditions, playMatches, startEditions } from "./editions";
import { endContracts, runMarket } from "./market";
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

type Notices = Pick<Message, "type" | "personIds">[];

/** Happens every year and always leaves a message. */
function yearly(
  type: YearlyEvent,
  priority: number,
  run: (
    career: Career,
    event: ScheduledEvent,
    context: CommandContext,
  ) => {
    world?: World;
    notices: Notices;
  },
) {
  const definition: EventDefinition = {
    priority,
    stop: "notice",
    run(career, event, context) {
      const { world, notices } = run(career, event, context);
      for (const notice of notices) {
        context.messages.push({ id: context.newNumber(), at: event.at, ...notice, read: false });
      }
      const at = nextYearly(type, event.at, careerTitle(career).timeZone);
      context.queue.push({ id: context.newNumber(), at, type });
      return world;
    },
  };
  return [type, definition] as const;
}

const warnContracts = (career: Career, event: ScheduledEvent) => {
  const year = yearOf(event, careerTitle(career).timeZone);
  const personIds = endingContracts(career, year);
  return { notices: [{ type: "contractsEnding", personIds }] };
};

export const gameEvents: EventDefinitions = new Map([
  yearly("contractsHalfway", 90, warnContracts),
  yearly("contractsEnding", 90, warnContracts),
  // The name comes from when every contract was renewed by itself, and older careers have it queued.
  yearly("contractsRenewed", 10, (career, _, context) => {
    const { world, renewed, lost } = endContracts(career, context);
    const notices: Notices = [];
    if (lost.length > 0) notices.push({ type: "contractsEnded", personIds: lost });
    if (renewed.length > 0 || lost.length === 0) {
      notices.push({ type: "contractsRenewed", personIds: renewed });
    }
    return { world, notices };
  }),
  yearly("newYear", 90, (career, _, context) => {
    startEditions(career, context);
    return { notices: [{ type: "newYear", personIds: [] }] };
  }),
  /** Every morning: answers, deadlines and what the other clubs do. */
  ["market", { priority: 20, run: (career, _, context) => runMarket(career, context) }],
  ["marketNews", { priority: 92, stop: "notice", run: () => undefined }],
  /** Every match that ends at this moment, in every edition. */
  [
    "matches",
    {
      priority: 50,
      run(career, _, context) {
        return playMatches(career, context);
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
  /** The manager has a match now. The calendar waits until it is played. */
  ["kickoff", { priority: 95, stop: "notice", run: () => undefined }],
]);
