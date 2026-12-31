/**
 * What becomes of a request's body that nobody reads, because the handler
 * answers without it, cancels it, or it is over the limit. Node would read
 * all of it before the connection's next request. Here a small rest is read
 * and dropped, and the connection is kept. A large one costs the connection:
 * the answer says `Connection: close`, and a client that still sends is given
 * the time to read it, as closing at once would reset the connection and
 * could take the answer with it.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { unbuiltHeaders } from "./raw-headers.js";

/**
 * Up to this many bytes are read for the sake of the connection, as Go's
 * server does: dropped, or kept for whoever still holds the body.
 */
const KEEP = 256 * 1024;
/** Past those, as many are read, for as long, while the client may still read the answer. */
const LINGER_BYTES = 64 * 1024 * 1024;
const LINGER_TIME = 30_000;

/** Bun and Deno have servers of their own under `node:http`, which see to their connections. */
export const ON_NODE = !process.versions.bun && !("Deno" in globalThis);

/** On a request: its body's rest is wanted by nobody. `true` where it was over the limit. */
const UNWANTED = Symbol("unwanted");
/** On a request: its answer is out, while something still reads the body. */
const ANSWERED = Symbol("answered");
/** On a full request's body: whether something holds its stream, and may read it later. */
const HELD = Symbol("held");
/** On a socket: the last request answered before its body was there. */
const UNREAD = Symbol("unread");
/** On a socket: no more requests are taken from it. */
const CLOSING = Symbol("closing");
/** On a socket: the answer is out, and only the body's rest still comes. */
const LINGERING = Symbol("lingering");

type Request = IncomingMessage & {
  [UNWANTED]?: boolean;
  [ANSWERED]?: true;
  [HELD]?: () => boolean;
};
type Connection = Socket & { [UNREAD]?: Request; [CLOSING]?: true; [LINGERING]?: true };

/** Whether the connection was told to close: a request that still comes on it is not answered. */
export const isClosing = (req: IncomingMessage): boolean =>
  (req.socket as Connection | undefined)?.[CLOSING] === true;

/** Whether the connection is open only for a client that has its answer and still sends. */
export const isLingering = (socket: Socket): boolean => (socket as Connection)[LINGERING] === true;

/** Have `held` say whether something may read the body later, though nothing has begun to. */
export function holdBody(req: IncomingMessage, held: () => boolean): void {
  (req as Request)[HELD] = held;
}

/** Nobody wants the rest of this body. It waits in the socket until the answer is out. */
export function dropBody(req: IncomingMessage, overLimit: boolean): void {
  const request = req as Request;
  request[UNWANTED] = overLimit;
  if (req.complete || !ON_NODE) req.resume();
  else if (request[ANSWERED]) drain(request);
  else req.pause();
}

/** The body's length as declared: 0 for none, `Infinity` where only its end will tell. */
export function declaredLength(req: IncomingMessage): number {
  const raw = unbuiltHeaders(req);
  if (!raw) {
    const { "content-length": length, "transfer-encoding": coding } = req.headers;
    return coding === undefined ? Number(length ?? 0) : Infinity;
  }
  let length = 0;
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i];
    if (name.length === 14 && name.toLowerCase() === "content-length") length = Number(raw[i + 1]);
    else if (name.length === 17 && name.toLowerCase() === "transfer-encoding") return Infinity;
  }
  return length;
}

const isUntouched = (req: Request): boolean =>
  req.readableFlowing === null && !req.complete && !req[HELD]?.();

/** To call before an answer's head is written: decides what becomes of a body still to come. */
export function settleBody(req: IncomingMessage, res: ServerResponse): void {
  const request = req as Request;
  if (!ON_NODE) {
    if (request[UNWANTED]) res.shouldKeepAlive = false;
    return;
  }
  if (req.complete) {
    if (request[UNWANTED] !== undefined) req.resume();
    return;
  }
  const length = declaredLength(req);
  // An HTTP/2 stream ends without its connection.
  if (length === 0 || req.httpVersionMajor !== 1) return;
  const socket = req.socket as Connection;
  if (typeof socket?.destroySoon !== "function") return;
  if (socket[UNREAD] === request) return; // settled for an answer that could not be sent

  if (socket[UNREAD] === undefined) {
    socket.destroySoon = destroyAfterBody;
    socket.once("close", endUnread);
  }
  socket[UNREAD] = request;
  const untouched = isUntouched(request);
  const unwanted = request[UNWANTED] !== undefined;
  // Without a declared length, only a body over the limit is known to be large.
  if (length === Infinity ? request[UNWANTED] : length > KEEP && (untouched || unwanted)) {
    res.shouldKeepAlive = false;
    socket[CLOSING] = true;
  }
  // Before Node's own listener, which would read all of it, and drop what is
  // still to come of a small body, too, that something began to read just now.
  res.prependListener("finish", () => {
    if (request[UNWANTED] !== undefined || isUntouched(request)) return drain(request);
    request[ANSWERED] = true;
    // Who holds the body may read on only later, or never. Asked for more than
    // there is, Node drops nothing and takes in up to this much meanwhile, so
    // that the connection's next request need not wait for the reader.
    if (!req.complete) req.read(KEEP);
  });
}

/** Read and drop the rest, up to where it costs the connection, and then up to where it ends. */
function drain(req: Request): void {
  if (req.complete || req.destroyed) return void req.resume();
  const socket = req.socket as Connection;
  let total = 0;
  const count = (chunk: Buffer | null): void => {
    total += chunk?.byteLength ?? 0;
    if (total > KEEP) linger(socket, req);
    // The client is held up from here on. It can read its answer until the time is up.
    if (total > LINGER_BYTES) req.pause();
  };
  // Read by hand once: Node drops, uncounted, what nobody has asked for.
  count(req.read() as Buffer | null);
  req.on("data", count);
  if (total <= LINGER_BYTES) req.resume();
}

/** End our side of the connection, and close it once the body is over, or its time. */
function linger(socket: Connection, req: Request): void {
  if (socket[LINGERING]) return;
  socket[LINGERING] = socket[CLOSING] = true;
  req.once("end", () => socket.destroySoon());
  socket.end(() => {
    if (socket.destroyed) return;
    const timer = setTimeout(() => socket.destroy(), LINGER_TIME);
    socket.once("close", () => clearTimeout(timer));
  });
}

/**
 * For a socket that closed: the body still to come ends as an unanswered
 * request's does. Node forgets a request once its answer is out, and whoever
 * reads the body after that, in `waitUntil()`, would wait for ever.
 */
function endUnread(this: Connection): void {
  const req = this[UNREAD];
  if (req && !req.complete) req.destroy();
}

/** A socket's `destroySoon()`, which Node calls after the last answer: not while a body still comes. */
function destroyAfterBody(this: Connection): void {
  const req = this[UNREAD];
  if (req && !req.complete && !req.destroyed && !this.destroyed) return linger(this, req);
  delete (this as Partial<Connection>).destroySoon; // the class's own is back
  this.destroySoon();
}
