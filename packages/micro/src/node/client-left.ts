/**
 * The error of a body whose client left before all of it was sent. That is
 * nobody's fault here, and nothing to log: the application has no error, and
 * the client no use for an answer. So it has a 4xx status and a text meant for
 * the client, which the core answers without an entry in the log. What a
 * handler throws itself stays an error, whether the client is there or not.
 */

import { HttpError } from "../problem.js";

const LEFT = Symbol("left");

export function clientLeft(cause?: unknown): Error {
  const error = new HttpError(
    400,
    "The client closed the connection before sending the whole body.",
  );
  return Object.assign(error, { cause, [LEFT]: true });
}

export const isClientLeft = (error: unknown): boolean =>
  (error as { [LEFT]?: true } | null | undefined)?.[LEFT] === true;
