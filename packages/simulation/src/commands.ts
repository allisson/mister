import {
  type Career,
  type CommandError,
  type CommandResponse,
  calendarDateSchema,
  careerTitle,
  dayNumber,
  engineVersion,
  type Instant,
  instantSchema,
  localDay,
  matchChangesSchema,
  morning,
  type ScheduledEvent,
} from "@mister/core";
import { z } from "zod";
import { recover } from "./condition";
import { matchEnd } from "./editions";
import { type EventDefinition, type EventDefinitions, gameEvents } from "./events";
import { marketHandlers } from "./market-commands";
import { setPlan, withoutStrangers } from "./plan";
import { type CommandContext, type CommandHandlers, defineCommand } from "./processor";
import { matchProblems, pendingMatch, playOwn, type SeasonMatch } from "./season-match";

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

/** Everything that happens up to `end`. With `stops`, only until the first one. */
function runEvents(
  career: Career,
  definitions: EventDefinitions,
  end: Instant,
  context: CommandContext,
  stops: (stop: EventDefinition["stop"]) => boolean,
) {
  let { world } = career;
  let clock = end;
  let stopped = false;
  for (;;) {
    const event = takeNext(context.queue, definitions, clock);
    if (!event) return { world, clock, stopped };
    const { stop, run } = definitionOf(definitions, event.type);
    context.emit({ at: event.at, type: event.type, payload: { id: event.id } });
    world = run({ ...career, world, clock: event.at }, event, context) ?? world;
    if (stops(stop)) {
      stopped = true;
      // A damaged queue must not turn the clock back.
      clock = instantSchema.parse(Math.max(event.at, career.clock));
    }
  }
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
      if (pendingMatch(career)) return { error: { reason: "matchPending" } };
      const { timeZone } = careerTitle(career);
      const today = localDay(career.clock, timeZone);
      const until = holidayUntil && dayNumber(holidayUntil);
      if (until !== null && (until <= today || until > today + holidayLimit)) {
        return { error: { reason: "invalidDate", field: "payload.holidayUntil" } };
      }
      const end = morning(today + 1, timeZone);
      context.isAway = until !== null;
      const ran = runEvents(
        career,
        definitions,
        end,
        context,
        (stop) => stop === "required" || (stop !== undefined && !holidayUntil),
      );
      const stopped = ran.stopped || until === today + 1;
      const { clock } = ran;
      const world = clock === end ? recover(ran.world) : ran.world;
      context.emit({ at: clock, type: "DayAdvanced", payload: { stopped } });
      return { world, clock, plan: withoutStrangers({ ...career, world }), changes: [] };
    },
  });
}

/** The match that the manager can play now, or why there is none. */
function playable(career: Career): SeasonMatch | { error: CommandError } {
  const pending = pendingMatch(career);
  if (!pending) return { error: { reason: "noMatch" } };
  // Once it starts, the lineup of the kickoff is the one that counts.
  if (!isOpen(career) && matchProblems(career).length > 0) {
    return { error: { reason: "lineupProblem" } };
  }
  return pending;
}

/** Whether the manager left a match halfway that can still go on. */
export const isOpen = ({ match }: Career) => match?.engineVersion === engineVersion;

/** Kicks off the pending match, to be watched. It only ends with PlayMatch. */
const startMatch = defineCommand({
  payload: z.strictObject({}),
  execute(career) {
    const found = playable(career);
    if ("error" in found) return found;
    if (isOpen(career)) return { error: { reason: "matchStarted" } };
    const match = {
      engineVersion,
      plan: career.plan,
      changes: [],
      watched: null,
      score: { home: 0, away: 0 },
    };
    return { match, changes: [] };
  },
});

/** Plays the pending match to the end, watched or not, and everything else until then. */
const playMatch = defineCommand({
  payload: z.strictObject({ changes: matchChangesSchema }),
  execute(career, { changes }, context) {
    const found = playable(career);
    if ("error" in found) return found;
    const plan = (isOpen(career) && career.match?.plan) || career.plan;
    const own = playOwn(career, found, plan, changes);
    if (!own) return { error: { reason: "invalidChange", field: "payload.changes" } };
    context.own = own;
    const { world, clock } = runEvents(
      career,
      gameEvents,
      matchEnd(found.match),
      context,
      () => false,
    );
    context.emit({ at: clock, type: "MatchPlayed", payload: { score: own.record.score } });
    return { world, clock, match: null, changes: [] };
  },
});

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
  ["StartMatch", startMatch],
  ["PlayMatch", playMatch],
  ...marketHandlers,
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
