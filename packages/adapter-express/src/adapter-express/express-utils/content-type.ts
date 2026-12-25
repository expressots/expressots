import type { Response } from "express";

/**
 * Call before the framework sends what a handler has returned, through
 * `res.send()`, `res.json()` or `res.render()`, so that the type the handler
 * has set reaches the client.
 *
 * From 5.3.0 on, Express replaces a type that is a list by `text/html`, for
 * every value it sends as text: a string, and all that becomes JSON. So a
 * list becomes its first entry, and an empty type goes, for Express to set
 * its default for the value. A type that is a string stays as it is.
 *
 * @param res - The response about to be sent.
 */
export function settleContentType(res: Response): void {
  const set = res.getHeader("Content-Type");
  if (set === undefined) return;
  const type = Array.isArray(set) ? set[0] : set;
  if (type === undefined || type === "") {
    res.removeHeader("Content-Type");
  } else if (type !== set) {
    res.setHeader("Content-Type", type);
  }
}
