/**
 * Writes a real `Response` to Node's: its head, then its body as it streams.
 * What goes out is framed by this server, so the headers about the transfer
 * are held against the body: one that says something else is an error here,
 * and not half an answer, or two, for the client.
 */

import type { ServerResponse } from "node:http";
import { packed, unpackedByFetch } from "./content-coding.js";
import { settleBody } from "./unread.js";

/**
 * On a response micro made from a handler's value: its text, `null` for none.
 * It is written from here, with the length it has, whatever middleware set.
 */
export const TEXT = Symbol("text");

/** The response to a handler's value: a full one, which carries its text. */
export function textResponse(
  body: string | null,
  status: number,
  headers: Record<string, string>,
): Response {
  const response = new Response(body, { status, headers });
  (response as { [TEXT]?: string | null })[TEXT] = body;
  return response;
}

/** What Node says itself. The rest an application may mean, such as `Connection: close`. */
const OF_NODE: ReadonlySet<string> = new Set(["transfer-encoding", "keep-alive"]);

/** Headers about one connection, which an answer fetched over another does not bring along. */
const OF_ONE_CONNECTION: ReadonlySet<string> = new Set([
  ...["connection", "keep-alive", "te", "trailer", "transfer-encoding", "upgrade"],
  ...["proxy-connection", "proxy-authenticate", "proxy-authentication-info"],
  "proxy-authorization",
]);

/** The names of the headers this response is sent without. */
function leftOut(headers: Headers, fetched: boolean): ReadonlySet<string> {
  const connection = headers.get("connection")?.toLowerCase();
  if (!fetched) return connection === "keep-alive" ? new Set([...OF_NODE, "connection"]) : OF_NODE;
  if (!connection) return OF_ONE_CONNECTION;
  const named = connection.split(",").map((name) => name.trim());
  return new Set([...OF_ONE_CONNECTION, ...named]);
}

/** A `Content-Length` as a number, `undefined` without one. */
export function lengthOf(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined) return undefined;
  if (/^\d+$/.test(value)) return Number(value);
  throw new TypeError(
    `The answer's Content-Length is ${JSON.stringify(value)}, which is no number of bytes. ` +
      "Set it to the body's length in bytes, or leave it out.",
  );
}

const differs = (length: number, bytes: string): Error =>
  new Error(
    `The answer's Content-Length is ${length}, and its body has ${bytes} bytes. ` +
      "Leave the header out, or set it to the body's length in bytes.",
  );

/** Whether nobody is left to answer. */
const isGone = (res: ServerResponse): boolean =>
  // An answer that waits for the one before it on its connection has no socket
  // yet, and in some versions of Node is never told that the client left.
  res.destroyed || (res.req as ServerResponse["req"] | undefined)?.socket?.destroyed === true;

const ignore = (): undefined => undefined;

/** Tell a body that nobody reads on. It may take its time, or fail: the answer does not wait. */
const cancel = (reader: ReadableStreamDefaultReader): void => {
  reader.cancel().catch(ignore);
};

/**
 * {@link cancel} for a body nobody has begun to read. One made from an
 * iterable, as `new Response(createReadStream(path))` is, passes that on only
 * once it was asked for something: the file would stay open.
 */
const cancelUnread = (reader: ReadableStreamDefaultReader): void => {
  reader.read().catch(ignore);
  setImmediate(cancel, reader);
};

