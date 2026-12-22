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
  EXPLAIN_ERROR,
  PARSED_URL,
  READ_BODY,
  RESPOND,
  UNMATCHED,
  type AdapterRequest,
  type DirectBody,
} from "../adapter-hooks.js";
import { handOver, lazyBody, type Fallback } from "./fallback.js";

/** The `Request` and `Response` of the runtime, as they were before any override. */
const FetchRequest = globalThis.Request;
const FetchResponse = globalThis.Response;

/** Turns a light request into a real `Request`; shared by every copy of the package. */
export const TO_REQUEST = Symbol.for("expressots.micro.toRequest");

/** A light response's parts while no code has touched it. */
export const LIGHT_PARTS = Symbol.for("expressots.micro.lightParts");

const REAL = Symbol("real");

/** Set once the fallback has the request: settles as {@link handOver}'s promise does. */
export const HANDOVER = Symbol("handover");

/** What a light response holds until it becomes a real one. */
export type LightParts = [body: string | null, status: number, headers: Record<string, string>];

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
 */
const FOREIGN_REQUEST = /reading 'window'|private member #state/;

/**
 * A request from Node's `IncomingMessage`. Its method, URL, headers and
 * signal, and the body read with `ctx.body()`, need no real `Request`.
 */
export class NodeRequest implements AdapterRequest {
  readonly [PARSED_URL]: URL;
  readonly #req: IncomingMessage;
  readonly #res: ServerResponse;
  readonly #href: string;
  readonly #fallback: Fallback | undefined;
  #headers: Headers | undefined;
  #abort: AbortController | undefined;
  #body: BodyState = "unread";
  [REAL]: Request | undefined;
  [HANDOVER]: Promise<Response> | undefined;

  constructor(req: IncomingMessage, res: ServerResponse, url: URL, fallback?: Fallback) {
    this.#req = req;
    this.#res = res;
    this[PARSED_URL] = url;
    this.#href = url.href;
    this.#fallback = fallback;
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
    // When the stack has frames they must name undici, so the same words
    // from the app's own code are left as they are; some runs have none.
    const failed = error as { name?: unknown; message?: unknown; stack?: unknown } | null;
    const stack = String(failed?.stack);
    if (
      failed?.name !== "TypeError" ||
      !FOREIGN_REQUEST.test(String(failed.message)) ||
      (stack.includes("\n    at ") && !stack.includes("undici"))
    ) {
      return error;
    }
    return new TypeError(
      "A request from @expressots/micro/node cannot be passed to fetch() as it is. " +
        "Pass request.clone(), or new Request(url, request) to send it elsewhere.",
      { cause: error },
    );
  }

  [UNMATCHED](): Promise<Response> | undefined {
    if (!this.#fallback) return undefined;
    return (this[HANDOVER] ??= handOver(this.#req, this.#res, this.#fallback)?.then(sentWith));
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
        init.body = this.#fallback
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

  constructor(body: string | null, status: number, headers: Record<string, string>) {
    this[LIGHT_PARTS] = [body, status, headers];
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
    const [body, status, headers] = parts;
    self[REAL] = new FetchResponse(body, { status, headers });
    self[LIGHT_PARTS] = undefined;
  }
  return self[REAL] as Response;
}

Object.setPrototypeOf(LightResponse.prototype, FetchResponse.prototype);
forward(LightResponse.prototype, FetchResponse.prototype, (self) =>
  realResponse(self as LightResponse),
);
Object.defineProperty(LightResponse.prototype, Symbol.toStringTag, { value: "Response" });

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
