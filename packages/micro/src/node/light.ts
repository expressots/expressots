/**
 * The Node adapter's own request and response objects. They pass for Fetch
 * objects (`instanceof Request` and `instanceof Response` hold) but build no
 * `Request`, `Headers` or `Response` on a request's hot path: the real
 * object is built the first time code touches something only it has, and
 * from then on every property is the real object's.
 *
 * Hono's Node server does the same; this is where most of a fetch-native
 * framework's cost on Node goes otherwise.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import {
  CLIENT_ADDRESS,
  EXPLAIN_ERROR,
  LIGHT_PARTS,
  PARSED_URL,
  READ_BODY,
  RESPOND,
  UNMATCHED,
  type AdapterRequest,
  type DirectBody,
} from "../adapter-hooks.js";
import type { AddressReader } from "./client-address.js";
import { handOver, lazyBody, type Fallback } from "./fallback.js";

/** What the adapter's requests share: made once, when the handler is. */
export interface Adapter {
  fallback: Fallback | undefined;
  addressOf: AddressReader;
  environment: string | undefined;
}

/** The `Request` and `Response` of the runtime, as they were before any override. */
const FetchRequest = globalThis.Request;
const FetchResponse = globalThis.Response;
const FetchHeaders = globalThis.Headers;

/** Turns a light request into a real `Request`; shared by every copy of the package. */
export const TO_REQUEST = Symbol.for("expressots.micro.toRequest");

const REAL = Symbol("real");
const HEADERS = Symbol("headers");
const OWNER = Symbol("owner");

/** Set once the fallback has the request: settles as {@link handOver}'s promise does. */
export const HANDOVER = Symbol("handover");

/**
 * A light response's headers, by name in lower case. Only `set-cookie` can
 * be an array: each cookie is a header of its own.
 */
export type HeaderRecord = Record<string, string | Array<string>>;

/** What a light response holds until it becomes a real one. */
export type LightParts = [body: string | null, status: number, headers: HeaderRecord];

/**
 * Forward every property of `real`'s prototype that `light` does not define
 * itself to the object `toReal` builds, so the light object behaves as the
 * real one in everything it does not do faster.
 */
function forward(light: object, real: object, toReal: (self: object) => object): void {
  for (const name of Reflect.ownKeys(real)) {
    if (name === "constructor" || Object.prototype.hasOwnProperty.call(light, name)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(real, name) as PropertyDescriptor;
    if (typeof descriptor.value === "function") {
      Object.defineProperty(light, name, {
        configurable: true,
        writable: true,
        value(this: object, ...args: Array<unknown>) {
          const target = toReal(this) as Record<PropertyKey, (...a: Array<unknown>) => unknown>;
          return target[name as string](...args);
        },
      });
    } else if (descriptor.get) {
      Object.defineProperty(light, name, {
        configurable: true,
        get(this: object) {
          return (toReal(this) as Record<PropertyKey, unknown>)[name as string];
        },
      });
    }
  }
}

/** Copy Node's parsed headers, as the adapter always has: a repeated header Node joins stays joined. */
function headersOf(req: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const item of value) headers.append(name, item);
    else headers.append(name, value);
  }
  return headers;
}

/** The body: not read yet, being read by `ctx.body()`, refused, or its chunks once read. */
type BodyState = "unread" | "reading" | "failed" | Array<Buffer>;

