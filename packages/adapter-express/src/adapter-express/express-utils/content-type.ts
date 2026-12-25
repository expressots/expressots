import type { Response } from "express";

/**
 * Call before `res.send()` of a value the framework sends for the
 * application, so that the type the handler has set reaches the client.
 *
 * For a string, `res.send()` knows only a type that is a string itself, and
 * replaces any other by `text/html`. So a list becomes its first entry, and
 * an empty type goes, for Express to set its default.
 *
 * @param res - The response about to be sent.
 * @param value - What it is sent with. Only a string is looked at.
 */
export function settleContentType(res: Response, value: unknown): void {
  if (typeof value !== "string") return;
  const set = res.getHeader("Content-Type");
  if (set === undefined) return;
  const type = Array.isArray(set) ? set[0] : set;
  if (type === undefined || type === "") {
    res.removeHeader("Content-Type");
  } else if (type !== set) {
    res.setHeader("Content-Type", type);
  }
}
