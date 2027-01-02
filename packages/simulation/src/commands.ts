import {
  type CommandResponse,
  calendarDateSchema,
  careerTitle,
  dayNumber,
  type Instant,
  instantSchema,
  localDay,
  morning,
  type ScheduledEvent,
} from "@mister/core";
import { z } from "zod";
import { type EventDefinitions, gameEvents } from "./events";
import { setPlan } from "./plan";
import { type CommandHandlers, defineCommand } from "./processor";

/** A holiday ends at most this many days ahead. */
export const holidayLimit = 366;

function definitionOf(definitions: EventDefinitions, type: string) {
  const definition = definitions.get(type);
  if (!definition) throw new Error(`Unknown event ${type}`);
  return definition;
}

/** Removes and returns the next event up to `end`, by time, priority and ID. */
function takeNext(queue: ScheduledEvent[], definitions: EventDefinitions, end: Instant) {
  const priority = ({ type }: ScheduledEvent) => definitionOf(definitions, type).priority;
  let next: ScheduledEvent | undefined;
  for (const event of queue) {
    if (event.at > end) continue;
    const order = next
      ? event.at - next.at || priority(event) - priority(next) || event.id - next.id
      : -1;
    if (order < 0) next = event;
  }
  if (next) queue.splice(queue.indexOf(next), 1);
  return next;
}

/**
 * Goes to the next morning, or to the first event that stops. Everything at the moment of the stop
 * still happens, so resuming never finds half of it done.
 */
export function advanceDay(definitions: EventDefinitions) {
  return defineCommand({
    payload: z.strictObject({
      /** The day the manager comes back. Until then notices do not stop the game. */
      holidayUntil: calendarDateSchema.nullable(),
    }),
    execute(career, { holidayUntil }, context) {
      const { timeZone } = careerTitle(career);
      const today = localDay(career.clock, timeZone);
      const until = holidayUntil && dayNumber(holidayUntil);
      if (until !== null && (until <= today || until > today + holidayLimit)) {
        return { error: { reason: "invalidDate", field: "payload.holidayUntil" } };
      }
      let { world } = career;
      let clock = morning(today + 1, timeZone);
      let stopped = until === today + 1;
      for (;;) {
        const event = takeNext(context.queue, definitions, clock);
        if (!event) break;
        const { stop, run } = definitionOf(definitions, event.type);
        context.emit({ at: event.at, type: event.type, payload: { id: event.id } });
        world = run({ ...career, world, clock: event.at }, event, context) ?? world;
        if (stop === "required" || (stop && !holidayUntil)) {
          stopped = true;
          // A damaged queue must not turn the clock back.
          clock = instantSchema.parse(Math.max(event.at, career.clock));
        }
      }
      context.emit({ at: clock, type: "DayAdvanced", payload: { stopped } });
      return { world, clock, changes: [] };
    },
  });
}

/** What an accepted AdvanceDay did, or undefined for any other response. */
export function advancedDay(response: CommandResponse) {
  const event = response.status === "accepted" ? response.events.at(-1) : undefined;
  if (event?.type !== "DayAdvanced") return undefined;
  return { clock: event.at, stopped: (event.payload as { stopped: boolean }).stopped };
}

/** The commands of the game. */
export const gameHandlers: CommandHandlers = new Map([
  ["AdvanceDay", advanceDay(gameEvents)],
  ["SetPlan", setPlan],
  [
    "ReadMessages",
    defineCommand({
      payload: z.strictObject({ ids: z.array(z.int()).min(1) }),
      execute(_, { ids }, { messages }) {
        for (const id of ids) {
          const index = messages.findIndex((message) => message.id === id);
          const message = messages[index];
          if (!message) return { error: { reason: "messageNotFound", field: "payload.ids" } };
          messages[index] = { ...message, read: true };
        }
        return { changes: ids.map((id) => ({ entity: "message", id: String(id) })) };
      },
    }),
  ],
]);