/** Write a response. Rejects when it cannot be sent as it is, its body then cancelled. */
export async function writeResponse(
  response: Response,
  res: ServerResponse,
  head: boolean,
): Promise<void> {
  const text = (response as { [TEXT]?: string | null })[TEXT];
  const known = text !== undefined && !response.bodyUsed && !response.body?.locked;
  // Of a body that was read already, or is being read, this throws.
  const reader = known ? undefined : response.body?.getReader();
  if (isGone(res)) return reader && cancelUnread(reader);

  let begun = false;
  let left = false;
  let resume: (() => void) | undefined;
  const giveUp = (): void => {
    if (reader) (begun ? cancel : cancelUnread)(reader);
  };
  const leave = (): void => {
    if (left || res.writableFinished) return;
    left = true;
    giveUp();
    resume?.();
  };
  const waiting = !reader || res.socket ? undefined : res.req?.socket;
  if (reader) res.once("close", leave);
  waiting?.once("close", leave);

  try {
    const { headers, status } = response;
    const fetched = response.url !== "";
    const coding = headers.get("content-encoding");
    const without = leftOut(headers, fetched);

    let part: ReadableStreamReadResult<Uint8Array> | undefined;
    // Then the coding is not the body's any more, nor is the length.
    let unpacked = false;
    if (coding !== null && text === undefined) {
      unpacked = fetched && unpackedByFetch(coding);
      if (!unpacked && reader) {
        // A copy, `new Response(answer.body, answer)`, says no more that it was
        // fetched, and versions of a runtime differ: the bytes tell.
        begun = true;
        do part = await reader.read();
        while (!part.done && part.value.byteLength === 0);
        if (left) return;
        unpacked = part.done || !packed(coding, Buffer.from(part.value));
      }
    }

    let length =
      unpacked || without.has("content-length")
        ? undefined
        : lengthOf(headers.get("content-length"));
    // Only the answer to a HEAD and a 304 name the length of a body they come without.
    const bodiless = head || status === 304;
    if (typeof text === "string" || (text === null && !bodiless)) {
      // Only a chunked answer can announce a trailer.
      length = headers.has("trailer") ? undefined : Buffer.byteLength(text ?? "");
    }
    if (status === 204) length = undefined;
    else if (length && !reader && !text && !bodiless) throw differs(length, "0");

    if (res.req) settleBody(res.req, res);
    res.statusCode = status;
    if (response.statusText) res.statusMessage = response.statusText;
    headers.forEach((value, name) => {
      if (name === "set-cookie" || name === "content-length" || without.has(name)) return;
      if (unpacked && name === "content-encoding") return;
      res.setHeader(name, value);
    });
    if (length !== undefined) res.setHeader("content-length", length);
    // Each cookie stays its own header; joined, a browser reads one cookie.
    const cookies = headers.getSetCookie();
    if (cookies.length > 0) res.setHeader("set-cookie", cookies);

    if (!reader || head) {
      giveUp();
      res.end(head ? undefined : text);
      return;
    }

    begun = true;
    let sent = 0;
    for (;;) {
      part ??= await reader.read();
      if (left || isGone(res)) return leave();
      if (part.done) break;
      const chunk = part.value as Uint8Array | string;
      part = undefined;
      sent += typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.byteLength;
      // Before it is written: Node checks no first piece, and then sends all of it.
      if (length !== undefined && sent > length) throw differs(length, `${sent} or more`);
      if (!res.write(chunk)) {
        await new Promise<void>((resolve) => {
          resume = resolve;
          res.once("drain", resolve);
        });
        if (left) return;
      }
    }
    if (length !== undefined && sent < length) throw differs(length, String(sent));
    res.end();
  } catch (error) {
    if (left) return;
    giveUp();
    throw error;
  } finally {
    waiting?.off("close", leave);
  }
}

/**
 * Take back what was prepared for an answer that is not sent: its cookies,
 * caching, encoding and length are not those of the error that replaces it.
 */
export function clearHead(res: ServerResponse): void {
  const { sendDate } = res;
  const names = res.getHeaderNames();
  for (const name of names) res.removeHeader(name);
  // With its header Node drops the date it adds itself, too.
  res.sendDate = sendDate;
  // Whoever set it may count on the connection's end. Node, once it is
  // removed, says nothing about the connection, whatever becomes of it.
  if (names.includes("connection")) res.setHeader("connection", "close");
  res.statusMessage = "";
}
