/**
 * How much one connection gets at a time. HTTP/1.1 lets a client send its next
 * requests before the first is answered, and Node hands on every one it has
 * read. Here a connection has at most {@link BOUND} of them taken ahead of the
 * one whose turn it is. The rest wait in line, and go on in a later turn of the
 * event loop, between which the other connections are served. No request is
 * dropped, and the answers keep their order, which Node sees to.
 *
 * Requests need not come here in their order on the connection: middleware
 * before `toNodeHandler()` may hold some up, or answer them itself. So the one
 * whose turn it is on the connection never waits for a place: those taken may
 * all be waiting for its answer.
 *
 * A request that finds the one before it answered costs one property read.
 */

import { AsyncResource } from "node:async_hooks";
import type { RequestListener, ServerResponse } from "node:http";
import type { Socket } from "node:net";

/** More than clients send ahead: the common ones send one request at a time, load tools 10 to 64. */
export const BOUND = 64;
/**
 * With so many in line nothing more is read from the connection. Not sooner,
 * as a client that leaves is not noticed then.
 */
export const HELD = 4 * BOUND;

/** On a socket: its {@link Line}, once a request came before the one ahead of it was answered. */
const LINE = Symbol("line");
/** On a response a fallback may be given: its request was taken, and a handler in there does not ask again. */
const TAKEN = Symbol("taken");

/** A request in line, and how to answer it where it came in: with its own `AsyncLocalStorage`. */
type Waiting = { res: ServerResponse; answer: () => void };
/** `parser` is Node's, and gone once an upgrade has given the socket to another protocol. */
type Connection = Socket & { [LINE]?: Line; parser?: unknown };

class Line {
  /** The requests taken, less those that were answered before the last turn. */
  private taken = 0;
  /** Those of them answered since. They make room in the next turn, not in this one. */
  private answered = 0;
  private waiting: Array<Waiting> = [];
  /** Whether the next turn is asked for. */
  private asked = false;
  /** Whether nothing is read from the connection. */
  private held = false;

  constructor(private readonly socket: Socket) {
    // Each answer that waits for its turn may listen for the connection's end.
    // At most the bound of them do, so a real leak is still warned of.
    const most = socket.getMaxListeners();
    if (most > 0) socket.setMaxListeners(most + BOUND);
    // Node resumes the socket after each request it has read.
    socket.on("resume", () => {
      if (this.held) socket.pause();
    });
  }

  /** Whether the request is to be answered now. Otherwise it is, later, by `answer`. */
  takes(...[req, res, answer]: [...Parameters<RequestListener>, RequestListener]): boolean {
    // Middleware has answered it already, and it may never close again.
    if (res.writableEnded) return true;
    if (this.waiting.length === 0 && this.taken < BOUND) {
      this.take(res);
      return true;
    }
    this.waiting.push({ res, answer: AsyncResource.bind(() => answer(req, res)) });
    // Node gives a response its socket when its turn has come.
    res.once("socket", this.ask);
    if (this.answered > 0) this.ask();
    // Once all that was read is handed on, as an upgrade may be the last of it.
    if (this.waiting.length === HELD) process.nextTick(this.hold);
    return false;
  }

  private take(res: ServerResponse): void {
    this.taken++;
    res.on("close", this.left);
  }

  private readonly left = (): void => {
    // Asked for by half of them, room is made before a request has to wait for it.
    if (++this.answered >= BOUND / 2 || this.waiting.length > 0) this.ask();
  };

  private readonly ask = (): void => {
    if (this.asked) return;
    this.asked = true;
    setImmediate(this.go);
  };

  private readonly hold = (): void => {
    // Whoever has upgraded the connection reads it.
    if (this.waiting.length < HELD || !(this.socket as Connection).parser) return;
    this.held = true;
    this.socket.pause();
  };

  private readonly go = (): void => {
    this.asked = false;
    this.taken -= this.answered;
    this.answered = 0;
    // The client left, or an answer ended the connection: nobody waits any more.
    if (!this.socket.writable) this.waiting = [];
    if (this.waiting.length === 0) return;
    const turn = this.waiting.findIndex(({ res }) => res.socket !== null);
    const batch = turn < 0 ? [] : this.waiting.splice(turn, 1);
    batch.push(...this.waiting.splice(0, BOUND - this.taken));
    for (const { res, answer } of batch) {
      // Middleware may have answered it meanwhile, such as one that sets a time.
      if (res.writableEnded) continue;
      this.take(res);
      answer();
    }
    if (this.held && this.waiting.length < HELD) {
      this.held = false;
      this.socket.resume();
    }
  };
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
