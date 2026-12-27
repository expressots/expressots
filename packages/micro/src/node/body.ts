/**
 * Reads a request's body from Node's request: whole, for `ctx.body()`, or as
 * the stream of a full `Request`.
 */

import type { IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import type { DirectBody } from "../adapter-hooks.js";
import { clientLeft } from "./client-left.js";
import { dropBody, holdBody } from "./unread.js";

/** The first pieces are kept as they come, so a body in one or two is never copied here. */
const KEPT = 8;
/** A smaller piece is then copied behind the one before it: a `Buffer` of its own costs about 200 bytes. */
const SMALL = 4 * 1024;
/** What small pieces are copied into starts at `SMALL` and doubles each time, up to this. */
const LARGEST_BLOCK = 64 * 1024;

/** Collect a Node request's body, refused past `limit` bytes (0 for none). */
export function collect(
  req: IncomingMessage,
  limit: number,
  tooLarge: (limit: number) => Error,
): Promise<Array<Buffer>> {
  return new Promise((resolve, reject) => {
    // It has no event left to give.
    if (req.destroyed) return void reject(clientLeft());
    const chunks: Array<Buffer> = [];
    let total = 0;
    let block: Buffer | undefined;
    let size = SMALL;
    // What of the block is in use, and from where on it is not in `chunks`.
    let used = 0;
    let from = 0;
    const flush = (): void => {
      if (block && used > from) chunks.push(block.subarray(from, used));
      from = used;
    };
    const onData = (chunk: Buffer): void => {
      total += chunk.byteLength;
      if (limit > 0 && total > limit) {
        cleanup();
        dropBody(req, true);
        reject(tooLarge(limit));
        return;
      }
      if (chunks.length < KEPT || chunk.byteLength >= SMALL) {
        flush();
        chunks.push(chunk);
        return;
      }
      if (!block || block.byteLength - used < chunk.byteLength) {
        flush();
        block = Buffer.allocUnsafeSlow(size);
        size = Math.min(LARGEST_BLOCK, size * 2);
        used = from = 0;
      }
      used += chunk.copy(block, used);
    };
    const onEnd = (): void => {
      cleanup();
      flush();
      resolve(chunks);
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
 */
export function bodySource(req: IncomingMessage): BodySource {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let feeds: Array<(...args: Array<unknown>) => void> = [];
  const open = (): ReadableStreamDefaultReader<Uint8Array> => {
    if (reader) return reader;
    // `toWeb()` would give an empty body. Destroyed after its end is no client that left.
    if (req.readableAborted) throw clientLeft();
    const before = req.listeners("data");
    reader = (Readable.toWeb(req) as ReadableStream<Uint8Array>).getReader();
    feeds = (req.listeners("data") as typeof feeds).filter((feed) => !before.includes(feed));
    return reader;
  };
  let controls: ReadableStreamDefaultController<Uint8Array>;
  const source: BodySource = {
    // Cancelling Node's stream would destroy the request, and leave the
    // connection to a body nobody takes from it.
    drop: (tooLarge) => {
      if (tooLarge) controls.error(tooLarge);
      for (const feed of feeds) req.off("data", feed);
      dropBody(req, tooLarge !== undefined);
    },
    stream: new ReadableStream<Uint8Array>(
      {
        start(controller): void {
          controls = controller;
        },
        async pull(controller): Promise<void> {
          if (source.whole && !reader) {
            const bytes = await source.whole();
            if (bytes.byteLength > 0) controller.enqueue(bytes);
            controller.close();
            return;
          }
          const { done, value } = await open()
            .read()
            .catch((error: unknown) => {
              throw req.complete ? error : clientLeft(error);
            });
          if (done) controller.close();
          else controller.enqueue(value);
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
