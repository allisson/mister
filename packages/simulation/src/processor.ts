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
  type EntityId,
  type EntityKind,
  type Instant,
  type RandomState,
  type World,
  type WorldEvent,
} from "@mister/core";
import type { z } from "zod";

// A retry older than this is still refused, because its expected revision is stale.
const receiptLimit = 100;

export interface CommandContext {
  /** Random stream of one domain or match. Its progress is saved only if the command is accepted. */
  random(stream: string): RandomState;
  newId<K extends EntityKind>(kind: K): EntityId<K>;
  emit(event: Omit<WorldEvent, "sequence">): void;
}

export type CommandOutcome =
  { world?: World; clock?: Instant; changes: Change[] } | { error: CommandError };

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

  const content = canonicalJson(command);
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
      revision,
      nextEntityNumber,
      nextEventSequence,
      random,
      receipts: [...career.receipts, { command: content, response }].slice(-receiptLimit),
    },
    response,
  };
}

/** JSON with sorted keys, so that equal content gives equal text. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_, item) =>
    typeof item === "object" && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
}

function fieldOf(error: z.ZodError, prefix?: string): { field?: string } {
  const path = [...(prefix ? [prefix] : []), ...(error.issues[0]?.path ?? [])].join(".");
  return path ? { field: path } : {};
}
