/**
 * Reads a request's body from Node's request: whole, for `ctx.body()`, or as
 * the stream of a full `Request`.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
// Imported: a test's fake timers replace the global one.
import { setImmediate } from "node:timers";
import type { DirectBody } from "../adapter-hooks.js";
import { clientLeft } from "./client-left.js";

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

/** Collect a Node request's body, refused past `limit` bytes (0 for none). */
export function collect(
  req: IncomingMessage,
  res: ServerResponse,
  limit: number,
  tooLarge: (limit: number) => Error,
): Promise<Array<Buffer>> {
  return new Promise((resolve, reject) => {
    // It has no event left to give.
    if (req.destroyed) return void reject(clientLeft());
    const pieces = new Pieces();
    const onData = (chunk: Buffer): void => {
      if (limit > 0 && pieces.size + chunk.byteLength > limit) {
        cleanup();
        // The rest of the body is read and dropped, so the 413 reaches the
        // client, and the connection closes after it, so a body that never
        // ends is not read for long.
        res.shouldKeepAlive = false;
        req.resume();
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
      reject(error);
    };
    const onClose = (): void => {
      if (req.complete) return;
      cleanup();
      reject(new Error("The client closed the connection before sending the whole body."));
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
    failure = error;
    stop();
    // As a stream that fails drops what nobody has read.
    if (!wanted) pieces.take();
    give();
  };
  // Destroyed by the application: the error that `Readable.toWeb()` has for it.
  const onClose = (): void =>
    onError(
      Object.assign(new Error("The operation was aborted"), {
        name: "AbortError",
        code: "ABORT_ERR",
      }),
    );
  /** Not `onError`: an error that nobody listens to would end the process. */
  const stop = (): void => {
    req.off("data", onData);
    req.off("end", onEnd);
    req.off("close", onClose);
  };
  const open = (): void => {
    opened = true;
    if (req.readableAborted) failure = clientLeft();
    // Destroyed after its end is no client that left.
    else if (req.readableEnded || req.destroyed) ended = true;
    else {
      req.on("end", onEnd);
      req.on("error", onError);
      req.on("close", onClose);
      req.on("data", onData);
    }
  };

  const source: BodySource = {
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
        cancel(reason): Promise<void> | void {
          if (source.passed) return;
          if (!opened && req.readableAborted) throw clientLeft();
          wanted = false;
          stop();
          pieces.take();
          return Readable.toWeb(req).cancel(reason);
        },
      },
      { highWaterMark: 0 },
    ),
  };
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
  res: ServerResponse,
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
      return collect(req, res, limit, tooLarge);
    }
    // The request was copied, and the copy has to get the body, too.
    source.whole = (): Promise<Uint8Array> => collect(req, res, limit, tooLarge).then(toBytes);
    const reader = body.getReader();
    // More than one where the copy had begun to read.
    const pieces: Array<Uint8Array> = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return pieces;
      total += value.byteLength;
      if (limit > 0 && total > limit) {
        await reader.cancel();
        throw tooLarge(limit);
      }
      pieces.push(value);
    }
  };
  return {
    contentType: headers.get("content-type") ?? "",
    contentLength: length === null ? Number.NaN : Number(length),
    read: async (limit, tooLarge): Promise<Uint8Array> => toBytes(await read(limit, tooLarge)),
    text: async (limit, tooLarge): Promise<string> => toText(await read(limit, tooLarge)),
  };
}
