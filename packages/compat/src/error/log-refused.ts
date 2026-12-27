import type { Request } from "express";
import { Logger } from "../provider/logger/logger.provider.js";
import { isProductionEnvironment } from "./environment.js";
import {
  BROKEN_BODY,
  messageOf,
  problemInstance,
  statusOfError,
  textOf,
  unreadableRequest,
} from "./problem.js";

/** Line breaks and other characters that would let a text forge a log line. */
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]+/gu;

/** How much of an error's message is logged. */
const MESSAGE_LENGTH = 300;

/**
 * Log a request that is answered with a fixed text, as a body that the parser
 * refuses is: the answer does not say what the error was. It is a warning of
 * one line, as the application did not fail. Any other error is not logged
 * here. In production the parser's message about a broken body stays out, as
 * it quotes a piece of it.
 *
 * @param error - The error that was answered.
 * @param req - The request. One written by hand for a unit test may be missing.
 * @param context - The name the log line carries.
 * @internal
 */
export function logRefusedRequest(
  error: unknown,
  req: Request | undefined,
  context: string = "error-handler",
): void {
  const answer = unreadableRequest(error);
  if (answer === undefined) return;
  const { type, code } = error as { type?: unknown; code?: unknown };
  const production =
    isProductionEnvironment() || req?.app?.get?.("env") === "production";
  const message = answer === BROKEN_BODY && production ? "" : messageOf(error);
  const path = problemInstance(req?.originalUrl || req?.url);
  const request = ["Refused", req?.method, path, "with", statusOfError(error)];
  const reason = [textOf(type ?? code ?? ""), message]
    .filter(Boolean)
    .join(": ")
    .replace(CONTROL, " ")
    .slice(0, MESSAGE_LENGTH);
  // A logger of its own: one that is kept groups warnings of one kind.
  new Logger().warn(
    `${request.filter(Boolean).join(" ")}${reason && `: ${reason}`}`,
    context,
  );
}
