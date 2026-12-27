/**
 * Reads a request's body from Node's request: whole, for `ctx.body()`, or as
 * the stream of a full `Request`.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { DirectBody } from "../adapter-hooks.js";
import { clientLeft } from "./client-left.js";

/** The first pieces are kept as they come, so a body in one or two is never copied here. */
const KEPT = 8;
/** A smaller piece is then copied behind the one before it: a `Buffer` of its own costs about 200 bytes. */
const SMALL = 4 * 1024;
/** What small pieces are copied into starts at `SMALL` and doubles each time, up to this. */
const LARGEST_BLOCK = 64 * 1024;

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
        // The rest of the body is read and dropped, so the 413 reaches the
        // client, and the connection closes after it, so a body that never
        // ends is not read for long.
        res.shouldKeepAlive = false;
        req.resume();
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
 */
export function bodySource(req: IncomingMessage): BodySource {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const open = (): ReadableStreamDefaultReader<Uint8Array> => {
    // `toWeb()` would give an empty body. Destroyed after its end is no client that left.
    if (!reader && req.readableAborted) throw clientLeft();
    return (reader ??= (Readable.toWeb(req) as ReadableStream<Uint8Array>).getReader());
  };
  const source: BodySource = {
    stream: new ReadableStream<Uint8Array>(
      {
        async pull(controller): Promise<void> {
          if (source.whole && !reader) {
            const bytes = await source.whole();
            if (bytes.byteLength > 0) controller.enqueue(bytes);
            controller.close();
            return;
          }
          const { done, value } = await open().read();
          if (done) controller.close();
          else controller.enqueue(value);
        },
        cancel: (reason) => (source.passed ? undefined : open().cancel(reason)),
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
