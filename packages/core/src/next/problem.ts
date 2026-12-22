/**
 * The answers this package writes itself: a problem document's body, and
 * sending a body the cheapest way the runtime has.
 */

import {
  ERROR_TYPE_BLANK,
  errorTypeUri,
  type ErrorTypeName,
} from "../error/error-type.js";

const RESPOND = Symbol.for("expressots.micro.respond");

/**
 * A problem document, as JSON. With no type name, its type says nothing
 * beyond the status.
 */
export function problem(
  type: ErrorTypeName | undefined,
  title: string,
  status: number,
  detail: string,
  instance: string,
  errorCode: string,
  errors?: ReadonlyArray<unknown>,
): string {
  return JSON.stringify({
    type: type ? errorTypeUri(type) : ERROR_TYPE_BLANK,
    title,
    status,
    detail,
    instance,
    errorCode,
    errors,
  });
}

/** Send a body: with micro's light response on Node, a `Response` elsewhere. */
export function send(
  request: Request,
  body: string,
  status: number,
  headers: Record<string, string>,
): Response {
  const respond = (request as unknown as Record<symbol, unknown>)[RESPOND];
  return typeof respond === "function"
    ? respond.call(request, body, status, headers)
    : new Response(body, { status, headers });
}
