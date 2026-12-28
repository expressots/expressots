/**
 * How much one connection gets at a time. HTTP/1.1 lets a client send its next
 * requests before the first is answered, and Node hands on every one it has
 * read. Here a connection has {@link BOUND} of them taken, and then waits for
 * the first of those to be answered and for the event loop's next turn, in
 * which the other connections are served. Until then nothing more is read from
 * it, and what Node had read already waits in line. No request is dropped, and
 * the answers keep their order, which Node sees to.
 *
 * A request that finds the one before it answered costs one property read.
 */

import { AsyncResource } from "node:async_hooks";
import type { RequestListener, ServerResponse } from "node:http";
import type { Socket } from "node:net";

/** More than clients send ahead: the common ones send one request at a time, load tools 10 to 64. */
export const BOUND = 64;

/** On a socket: its {@link Line}, once a request came before the one ahead of it was answered. */
const LINE = Symbol("line");
/** On a response a fallback may be given: its request was taken, and a handler in there does not ask again. */
const TAKEN = Symbol("taken");

type Waiting = [...Parameters<RequestListener>, RequestListener];
type Connection = Socket & { [LINE]?: Line };

class Line {
  /** The first response of those taken last, and how many they are. */
  private first: ServerResponse | undefined;
  private taken = 0;
  private waiting: Array<Waiting> = [];
  /** Where the requests came in: one that waited must not see another's `AsyncLocalStorage`. */
  private scope: AsyncResource | undefined;

  constructor(private readonly socket: Socket) {
    // Each answer that waits for its turn may listen for the connection's end.
    // At most twice the bound do, so a real leak is still warned of.
    const most = socket.getMaxListeners();
    if (most > 0) socket.setMaxListeners(most + 2 * BOUND);
    // Node resumes the socket after each request it has read.
    socket.on("resume", () => {
      if (this.waiting.length > 0) socket.pause();
    });
  }

  /** Whether the request is to be answered now. Otherwise it is, later, by `answer`. */
  takes(...[req, res, answer]: Waiting): boolean {
    if (this.waiting.length === 0 && this.taken < BOUND) {
      if (this.taken++ === 0) this.first = res;
      return true;
    }
    if (this.waiting.push([req, res, answer]) === 1) {
      this.scope = new AsyncResource("ExpressoTSRequest");
      this.socket.pause();
      this.wait();
    }
    return false;
  }

  private wait(): void {
    const next = (): void => void setImmediate(() => this.go());
    const first = this.first as ServerResponse;
    if (first.writableFinished) next();
    else first.once("close", next);
  }

  private go(): void {
    const { scope, socket } = this;
    // The client left, or an answer ended the connection: nobody waits any more.
    if (!socket.writable) {
      this.waiting = [];
      return;
    }
    const batch = this.waiting.splice(0, BOUND);
    this.first = batch[0][1];
    this.taken = batch.length;
    for (const [req, res, answer] of batch) {
      (scope as AsyncResource).runInAsyncScope(answer, undefined, req, res);
    }
    if (this.waiting.length > 0) return this.wait();
    this.scope = undefined;
    // Not one that has become another protocol's, which reads it itself.
    if (socket.readableFlowing === false) socket.resume();
  }
}

/** Bun and Deno have servers of their own under `node:http`, which see to their connections. */
const ON_NODE = !process.versions.bun && !("Deno" in globalThis);

/**
 * `answer`, for as many requests of one connection at a time as leave room for
 * the others.
 *
 * @param handsOver - Whether it may give a request to a fallback, which can be
 *   such a listener too. One that waited there, behind requests that came after
 *   it, would wait for them, and they for its answer.
 */
export function inTurns(answer: RequestListener, handsOver: boolean): RequestListener {
  if (!ON_NODE) return answer;
  const taken: RequestListener = handsOver
    ? (req, res): void => {
        (res as { [TAKEN]?: true })[TAKEN] = true;
        answer(req, res);
      }
    : answer;
  return (req, res) => {
    // Node gives a response its socket when the one before it is done.
    if (res.socket !== null || (res as { [TAKEN]?: true })[TAKEN]) return answer(req, res);
    const socket = req.socket as Connection;
    // A test may give a response that is on no connection.
    if (typeof socket?.destroySoon !== "function") return answer(req, res);
    if ((socket[LINE] ??= new Line(socket)).takes(req, res, taken)) taken(req, res);
  };
}
