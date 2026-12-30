/**
 * How much one connection gets at a time. HTTP/1.1 lets a client send its next
 * requests before the first is answered, and Node hands on every one it has
 * read. Here a connection starts at most {@link BOUND} of them in a turn of the
 * event loop, and the next in the turns after it, between which the other
 * connections are served. Nothing more is read from it while some wait, which
 * is for a few turns only: no request waits for an answer. None is dropped
 * while its client is there, and Node sends the answers in order.
 *
 * What is written of an answer before its turn is kept until then: at most
 * {@link MOST_KEPT} for a connection. One with more is closed, as HTTP/1.1
 * lets a server do. The answer under way is sent first, of which a client that
 * is still sending may not get all. It asks again for what it did not get.
 *
 * A request that finds the one before it answered costs one property read.
 */

import { AsyncResource } from "node:async_hooks";
import type { RequestListener, ServerResponse } from "node:http";
import type { Socket } from "node:net";

/** More than clients send ahead: the common ones send one request at a time, load tools 10 to 64. */
export const BOUND = 64;

/** 16 MiB, as Node counts: a character of a text is one. */
export const MOST_KEPT = 16 * 1024 * 1024;

/** On a socket: its {@link Line}, once a request came before the one ahead of it was answered. */
const LINE = Symbol("line");
/** `parser` is Node's, and gone once an upgrade has given the socket to another protocol. */
type Connection = Socket & { [LINE]?: Line; parser?: unknown };

/**
 * What Node has on a response, and does not document: the pieces that wait for
 * the socket, and whom it tells how many bytes came to them, or went.
 */
type Response = ServerResponse & {
  outputData: Array<unknown>;
  _onPendingData(bytes: number): void;
  [KEPT]?: number;
};
/** On a response that waits: how much of it was counted, once a {@link Line} counts it. */
const KEPT = Symbol("kept");

/** Whether it was said that a connection was closed. Once is enough. */
let said = false;

class Line {
  /** How many were started since the last {@link turn}. */
  private started = 0;
  private readonly waiting: Array<() => void> = [];
  /** Whether nothing is read from the connection. */
  private held = false;
  /** The answers of which something waits for their turn, and how much in all. */
  private readonly kept = new Set<Response>();
  private bytes = 0;
  /** Whether the connection closes, as it was more than {@link MOST_KEPT}. */
  private closing = false;

  constructor(private readonly socket: Connection) {
    this.expect();
  }

  /** Whether the request starts now. Otherwise it does in a later turn, by `answer`. */
  starts(...[req, res, answer]: [...Parameters<RequestListener>, RequestListener]): boolean {
    // Nobody would get its answer.
    if (this.closing) return false;
    this.watch(res as Response);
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

  /** Counts what is written of an answer before its turn. */
  private watch(res: Response): void {
    // An application may hand it to another one, which is in turns as well.
    if (res[KEPT] !== undefined) return;
    res[KEPT] = 0;
    const tell = res._onPendingData;
    res._onPendingData = (bytes): void => {
      tell(bytes);
      // Node counts a head that it sends with a Buffer, though nothing waits.
      if (bytes > 0 && res.socket !== null) return;
      // Its turn has come, and Node takes all of it.
      const more = bytes < 0 ? -(res[KEPT] as number) : bytes;
      (res[KEPT] as number) += more;
      this.bytes += more;
      if (bytes < 0) this.kept.delete(res);
      else this.kept.add(res);
      if (this.closing || this.bytes > MOST_KEPT) this.close();
    };
  }

  /** Drops the answers that wait. The connection is closed when the first of them has its turn. */
  private close(): void {
    this.closing = true;
    this.waiting.length = 0;
    for (const res of this.kept) {
      // What is written from now on, too. Node is not told, and so reads no more.
      const empty = (res._onPendingData = (): void => void (res.outputData.length = 0));
      res.once("socket", (socket: Socket) => socket.destroy()).destroy();
      empty();
    }
    this.kept.clear();
    if (said) return;
    said = true;
    process.emitWarning(
      "A connection was closed, as more than 16 MiB of its answers waited to be sent. " +
        "Its client sends requests before it has read the answers: let it send fewer ahead.",
    );
  }

  /** Asks for the next turn at half the bound: one that is asked for costs more than the count. */
  private count(): void {
    this.started += 1;
    if (this.started === BOUND / 2) setImmediate(this.turn);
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
    this.expect();
    // The client left, or an answer ended the connection: nobody waits any more.
    if (socket.destroyed || socket.writableEnded) waiting.length = 0;
    try {
      while (waiting.length > 0 && this.started < BOUND) {
        this.count();
        (waiting.shift() as () => void)();
      }
    } finally {
      // Also after one that threw, as the process may go on.
      if (waiting.length > 0) {
        if (this.started < BOUND / 2) setImmediate(this.turn);
      } else if (this.held && !this.closing) {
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
