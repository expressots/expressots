/**
 * How much one connection gets at a time. HTTP/1.1 lets a client send its next
 * requests before the first is answered, and Node hands on every one it has
 * read. Here a connection starts at most {@link BOUND} of them in a turn of the
 * event loop, and the next in the turns after it, between which the other
 * connections are served. While its socket is full, the next are started once
 * the client has read. Nothing more is read from it while some wait. Where the
 * client reads, that is for a few turns only: no request waits for an answer.
 * None is dropped while its client is there, and Node sends the answers in order.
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
  /** How many were started since the last {@link turn}. */
  private started = 0;
  private readonly waiting: Array<() => void> = [];
  /** Whether nothing is read from the connection. */
  private held = false;
  /** Whether a {@link turn} is ahead: one always is while requests wait, and never a second. */
  private asked = false;

  constructor(private readonly socket: Connection) {
    this.expect();
  }

  /** Whether the request starts now. Otherwise it does in a later turn, by `answer`. */
  starts(...[req, res, answer]: [...Parameters<RequestListener>, RequestListener]): boolean {
    if (this.waiting.length === 0 && this.started < BOUND && !this.socket.writableNeedDrain) {
      this.count();
      return true;
    }
    // Each keeps its own `AsyncLocalStorage`. Middleware may answer it meanwhile.
    const start = AsyncResource.bind(() => {
      if (!res.writableEnded) answer(req, res);
    });
    // Held once all that was read is handed on, as an upgrade may be the last of it.
    if (this.waiting.push(start) === 1) {
      process.nextTick(this.hold);
      this.ask();
    }
    return false;
  }

  /** Asks for the next turn: the event loop's, or the one after the client has read. */
  private ask(): void {
    if (this.asked) return;
    this.asked = true;
    // One that is closed or ended needs no drain. If it closes later, the line goes with it.
    if (this.socket.writableNeedDrain) this.socket.once("drain", this.drained);
    else setImmediate(this.turn);
  }

  /** Not at once: Node first hands the socket to the next answer, which may fill it again. */
  private readonly drained = (): void => void setImmediate(this.turn);

  /** Asks for the next turn at half the bound: one that is asked for costs more than the count. */
  private count(): void {
    this.started += 1;
    if (this.started === BOUND / 2) this.ask();
  }

  /** A streamed answer listens for the connection's end until it is sent. */
  private expect(): void {
    const most = this.socket.getMaxListeners();
    if (most > 0) this.socket.setMaxListeners(most + BOUND);
  }

  private readonly pause = (): void => void this.socket.pause();

  private readonly hold = (): void => {
    // Whoever has upgraded the connection reads it.
    if (this.held || !this.socket.parser) return;
    this.held = true;
    // Node resumes the socket after each request it has read.
    this.socket.on("resume", this.pause).pause();
  };

  private readonly turn = (): void => {
    const { socket, waiting } = this;
    this.started = 0;
    this.asked = false;
    this.expect();
    // The client left, or an answer ended the connection: nobody waits any more.
    if (socket.destroyed || socket.writableEnded) waiting.length = 0;
    try {
      while (waiting.length > 0 && this.started < BOUND && !socket.writableNeedDrain) {
        this.count();
        (waiting.shift() as () => void)();
      }
    } finally {
      // Also after one that threw, as the process may go on.
      if (waiting.length > 0) {
        this.ask();
      } else if (this.held) {
        this.held = false;
        socket.off("resume", this.pause).resume();
      }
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
