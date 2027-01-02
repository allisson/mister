import {
  type Accepted,
  type Career,
  type Change,
  type CommandError,
  type CommandResponse,
  careerEntityId,
  commandIdSchema,
  commandSchema,
  createRandomState,
  type Edition,
  type EntityId,
  type EntityKind,
  type Market,
  type Message,
  messageLimit,
  type RandomState,
  type ScheduledEvent,
  type WorldEvent,
} from "@mister/core";
import type { z } from "zod";
import type { PlayedMatch } from "./match-record";

// A retry older than this is still refused, because its expected revision is stale.
const receiptLimit = 100;

export interface CommandContext {
  /** Random stream of one domain or match. Its progress is saved only if the command is accepted. */
  random(stream: string): RandomState;
  newId<K extends EntityKind>(kind: K): EntityId<K>;
  /** An ID for what is not an entity, such as a scheduled event or a message. */
  newNumber(): number;
  emit(event: Omit<WorldEvent, "sequence">): void;
  /** Copies to change in place, saved only if the command is accepted. Replace items, not fields. */
  queue: ScheduledEvent[];
  messages: Message[];
  editions: Edition[];
  market: Market;
  /** The manager is on holiday, and the assistant decides. */
  isAway?: boolean;
  /** The match of the manager, when this command played it. */
  own?: PlayedMatch;
}

export type CommandOutcome =
  | (Partial<Pick<Career, "world" | "clock" | "plan" | "match">> & { changes: Change[] })
  | { error: CommandError };

export interface CommandHandler<Payload extends z.ZodType = z.ZodType> {
  payload: Payload;
  /** Must not modify `career`: returns the new world or clock, or an error that changes nothing. */
  execute(career: Career, payload: z.output<Payload>, context: CommandContext): CommandOutcome;
}

/** Infers the type that `execute` receives from the payload schema. */
export function defineCommand<Payload extends z.ZodType>(
  handler: CommandHandler<Payload>,
): CommandHandler {
  return handler as unknown as CommandHandler;
}

export type CommandHandlers = ReadonlyMap<string, CommandHandler>;

export interface ProcessResult {
  career: Career;
  response: CommandResponse;
}

/** Applies one untrusted message. A rejected command returns the same career object. */
export function processCommand(
  career: Career,
  handlers: CommandHandlers,
  message: unknown,
): ProcessResult {
  const reject = (commandId: unknown, error: CommandError): ProcessResult => ({
    career,
    response: {
      status: "rejected",
      commandId: commandIdSchema.safeParse(commandId).data ?? null,
      revision: career.revision,
      error,
    },
  });

  const parsed = commandSchema.safeParse(message);
  if (!parsed.success) {
    const commandId = (message as { commandId?: unknown } | null | undefined)?.commandId;
    return reject(commandId, { reason: "invalidCommand", ...fieldOf(parsed.error) });
  }
  const command = parsed.data;
  const { commandId } = command;
  if (command.careerId !== career.id) {
    return reject(commandId, { reason: "wrongCareer", field: "careerId" });
  }

  const content = JSON.stringify(command);
  const receipt = career.receipts.find(({ response }) => response.commandId === commandId);
  if (receipt) {
    return receipt.command === content
      ? { career, response: receipt.response }
      : reject(commandId, { reason: "commandIdReused", field: "commandId" });
  }
  if (command.expectedRevision !== career.revision) {
    return reject(commandId, { reason: "staleRevision", field: "expectedRevision" });
  }

  const handler = handlers.get(command.type);
  if (!handler) return reject(commandId, { reason: "unknownCommand", field: "type" });
  const payload = handler.payload.safeParse(command.payload);
  if (!payload.success) {
    return reject(commandId, { reason: "invalidPayload", ...fieldOf(payload.error, "payload") });
  }

  const random = { ...career.random };
  const used = new Set<string>();
  let { nextEntityNumber, nextEventSequence } = career;
  const events: WorldEvent[] = [];
  const queue = [...career.queue];
  const messages = [...career.messages];
  const editions = [...career.editions];
  const { deals, watched, marks } = career.market;
  const market = { ...career.market, deals: [...deals], watched, marks: { ...marks } };
  const outcome = handler.execute(career, payload.data, {
    random(stream) {
      let state = random[stream];
      if (!state || !used.has(stream)) {
        state = state ? [...state] : createRandomState(career.seed, stream);
        random[stream] = state;
        used.add(stream);
      }
      return state;
    },
    newId: (kind) => careerEntityId(kind, nextEntityNumber++),
    newNumber: () => nextEntityNumber++,
    queue,
    messages,
    editions,
    market,
    emit: (event) => {
      events.push({ sequence: nextEventSequence++, ...event });
    },
  });
  if ("error" in outcome) return reject(commandId, outcome.error);

  const revision = career.revision + 1;
  const response: Accepted = {
    status: "accepted",
    commandId,
    revision,
    events,
    changes: outcome.changes,
  };
  return {
    career: {
      ...career,
      world: outcome.world ?? career.world,
      clock: outcome.clock ?? career.clock,
      plan: outcome.plan ?? career.plan,
      match: outcome.match === undefined ? career.match : outcome.match,
      market,
      revision,
      nextEntityNumber,
      nextEventSequence,
      queue,
      messages: messages.slice(-messageLimit),
      editions,
      random,
      receipts: [...career.receipts, { command: content, response }].slice(-receiptLimit),
    },
    response,
  };
}

function fieldOf(error: z.ZodError, prefix?: string): { field?: string } {
  const path = [...(prefix ? [prefix] : []), ...(error.issues[0]?.path ?? [])].join(".");
  return path ? { field: path } : {};
}
