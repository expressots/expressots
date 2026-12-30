/**
 * Reads a request's body from Node's request: whole, for `ctx.body()`, or as
 * the stream of a full `Request`.
 */

import type { IncomingMessage } from "node:http";
// Imported: a test's fake timers replace the global one.
import { setImmediate } from "node:timers";
import type { DirectBody } from "../adapter-hooks.js";
import { clientLeft } from "./client-left.js";
import { declaredLength, dropBody, holdBody, ON_NODE } from "./unread.js";

/** The first pieces are kept as they come, so a body in one or two is never copied here. */
const KEPT = 8;
/** A smaller piece is then copied behind the one before it: a `Buffer` of its own costs about 200 bytes. */
const SMALL = 4 * 1024;
/** What small pieces are copied into starts at `SMALL` and doubles each time, up to this. */
const LARGEST_BLOCK = 64 * 1024;

/** The pieces of a body, the small ones packed, so that they take the memory of their bytes. */
class Pieces {
  /** The bytes in it. */
  size = 0;
  private packed: Array<Buffer> = [];
  private block: Buffer | undefined;
  private nextBlock = SMALL;
  // What of the block is in use, and from where on it is not in `packed`.
  private used = 0;
  private from = 0;

  add(piece: Buffer): void {
    const length = piece.byteLength;
    this.size += length;
    if (this.packed.length < KEPT || length >= SMALL) {
      if (this.block) this.flush();
      this.packed.push(piece);
      return;
    }
    if (!this.block || this.block.byteLength - this.used < length) {
      if (this.block) this.flush();
      this.block = Buffer.allocUnsafeSlow(this.nextBlock);
      this.nextBlock = Math.min(LARGEST_BLOCK, this.nextBlock * 2);
      this.used = this.from = 0;
    }
    this.used += piece.copy(this.block, this.used);
  }

  /** All there is, which is then no longer in it. */
  take(): Array<Buffer> {
    if (this.block) this.flush();
    const { packed } = this;
    this.packed = [];
    this.size = 0;
    return packed;
  }

  private flush(): void {
    if (this.used > this.from) {
      this.packed.push((this.block as Buffer).subarray(this.from, this.used));
    }
    this.from = this.used;
  }
}

/** Asked before the first read here: whether some of the body is gone, or it has no event left to give. */
const isOver = (req: IncomingMessage): boolean => req.readableDidRead || req.destroyed;

/** Why a body that {@link isOver} cannot be given; `undefined` for an empty one. */
function lostBody(req: IncomingMessage): Error | undefined {
  // Destroyed after its end is no client that left.
  if (!req.readableDidRead) {
    if (req.readableAborted) return clientLeft();
    // Bun drops a body without a word.
    if (ON_NODE || declaredLength(req) === 0) return undefined;
  }
  // Also where the client has left since: it is not why the body is gone.
  return new Error(
    "The request's body can no longer be read: it was dropped when the request was answered, or read by other code before.\n" +
      "  Why: a body that nothing has begun to read by then is not kept in memory.\n" +
      "  Fix: begin to read it before the handler answers, as in `const body = ctx.body()`, and await that in waitUntil().",
  );
}

/** Collect a Node request's body, refused past `limit` bytes (0 for none). */
export function collect(
  req: IncomingMessage,
  limit: number,
  tooLarge: (limit: number) => Error,
): Promise<Array<Buffer>> {
  return new Promise((resolve, reject) => {
    if (isOver(req)) {
      const lost = lostBody(req);
      return lost ? reject(lost) : resolve([]);
    }
    const pieces = new Pieces();
    const onData = (chunk: Buffer): void => {
      if (limit > 0 && pieces.size + chunk.byteLength > limit) {
        cleanup();
        dropBody(req, true);
        reject(tooLarge(limit));
        return;
      }
      pieces.add(chunk);
    };
    const onEnd = (): void => {
      cleanup();
      resolve(pieces.take());
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(req.complete ? error : clientLeft(error));
    };
    const onClose = (): void => {
      if (req.complete) return;
      cleanup();
      reject(clientLeft());
    };
    const cleanup = (): void => {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
      req.off("close", onClose);
    };
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
    req.on("close", onClose);
  });
}

/**
 * The bytes in a fresh `Uint8Array` of their own: a `Buffer` from Node's
 * pool would share its memory, and so other requests' bytes, through
 * `.buffer`.
 */
