/**
 * One request header, without the object of all of them. Node builds
 * `req.headers` the first time it is read, about 1 µs for a browser's, and its
 * newer versions no longer read it themselves.
 *
 * Whether it was built is kept under a symbol of Node's own. Where there is
 * none, or once the object is there and can have been changed, it is asked.
 */

import { IncomingMessage } from "node:http";

const [BUILT, COUNT] = ((): Array<symbol | undefined> => {
  try {
    const symbols = Object.getOwnPropertySymbols(new IncomingMessage(null as never));
    return ["kHeaders", "kHeadersCount"].map((name) =>
      symbols.find(({ description }) => description === name),
    );
  } catch {
    return [];
  }
})();

/** Names and values in turn, as they came, while `req.headers` is still to be built from them. */
export function unbuiltHeaders(req: IncomingMessage): Array<string> | undefined {
  if (!BUILT || !COUNT) return undefined;
  const { [BUILT]: built, [COUNT]: count } = req as unknown as Record<symbol, unknown>;
  // Fewer than came are counted beyond the server's `maxHeadersCount`.
  return built === null && count === req.rawHeaders.length && !Object.hasOwn(req, "headers")
    ? req.rawHeaders
    : undefined;
}

/** What `req.headers[name]` is. `name` is in lower case. */
export function headerOf(req: IncomingMessage, name: string): string | Array<string> | undefined {
  const raw = unbuiltHeaders(req);
  // Node's object keeps an array under one, and nothing under the other.
  if (!raw || name === "set-cookie" || name === "__proto__") return req.headers[name];
  let value: string | undefined;
  for (let i = 0; i < raw.length; i += 2) {
    const field = raw[i];
    if (field.length === name.length && field.toLowerCase() === name) {
      // Whether a repeated one is joined or dropped is for Node to say.
      if (value !== undefined) return req.headers[name];
      value = raw[i + 1];
    }
  }
  return value;
}
