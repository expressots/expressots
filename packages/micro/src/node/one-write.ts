/**
 * An answer's head and body in one write. `res.end(body)` gives the socket two
 * pieces, the second one empty, which Node then joins: about 7% of what a small
 * answer costs on Node 22. A body that is part of the head goes out as one
 * piece, with the same bytes. Newer versions, 24.24 among them, do so
 * themselves, and are left to it.
 *
 * Node has no public way to do this. `_header`, the head as `writeHead()` left
 * it, is old and widely read, but not documented. So it is used only in a Node
 * that was seen to send exactly the right bytes, and only for a response
 * nobody has changed. Everything else goes to `res.end(body)`.
 */

import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { Duplex } from "node:stream";

/** The response's own methods, as they were when this module was loaded. */
const { end, writeHead } = ServerResponse.prototype;

/** A longer body is not worth copying behind the head. */
const LONGEST = 16 * 1024;

/** What Node keeps on a response, and does not document. */
interface Internals {
  _header: string;
  _headerSent: boolean;
  _hasBody: boolean;
}

/** Ends `res` with `body` behind its head, which is then put back as it was. */
const join = (res: ServerResponse, body: string): void => {
  const internals = res as unknown as Internals;
  const head = internals._header;
  const joined = head + body;
  // Node writes a head alone as Latin-1, and one with a body as UTF-8. For ASCII that is the same.
  if (Buffer.byteLength(joined) !== joined.length) return void res.end(body);
  internals._header = joined;
  res.end();
  internals._header = head;
};

/**
 * Whether {@link join} sends what `res.end(body)` does, in fewer pieces. Asked
 * of a response to no request.
 */
function joins(): boolean {
  // Bun passes the check below, and then sends a real request's answer without its body.
  if (process.versions.bun || process.versions.deno) return false;
  try {
    const sent = (
      finish: (res: ServerResponse, body: string) => void,
    ): { bytes: string; pieces: number } => {
      let bytes = "";
      let pieces = 0;
      const socket = new Duplex({
        read: (): void => undefined,
        write(chunk: Buffer, _encoding, done): void {
          bytes += chunk.toString("latin1");
          pieces += 1;
          done();
        },
      });
      const res = new ServerResponse(new IncomingMessage(new Socket()));
      res.sendDate = false;
      res.assignSocket(socket as Socket);
      res.writeHead(200, { "content-type": "text/plain", "content-length": "4" });
      finish(res, "body");
      return { bytes: res.writableEnded ? bytes : "", pieces };
    };
    const wanted = sent((res, body) => res.end(body));
    if (wanted.pieces < 2 || !wanted.bytes.endsWith("\r\n\r\nbody")) return false;
    const joined = sent(join);
    return joined.bytes === wanted.bytes && joined.pieces === 1;
  } catch {
    return false;
  }
}

let joinable: boolean | undefined;

/**
 * Ends a response whose head was given to `writeHead()`. `length` is the
 * body's in bytes.
 */
export type BodyWriter = (res: ServerResponse, body: string, length: number) => void;

/** The {@link BodyWriter} for this runtime, which is asked once. */
export function bodyWriter(): BodyWriter {
  joinable ??= joins();
  if (!joinable) return (res, body) => void res.end(body);
  return (res, body, length) => {
    const { _header, _headerSent, _hasBody } = res as unknown as Internals;
    // Replaced methods, such as a compressing middleware's, are given the body.
    if (
      length <= LONGEST &&
      res.end === end &&
      res.writeHead === writeHead &&
      typeof _header === "string" &&
      _headerSent === false &&
      _hasBody === true &&
      !res.chunkedEncoding &&
      !res.strictContentLength &&
      !res.destroyed
    ) {
      join(res, body);
    } else res.end(body);
  };
}