export function toBytes(chunks: Array<Uint8Array>): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** UTF-8 text as `TextDecoder` gives it, which drops a byte order mark. */
export function toText(chunks: Array<Uint8Array>): string {
  const [first] = chunks;
  const text = (
    chunks.length === 1
      ? Buffer.from(first.buffer, first.byteOffset, first.byteLength)
      : Buffer.concat(chunks)
  ).toString("utf8");
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** The body of a full `Request`, which {@link wholeBody} can also ask for in one piece. */
export interface BodySource {
  stream: ReadableStream<Uint8Array>;
  /** Set before the first read: the whole body, given as the only piece. */
  whole?: () => Promise<Uint8Array>;
  /** Set when the body is read past the stream, whose end then is not the body's. */
  passed?: boolean;
  /** Gives up the rest of the body; over the limit, with the error for whoever reads it. */
  drop: (tooLarge?: Error) => void;
}

/**
 * A request's body that touches the socket only when it is read, where
 * `Readable.toWeb()` starts at once and would leave a fallback less.
 *
 * What Node gives in one turn of the event loop, however many chunks, is one
 * piece of the stream: `request.text()` and its like keep an object of about
 * 200 bytes for each. None waits for what has not arrived.
 */
export function bodySource(req: IncomingMessage): BodySource {
  const pieces = new Pieces();
  let opened = false;
  let ended = false;
  let failure: Error | undefined;
  /** Somebody waits for the next piece. */
  let wanted = false;
  /** {@link give} is on its way. */
  let giving = false;
  let controls: ReadableStreamDefaultController<Uint8Array>;

  const give = (): void => {
    giving = false;
    if (!wanted) return;
    if (pieces.size === 0 && !failure && !ended) return;
    // Before enqueue(), which asks for the next piece at once where two reads wait.
    wanted = false;
    if (pieces.size > 0) controls.enqueue(toBytes(pieces.take()));
    else if (failure) controls.error(failure);
    else controls.close();
  };
  const onData = (chunk: Buffer): void => {
    pieces.add(chunk);
    if (!wanted) {
      if (pieces.size >= req.readableHighWaterMark) req.pause();
    } else if (!giving && !req.complete) {
      giving = true;
      // After all that this turn of the event loop reads. No tick or microtask
      // will do: Node runs those after each chunk. A complete body's end is next.
      setImmediate(give);
    }
  };
  const onEnd = (): void => {
    ended = true;
    stop();
    give();
  };
  const onError = (error: Error): void => {
    if (ended || failure) return;
    failure = req.complete ? error : clientLeft(error);
    stop();
    // As a stream that fails drops what nobody has read.
    if (!wanted) pieces.take();
    give();
  };
  const onClose = (): void => onError(clientLeft());
  /** Not `onError`: an error that nobody listens to would end the process. */
  const stop = (): void => {
    req.off("data", onData);
    req.off("end", onEnd);
    req.off("close", onClose);
  };
  const open = (): void => {
    opened = true;
    if (isOver(req)) {
      failure = lostBody(req);
      ended = !failure;
    } else {
      req.on("end", onEnd);
      req.on("error", onError);
      req.on("close", onClose);
      req.on("data", onData);
    }
  };

  const source: BodySource = {
    // Cancelling Node's stream would destroy the request, and leave the
    // connection to a body nobody takes from it.
    drop: (tooLarge) => {
      if (tooLarge) controls.error(tooLarge);
      wanted = false;
      stop();
      pieces.take();
      dropBody(req, tooLarge !== undefined);
    },
    stream: new ReadableStream<Uint8Array>(
      {
        start(controller): void {
          controls = controller;
        },
        pull(controller): Promise<void> | void {
          if (source.whole && !opened) {
            return source.whole().then((bytes) => {
              if (bytes.byteLength > 0) controller.enqueue(bytes);
              controller.close();
            });
          }
          wanted = true;
          if (!opened) open();
          give();
          if (wanted && req.isPaused()) req.resume();
        },
        cancel: (): void => {
          if (!source.passed) source.drop();
        },
      },
      { highWaterMark: 0 },
    ),
  };
  holdBody(req, () => source.stream.locked);
  return source;
}

/**
 * Reads the body of a full `Request` whole, past its stream: the core would
 * keep an object for each piece. The stream ends as read, for whoever asks.
 * `undefined` when code has read it already, or is reading it.
 */
export function wholeBody(
  request: Request,
  source: BodySource | undefined,
  req: IncomingMessage,
): DirectBody | null | undefined {
  if (!source || request.body === null) return null;
  if (request.bodyUsed || request.body.locked) return undefined;
  const { body, headers } = request;
  const length = headers.get("content-length");
  const read = async (
    limit: number,
    tooLarge: (limit: number) => Error,
  ): Promise<Array<Uint8Array>> => {
    if (body === source.stream) {
      source.passed = true;
      void body.getReader().cancel();
      return collect(req, limit, tooLarge);
    }
    // The request was copied, and the copy has to get the body, too.
    if (limit > 0 && length !== null && Number(length) > limit) {
      const error = tooLarge(limit);
      source.drop(error);
      throw error;
    }
    source.whole = (): Promise<Uint8Array> => collect(req, limit, tooLarge).then(toBytes);
    const reader = body.getReader();
    // More than one where the copy had begun to read.
    const pieces: Array<Uint8Array> = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return pieces;
      total += value.byteLength;
      if (limit > 0 && total > limit) {
        // For the copy too: it has no limit of its own.
        const error = tooLarge(limit);
        source.drop(error);
        throw error;
      }
      pieces.push(value);
    }
  };
  return {
    contentType: headers.get("content-type") ?? "",
    // A copy has begun to read, so read() has to see to the length itself.
    contentLength: length === null || body !== source.stream ? Number.NaN : Number(length),
    read: async (limit, tooLarge): Promise<Uint8Array> => toBytes(await read(limit, tooLarge)),
    text: async (limit, tooLarge): Promise<string> => toText(await read(limit, tooLarge)),
  };
}