/** Collect a Node request's body, refused past `limit` bytes (0 for none). */
function collect(
  req: IncomingMessage,
  res: ServerResponse,
  limit: number,
  tooLarge: (limit: number) => Error,
): Promise<Array<Buffer>> {
  return new Promise((resolve, reject) => {
    const chunks: Array<Buffer> = [];
    let total = 0;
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
      chunks.push(chunk);
    };
    const onEnd = (): void => {
      cleanup();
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
function toBytes(chunks: Array<Buffer>): Uint8Array {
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
function toText(chunks: Array<Buffer>): string {
  const text =
    chunks.length === 1 ? chunks[0].toString("utf8") : Buffer.concat(chunks).toString("utf8");
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Node `fetch()` reads a `Request`'s internal state, which a light request
 * does not have; Node 20 and 22 then fail on "window", Node 24 on "#state".
 * Deno says that it is no `Request`.
 */
const FOREIGN_REQUEST = /reading 'window'|private member #state|is not of type Request/;

/**
 * A request from Node's `IncomingMessage`. Its method, URL, headers and
 * signal, and the body read with `ctx.body()`, need no real `Request`.
 */
export class NodeRequest implements AdapterRequest {
  readonly [PARSED_URL]: URL;
  readonly #req: IncomingMessage;
  readonly #res: ServerResponse;
  readonly #href: string;
  readonly #adapter: Adapter;
  #headers: Headers | undefined;
  #abort: AbortController | undefined;
  #body: BodyState = "unread";
  [REAL]: Request | undefined;
  [HANDOVER]: Promise<Response> | undefined;

  constructor(req: IncomingMessage, res: ServerResponse, url: URL, adapter: Adapter) {
    this.#req = req;
    this.#res = res;
    this[PARSED_URL] = url;
    this.#href = url.href;
    this.#adapter = adapter;
  }

  get method(): string {
    return this.#req.method ?? "GET";
  }

  get url(): string {
    return this.#href;
  }

  get headers(): Headers {
    return this[REAL]?.headers ?? (this.#headers ??= headersOf(this.#req));
  }

  /** Aborted when the client goes away before the response is sent. */
  get signal(): AbortSignal {
    if (this[REAL]) return this[REAL].signal;
    if (!this.#abort) {
      const controller = (this.#abort = new AbortController());
      const res = this.#res;
      if (res.destroyed && !res.writableFinished) controller.abort();
      else res.once("close", () => res.writableFinished || controller.abort());
    }
    return this.#abort.signal;
  }

  get bodyUsed(): boolean {
    return this[REAL] ? this[REAL].bodyUsed : this.#body !== "unread";
  }

  [READ_BODY](): DirectBody | null | undefined {
    const method = this.method;
    if (method === "GET" || method === "HEAD") return null;
    if (this[REAL] || this.#body !== "unread") return undefined;
    const req = this.#req;
    const length = req.headers["content-length"];
    const read = <T>(
      limit: number,
      tooLarge: (limit: number) => Error,
      as: (chunks: Array<Buffer>) => T,
    ): Promise<T> => {
      this.#body = "reading";
      return collect(req, this.#res, limit, tooLarge).then(
        (chunks) => as((this.#body = chunks)),
        (error: unknown) => {
          this.#body = "failed";
          throw error;
        },
      );
    };
    return {
      contentType: req.headers["content-type"] ?? "",
      contentLength: length === undefined ? Number.NaN : Number(length),
      read: (limit, tooLarge) => read(limit, tooLarge, toBytes),
      text: (limit, tooLarge) => read(limit, tooLarge, toText),
    };
  }

  [RESPOND](body: string | null, status: number, headers: Record<string, string>): Response {
    return new LightResponse(body, status, headers) as unknown as Response;
  }

  [EXPLAIN_ERROR](error: unknown): unknown {
    // By name: Node's own TypeError is not this realm's in a vm context.
    // When the stack has frames they must name undici, or Deno's fetch, so
    // the same words from the app's own code are left as they are; some runs
    // have none. Not any "ext:": Deno's node:http is in every stack.
    const failed = error as { name?: unknown; message?: unknown; stack?: unknown } | null;
    try {
      const stack = String(failed?.stack);
      if (
        failed?.name !== "TypeError" ||
        !FOREIGN_REQUEST.test(String(failed.message)) ||
        (stack.includes("\n    at ") && !/undici|ext:deno_fetch/.test(stack))
      ) {
        return error;
      }
    } catch {
      return error; // One that cannot be read is not Node's.
    }
    return new TypeError(
      "A request from @expressots/micro/node cannot be passed to fetch() as it is. " +
        "Pass request.clone(), or new Request(url, request) to send it elsewhere.",
      { cause: error },
    );
  }

  [UNMATCHED](): Promise<Response> | undefined {
    const { fallback, environment } = this.#adapter;
    if (!fallback) return undefined;
    return (this[HANDOVER] ??= handOver(this.#req, this.#res, fallback, environment)?.then(
      sentWith,
    ));
  }

  [CLIENT_ADDRESS](): string | undefined {
    return this.#adapter.addressOf(this.#req);
  }

  /** The real `Request`, built the first time code needs one. */
  [TO_REQUEST](): Request {
    if (this[REAL]) return this[REAL];
    const method = this.method;
    const init: RequestInit & { duplex?: "half" } = {
      method,
      headers: this.headers,
      signal: this.signal,
    };
    if (method !== "GET" && method !== "HEAD") {
      const state = this.#body;
      if (state === "reading") {
        throw new TypeError("The request body is being read by ctx.body(): await it first.");
      }
      if (Array.isArray(state)) init.body = toBytes(state);
      else if (state === "unread") {
        init.body = this.#adapter.fallback
          ? lazyBody(this.#req)
          : (Readable.toWeb(this.#req) as ReadableStream);
      }
      init.duplex = "half";
    }
    return (this[REAL] = new FetchRequest(this.#href, init));
  }
}

Object.setPrototypeOf(NodeRequest.prototype, FetchRequest.prototype);
forward(NodeRequest.prototype, FetchRequest.prototype, (self) =>
  (self as NodeRequest)[TO_REQUEST](),
);
Object.defineProperty(NodeRequest.prototype, Symbol.toStringTag, { value: "Request" });

/**
 * A response to a handler's plain value: a string body, a status and
 * headers, written to the socket as they are unless code touches the
 * response, which then becomes a real `Response`.
 */
export class LightResponse {
  [LIGHT_PARTS]: LightParts | undefined;
  [REAL]: Response | undefined;
  /** Made when `headers` is first read, so a response nothing touches has none. */
  [HEADERS]: LightHeaders | undefined;

  constructor(body: string | null, status: number, headers: Record<string, string>) {
    this[LIGHT_PARTS] = [body, status, headers];
  }

  get headers(): Headers {
    const headers =
      this[HEADERS] ??
      (this[LIGHT_PARTS] ? (this[HEADERS] = new LightHeaders(this)) : realResponse(this).headers);
    return headers as unknown as Headers;
  }

  get status(): number {
    return this[LIGHT_PARTS]?.[1] ?? (this[REAL] as Response).status;
  }

  get ok(): boolean {
    const status = this.status;
    return status >= 200 && status < 300;
  }
}

/** What the middleware around a fallback gets back for its response, already sent: the status. */
export function sentWith(status: number): Response {
  return new LightResponse(null, status, {}) as unknown as Response;
}

function realResponse(self: LightResponse): Response {
  const parts = self[LIGHT_PARTS];
  if (parts) {
    const [body, status, record] = parts;
    // As pairs when there are several cookies: a record would join them into one.
    const headers = Array.isArray(record["set-cookie"])
      ? Object.entries(record).flatMap(([name, value]) =>
          [value].flat().map((item): [string, string] => [name, item]),
        )
      : (record as Record<string, string>);
    const real = new FetchResponse(body, { status, headers });
    // `Response` gives a string body a type of its own, also where middleware deleted it.
    if (!("content-type" in record)) real.headers.delete("content-type");
    self[REAL] = real;
    self[LIGHT_PARTS] = undefined;
  }
  return self[REAL] as Response;
}

Object.setPrototypeOf(LightResponse.prototype, FetchResponse.prototype);
forward(LightResponse.prototype, FetchResponse.prototype, (self) =>
  realResponse(self as LightResponse),
);
Object.defineProperty(LightResponse.prototype, Symbol.toStringTag, { value: "Response" });

/** A header name: an HTTP token. */
const NAME = /^[\w!#$%&'*+.^`|~-]+$/;

/**
 * A value that is sent as it is: printable ASCII, no space at either end. A
 * line break never matches. Text beyond ASCII would go out as UTF-8 when
 * Node sends the head and a string body together, and not as Latin-1.
 */
const VALUE = /^(?:[!-~](?:[\t -~]*[!-~])?)?$/;

/**
 * Names whose values are left to the real object: `append` joins cookies
 * with "; ", the two about the transfer do not go with the Content-Length a
 * light response is sent with, and a plain object cannot hold the last.
 */
const LEFT_TO_REAL = new Set(["cookie", "transfer-encoding", "trailer", "__proto__"]);

/** A method called with whatever arguments came, wrong ones too, so the errors are its own. */
type Method = (...args: Iterable<unknown> & Array<unknown>) => never;

/**
 * The headers of a {@link LightResponse}, read and written in its parts. All
 * state is the response's, so one kept in a variable stays live when the
 * response becomes a real one. Input that is not plainly valid goes to the
 * real `Headers`, which normalizes or refuses it, as does all it has beyond
 * these methods, such as iteration.
 */
class LightHeaders {
  readonly [OWNER]: LightResponse;

  constructor(owner: LightResponse) {
    this[OWNER] = owner;
  }

  /* eslint-disable prefer-rest-params -- no array per call, and the real method sees how many there were */
  get(name: string): string | null {
    const record = recordOf(this, name);
    if (!record) return (realHeaders(this).get as Method)(...arguments);
    // Not `in`: "constructor" is a header name too.
    const value = record[name.toLowerCase()];
    if (typeof value === "string") return value;
    return Array.isArray(value) ? value.join(", ") : null;
  }

  has(name: string): boolean {
    const record = recordOf(this, name);
    if (!record) return (realHeaders(this).has as Method)(...arguments);
    return Object.prototype.hasOwnProperty.call(record, name.toLowerCase());
  }

  set(name: string, value: string): void {
    const record = writableRecordOf(this, name, value);
    if (!record) return (realHeaders(this).set as Method)(...arguments);
    record[name.toLowerCase()] = value;
  }

  append(name: string, value: string): void {
    const record = writableRecordOf(this, name, value);
    // Joining "" leaves a space at the end, which only the real one keeps as it is.
    if (!record || value === "") return (realHeaders(this).append as Method)(...arguments);
    const key = name.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(record, key)) record[key] = value;
    else if (key === "set-cookie") record[key] = [record[key], value].flat();
    else record[key] = `${record[key] as string}, ${value}`;
  }

  delete(name: string): void {
    const record = recordOf(this, name);
    if (!record) return (realHeaders(this).delete as Method)(...arguments);
    delete record[name.toLowerCase()];
  }
  /* eslint-enable prefer-rest-params */

  getSetCookie(): Array<string> {
    const record = this[OWNER][LIGHT_PARTS]?.[2];
    return record ? [record["set-cookie"] ?? []].flat() : realHeaders(this).getSetCookie();
  }
}

/** The light response's headers, when it still is one and `name` can be a header's. */
function recordOf(self: LightHeaders, name: unknown): HeaderRecord | undefined {
  const parts = self[OWNER][LIGHT_PARTS];
  return parts && typeof name === "string" && NAME.test(name) ? parts[2] : undefined;
}

/** {@link recordOf}, when `value` can also be written there as it is. */
function writableRecordOf(
  self: LightHeaders,
  name: string,
  value: unknown,
): HeaderRecord | undefined {
  const record = recordOf(self, name);
  return record &&
    typeof value === "string" &&
    VALUE.test(value) &&
    !LEFT_TO_REAL.has(name.toLowerCase())
    ? record
    : undefined;
}

function realHeaders(self: LightHeaders): Headers {
  return realResponse(self[OWNER]).headers;
}

Object.setPrototypeOf(LightHeaders.prototype, FetchHeaders.prototype);
forward(LightHeaders.prototype, FetchHeaders.prototype, (self) =>
  realHeaders(self as LightHeaders),
);

const SHIM = Symbol.for("expressots.micro.requestShim");

/**
 * Replace `globalThis.Request` with a subclass that accepts a light request
 * where a `Request` goes, so `new Request(request)` works as it does with a
 * real one. Done once, by the first adapter that serves light requests, as
 * Hono's Node server does by default; any `Request` is still an instance.
 */
export function installRequestShim(): void {
  const Base = globalThis.Request as typeof FetchRequest & { [SHIM]?: true };
  if (Base[SHIM]) return;
  class Shim extends Base {
    static [Symbol.hasInstance](value: unknown): boolean {
      // `instanceof Request` holds for every Request, built before or after.
      return Function.prototype[Symbol.hasInstance].call(this === Shim ? Base : this, value);
    }

    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(
        typeof input === "object" && input !== null && TO_REQUEST in input
          ? (input as unknown as NodeRequest)[TO_REQUEST]()
          : input,
        init,
      );
    }
  }
  Object.defineProperty(Shim, "name", { value: "Request" });
  Object.defineProperty(Shim, SHIM, { value: true });
  Object.defineProperty(globalThis, "Request", {
    value: Shim,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}
