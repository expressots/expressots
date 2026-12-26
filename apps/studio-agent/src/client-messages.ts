/**
 * What a Studio client asks the agent over its socket.
 *
 * Every handler of a client's message is registered with
 * {@link onClientMessage}, which answers and logs one that fails.
 */

import type { Socket } from "socket.io";
import type { WSMessageType } from "./types/index.js";

/** The fields of a message, unread: a client may send anything. */
export type MessageFields = Record<string, unknown>;

/** What a client asks for and does not get. Its text is sent to the client. */
export class RefusedMessage extends Error {}

/** A message the agent cannot read. */
export class UnreadableMessage extends RefusedMessage {}

/**
 * Register the handler of a client's message. What it throws, or its
 * promise rejects with, becomes an answer to the client.
 *
 * @param handler - Gets the message's fields, `{}` when it has none.
 */
export function onClientMessage(
  socket: Socket,
  event: string,
  handler: (fields: MessageFields) => void | Promise<void>,
): void {
  // Named, so that a test can tell it from one registered another way.
  const answerClientMessage = (payload: unknown): Promise<void> => {
    const fields =
      typeof payload === "object" && payload !== null
        ? (payload as MessageFields)
        : {};
    return guarded(
      `answering "${event}"`,
      () => handler(fields),
      (error) => {
        const { type, data } = failureAnswer(event, fields, error);
        socket.emit("message", { type, timestamp: Date.now(), data });
      },
    );
  };
  socket.on(event, answerClientMessage);
}

/**
 * Do some work, and log one line when it fails. The promise never rejects,
 * so nobody has to wait for it.
 *
 * The error's own text is neither logged nor sent: that of `JSON.parse`, for
 * one, quotes what it read, which may be a recorded request.
 *
 * @param what - Names the work in the log: `answering "replay"`.
 * @param onFailure - Told why, in a sentence that a client may read.
 */
export async function guarded(
  what: string,
  work: () => unknown,
  onFailure?: (error: string) => void,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    try {
      if (error instanceof RefusedMessage) {
        onFailure?.(error.message);
        return;
      }
      console.error(
        `[Studio] Error ${what}: ${kindOf(error)} (its text is left out, as it may quote a recorded request)`,
      );
      onFailure?.(`The agent failed ${what}. Its log names the kind of error.`);
    } catch {
      // Neither the log nor the client can be told.
    }
  }
}

/** A field that has to be text, and not empty unless `mayBeEmpty`. */
export function textField(
  fields: MessageFields,
  name: string,
  mayBeEmpty = false,
): string {
  const value = fields[name];
  if (typeof value === "string" && (mayBeEmpty || value)) return value;
  throw new UnreadableMessage(
    `"${name}" has to be text${mayBeEmpty ? "" : " that is not empty"}.`,
  );
}

/** A field that has to be `true` or `false`. */
export function booleanField(fields: MessageFields, name: string): boolean {
  const value = fields[name];
  if (typeof value === "boolean") return value;
  throw new UnreadableMessage(`"${name}" has to be true or false.`);
}

/**
 * A `limit` or an `offset`: a whole number of 0 or more, up to `max`, and
 * `fallback` for anything else. SQLite refuses a fraction, and reads a
 * negative limit as none. A `limit` of 0 has always meant the default.
 */
export function countField(
  value: unknown,
  fallback: number,
  max: number = Number.MAX_SAFE_INTEGER,
): number {
  return Number.isSafeInteger(value) && (value as number) > 0
    ? Math.min(value as number, max)
    : fallback;
}

/** `TypeError`, or `Error ERR_SQLITE_ERROR` when the error has a code. */
function kindOf(error: unknown): string {
  if (!(error instanceof Error)) return "a value that is no Error";
  const { name, code } = error as NodeJS.ErrnoException;
  const known = /^\w{1,40}$/;
  return [name, code]
    .filter((part) => typeof part === "string" && known.test(part))
    .join(" ");
}

/**
 * The answer to a message whose handler failed: of the type the client waits
 * for where that type can say so, else `error`.
 */
function failureAnswer(
  event: string,
  fields: MessageFields,
  error: string,
): { type: WSMessageType; data: MessageFields } {
  const failed = { success: false, error };
  const echoed = (name: string): string => {
    const value = fields[name];
    return typeof value === "string" ? value : "";
  };
  const ran = { exitCode: null, durationMs: 0, command: "", summary: error };

  switch (event) {
    case "replay":
      return { type: "replay_result", data: failed };
    case "api_request":
      return { type: "api_response", data: { id: echoed("id"), ...failed } };
    case "get_openapi_drift":
      return { type: "openapi_drift", data: failed };
    case "get_coverage_source":
      return {
        type: "coverage_source",
        data: {
          relPath: echoed("relPath"),
          content: null,
          uncoveredLines: [],
          partialBranchLines: [],
          ...failed,
        },
      };
    case "run_coverage":
      return { type: "coverage_run_result", data: { ...ran, ...failed } };
    case "apply_security_fix":
      return {
        type: "fix_result",
        data: { targetId: echoed("targetId"), ...ran, ...failed },
      };
    default:
      return { type: "error", data: { event, ...failed } };
  }
}
