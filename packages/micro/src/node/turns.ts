/**
 * How much one connection gets at a time. HTTP/1.1 lets a client send its next
 * requests before the first is answered, and Node hands on every one it has
 * read. Here a connection starts at most {@link BOUND} of them in a turn of the
 * event loop, and the next in the turns after it, between which the other
 * connections are served. Nothing more is read from it while some wait, which
 * is for a few turns only: no request waits for an answer. None is dropped
 * while its client is there, and Node sends the answers in order.
 *
 * A request that finds the one before it answered costs one property read.
 */

import { AsyncResource } from "node:async_hooks";
import type { RequestListener } from "node:http";
import type { Socket } from "node:net";

/** More than clients send ahead: the common ones send one request at a time, load tools 10 to 64. */
export const BOUND = 64;

/** On a socket: its {@link Line}, once a request came before the one ahead of it was answered. */
const LINE = Symbol("line");
/** `parser` is Node's, and gone once an upgrade has given the socket to another protocol. */
type Connection = Socket & { [LINE]?: Line; parser?: unknown };

class Line {
  /** How many were started in this turn. With the first, the next turn is asked for. */
  private started = 0;
  private readonly waiting: Array<() => void> = [];
  /** Whether nothing is read from the connection. */
  private held = false;

  constructor(private readonly socket: Connection) {
    // Node resumes the socket after each request it has read.
    socket.on("resume", () => {
      if (this.held) socket.pause();
    });
  }

  /** Whether the request starts now. Otherwise it does in a later turn, by `answer`. */
  starts(...[req, res, answer]: [...Parameters<RequestListener>, RequestListener]): boolean {
    if (this.waiting.length === 0 && this.started < BOUND) {
      this.count();
      return true;
    }
    // Each keeps its own `AsyncLocalStorage`. Middleware may answer it meanwhile.
    const start = AsyncResource.bind(() => {
      if (!res.writableEnded) answer(req, res);
    });
    // Held once all that was read is handed on, as an upgrade may be the last of it.
    if (this.waiting.push(start) === 1) process.nextTick(this.hold);
    return false;
  }

  private count(): void {
    if (this.started++ > 0) return;
    setImmediate(this.turn);
    // A streamed answer listens for the connection's end until it is sent.
    const most = this.socket.getMaxListeners();
    if (most > 0) this.socket.setMaxListeners(most + BOUND);
  }

  private readonly hold = (): void => {
    // Whoever has upgraded the connection reads it.
    if (!this.socket.parser) return;
    this.held = true;
    this.socket.pause();
  };

  private readonly turn = (): void => {
    const { socket, waiting } = this;
    this.started = 0;
    // The client left, or an answer ended the connection: nobody waits any more.
    if (socket.destroyed || socket.writableEnded) waiting.length = 0;
    while (waiting.length > 0 && this.started < BOUND) {
      this.count();
      (waiting.shift() as () => void)();
    }
    if (this.held && this.started === 0) {
      this.held = false;
      socket.resume();
    }
  };
}

/** Bun and Deno have servers of their own under `node:http`, which see to their connections. */
const ON_NODE = !process.versions.bun && !("Deno" in globalThis);

/** `answer`, for as many requests of one connection in a turn as leave room for the others. */
export function inTurns(answer: RequestListener): RequestListener {
  if (!ON_NODE) return answer;
  return (req, res) => {
    // Node gives a response its socket when the one before it is done.
    if (res.socket !== null) return answer(req, res);
    const socket = req.socket as Connection;
    // A test may give a response that is on no connection.
    if (typeof socket?.destroySoon !== "function") return answer(req, res);
    if ((socket[LINE] ??= new Line(socket)).starts(req, res, answer)) answer(req, res);
  };
}
