import { Logger } from "@expressots/core";
import { Request, Response, NextFunction } from "express";
import { settleContentType } from "../../express-utils/content-type.js";
import { CircuitBreaker, CircuitBreakerConfig } from "./circuit-breaker.js";
import { fetchFollowing } from "../follow-redirects.js";
import { readBody } from "../read-body.js";
import { isTextualContentType } from "../serverless/serverless-app.js";
import { isServiceFailure } from "./service-failure.js";

/**
 * Configuration for ServiceProxy
 */
export interface ServiceProxyConfig {
  /** Target service URL */
  target: string;
  /** How long to wait for the answer, and for each next part of it, in ms (default: 30000) */
  timeout?: number;
  /** Number of retries when the service cannot be reached or does not answer in time (default: 0) */
  retries?: number;
  /** Additional headers to add to proxied requests */
  headers?: Record<string, string>;
  /** Path rewrite function */
  pathRewrite?: (path: string) => string;
  /** Enable circuit breaker (default: false) */
  circuitBreaker?: boolean | CircuitBreakerConfig;
  /** Log requests (default: false) */
  debug?: boolean;
}

/**
 * The service's answer, with its body read and decompressed
 */
interface ProxyResponse {
  status: number;
  headers: Headers;
  body: Buffer;
}

/**
 * An error's text with the text of its causes: `fetch` says "fetch failed",
 * and only the cause names the refused connection.
 */
function describeError(error: unknown): string {
  const texts: Array<string> = [];
  let at = error as { message?: string; code?: string; cause?: unknown } | undefined;
  while (at && texts.length < 5) {
    texts.push(at.message || at.code || String(at));
    at = at.cause as typeof at;
  }
  return texts.join(": ");
}

/**
 * Headers of the service's answer that the caller does not get, besides those
 * its `Connection` names. Express sends the body anew, whole and decoded, and
 * the connection to the caller is Node's to describe.
 */
const NOT_COPIED = [
  // How the body was sent. `fetch` has decoded it, and drops the trailers.
  "content-encoding",
  "transfer-encoding",
  "trailer",
  // About the connection between proxy and service (RFC 9110, 7.6.1 and 11.7.1).
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-connection",
  "te",
  "upgrade",
];

/** Charsets in which the bytes of ASCII do not always mean ASCII. */
const NOT_ASCII_BASED = /;\s*charset\s*=\s*"?(?:utf-?(?:7|16|32)|ucs-|iso-2022-|hz-)/i;

/** Whether a body of this type is sent as UTF-8 text if its bytes are that. */
function isText(contentType: string | undefined): boolean {
  const type = contentType?.split(";", 1)[0].trim().toLowerCase();
  return isTextualContentType(type) && !NOT_ASCII_BASED.test(contentType ?? "");
}

/** The text of a body that is valid UTF-8, without a byte order mark. */
function decodeUtf8(body: Buffer): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return undefined;
  }
}

/** A path that is not passed on to the service. The caller gets a 400. */
class RefusedPathError extends Error {}

/**
 * Whether a path names one place in the service: it starts with a single
 * slash, every percent sign in it can be decoded, and once decoded it has no
 * `.` or `..` segment, with `\` separating segments as `/` does, and a segment
 * read up to its first `;`. A query that `pathRewrite` put behind the path is
 * not looked at.
 */
function isPlainPath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return false;
  try {
    const segments = decodeURIComponent(path.split(/[?#]/, 1)[0])
      .split(/[\\/]/)
      .map((segment) => segment.split(";", 1)[0]);
    return !segments.includes(".") && !segments.includes("..");
  } catch {
    return false;
  }
}

/**
 * Whether the target of a redirect has a plain path, both resolved and as the
 * service sent it. A `.` or `..` that is written out is an ordinary relative
 * address, which `new URL()` resolves.
 */
function isPlainRedirect(to: URL, location: string): boolean {
  const sent = location
    .replace(/[\t\r\n]/g, "") // as `new URL()` reads it
    .replace(/^(?:https?:)?(?:[\\/]{2}[^\\/?#]*)?/i, "")
    .split(/[?#]/, 1)[0]
    .split("/")
    .filter((segment) => segment !== "." && segment !== "..")
    .join("/");
  // Behind a segment of its own, because a relative address has no first slash.
  return isPlainPath(to.pathname) && isPlainPath(`/-/${sent}`);
}

/**
 * ServiceProxy - Proxy requests to other microservices.
 *
 * Features:
 * - Automatic request forwarding
 * - Path rewriting
 * - Custom headers
 * - Request timeout
 * - Retry support
 * - Optional circuit breaker integration
 *
 * A service that cannot be reached is answered with 502, 503 or 504 and a fixed
 * sentence. Its address and the cause are in the log.
 *
 * The path that `pathRewrite` returns starts with a single `/`, can be decoded
 * and has no `.` or `..` segment, encoded or not, also not before a `;`. Any
 * other path is answered with 400, and the service is not asked. An empty path
 * is `/`.
 *
 * The answer has the service's headers, without those about the service's own
 * connection, such as `Connection`, `Keep-Alive` and `Trailer`. Its body
 * arrives byte for byte, with the service's type. Text that is UTF-8 is
 * labelled so.
 *
 * No connection and no answer in time, which is when nothing arrives for
 * `timeout` ms, before the answer or in the middle of it, are retried and count for the circuit
 * breaker. Whatever the service answers, a 5xx too, goes to the caller. A
 * redirect inside the service is followed; one that leads to another origin, or
 * to a path that would be answered with 400, goes to the caller with its
 * `Location`.
 * A request that cannot be sent, such as one with the method TRACE, is answered
 * with 502 and neither retried nor counted.
 *
 * @example
 * ```typescript
 * // Proxy to user service
 * const userProxy = createProxy({
 *     target: "http://user-service:3001",
 *     pathRewrite: (path) => path.replace("/api/users", ""),
 *     timeout: 5000,
 *     retries: 3,
 *     circuitBreaker: true,
 * });
 *
 * app.Route.get("/api/users/*", userProxy.handler());
 * app.Route.post("/api/users/*", userProxy.handler());
 * ```
 */
export class ServiceProxy {
  private config: Required<Omit<ServiceProxyConfig, "circuitBreaker">> & {
    circuitBreaker?: CircuitBreaker;
  };
  private readonly logger: Logger = new Logger();

  constructor(config: ServiceProxyConfig) {
    this.config = {
      target: config.target,
      timeout: config.timeout ?? 30000,
      retries: config.retries ?? 0,
      headers: config.headers ?? {},
      pathRewrite: config.pathRewrite ?? ((path: string): string => path),
      debug: config.debug ?? false,
    };

    // Initialize circuit breaker if enabled
    if (config.circuitBreaker) {
      const cbConfig =
        typeof config.circuitBreaker === "object" ? config.circuitBreaker : undefined;
      this.config.circuitBreaker = new CircuitBreaker(cbConfig);
    }
  }

  /**
   * Create an Express handler for proxying requests
   */
  handler(): (req: Request, res: Response, next: NextFunction) => void {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    return async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
      try {
        const result = await this.proxyRequest(req);

        // Copy status and headers
        res.status(result.status);
        const named = (result.headers.get("connection") ?? "").toLowerCase().split(",");
        const notCopied = new Set([...NOT_COPIED, ...named.map((name) => name.trim())]);
        // The length is that of the compressed body.
        if (result.headers.has("content-encoding")) notCopied.add("content-length");
        result.headers.forEach((value: string, key: string) => {
          if (notCopied.has(key)) return;
          // One header for each cookie: `forEach` comes here once for each of them.
          res.setHeader(key, key === "set-cookie" ? result.headers.getSetCookie() : value);
        });

        this.sendBody(req, res, result.body);
      } catch (error: unknown) {
        const { name, message } = Object(error) as Partial<Error>;
        const failed = `${req.method} ${req.baseUrl}${req.path}: the proxy to ${this.serviceOrigin()}`;

        if (error instanceof RefusedPathError) {
          this.logger.warn(`${failed} answered 400: ${message}`, "service-proxy");
          res.status(400).type("json").json({
            error: "Bad request",
            message: "The path of the request cannot be passed on to the service.",
          });
        } else if (message === "Circuit breaker is OPEN") {
          // The failures that opened the circuit are logged with their cause.
          this.logger.warn(`${failed} answered 503: circuit breaker is open`, "service-proxy");
          res.status(503).type("json").json({ error: "Service temporarily unavailable" });
        } else if (name === "AbortError") {
          this.logger.error(
            `${failed} answered 504: no answer within ${this.config.timeout} ms`,
            "service-proxy",
            error,
          );
          res.status(504).type("json").json({ error: "Gateway timeout" });
        } else {
          this.logger.error(
            `${failed} answered 502: ${describeError(error)}`,
            "service-proxy",
            error,
          );
          res.status(502).type("json").json({
            error: "Bad gateway",
            message: "The request could not be passed on to the service.",
          });
        }
      }
    };
  }

  /**
   * Send the body behind the headers of the service that `res` has.
   */
  private sendBody(req: Request, res: Response, body: Buffer): void {
    settleContentType(res);
    const type = res.getHeader("Content-Type") as string | undefined;

    if (req.method !== "HEAD" && res.statusCode !== 204 && res.statusCode !== 304) {
      // Express labels a string as UTF-8, and leaves the type of a Buffer.
      res.send((isText(type) ? decodeUtf8(body) : undefined) ?? body);
      return;
    }

    // There is no body for `send()` to take a length and an ETag from.
    if (req.fresh) res.status(304);
    if (res.statusCode === 204 || res.statusCode === 304) {
      res.removeHeader("Content-Type");
      res.removeHeader("Content-Length");
    } else if (type && isText(type) && !/;\s*charset\s*=/i.test(type)) {
      res.setHeader("Content-Type", `${type}; charset=utf-8`);
    }
    res.end();
  }

  /** The target for the log, without a user name or password written in it. */
  private serviceOrigin(): string {
    const { target } = this.config;
    const origin = URL.canParse(target) ? new URL(target).origin : "null";
    // "users:3001" parses too, as a URL of the scheme "users:".
    return origin === "null" ? "a target that is not an http:// or https:// URL" : origin;
  }

  /**
   * Proxy a request to the target service
   */
  private async proxyRequest(req: Request): Promise<ProxyResponse> {
    const { url, init } = this.buildRequest(req, this.servicePath(req));

    const execute = async (): Promise<ProxyResponse> => {
      return await this.executeWithRetry(url, init);
    };

    if (this.config.circuitBreaker) {
      return await this.config.circuitBreaker.execute(execute, (error) =>
        isServiceFailure(error, url, init),
      );
    }

    return await execute();
  }

  /**
   * The path that is asked of the service, or a {@link RefusedPathError}.
   */
  private servicePath(req: Request): string {
    const rewritten = this.config.pathRewrite(req.path);
    // Encoded, so that the path that is checked is the path that is sent.
    const path =
      rewritten === ""
        ? "/"
        : rewritten.replace(/[^!-\uffff]/g, (character) => encodeURIComponent(character));

    if (!isPlainPath(path)) {
      throw new RefusedPathError(
        `the path${path === req.path ? "" : " that pathRewrite returned"} has to start with a single "/", without a "." or ".." segment and without a "%" that cannot be decoded`,
      );
    }
    return path;
  }

  /**
   * Execute request with retry logic
   */
  private async executeWithRetry(
    url: string,
    init: RequestInit,
    attempt: number = 0,
  ): Promise<ProxyResponse> {
    try {
      return await this.executeRequest(url, init);
    } catch (error) {
      if (attempt < this.config.retries && isServiceFailure(error, url, init)) {
        // Exponential backoff
        await this.delay(Math.pow(2, attempt) * 100);
        return await this.executeWithRetry(url, init, attempt + 1);
      }
      throw error;
    }
  }

  /**
   * The request to the service, the same one for each attempt
   */
  private buildRequest(req: Request, path: string): { url: string; init: RequestInit } {
    // Append the validated path to the trusted origin so user input can
    // never control the scheme or host. Matches the previous
    // `new URL(path, target)` semantics, where an absolute path replaces
    // the target's own path.
    const url = new URL(new URL(this.config.target).origin + path);

    // Copy query parameters
    Object.entries(req.query).forEach(([key, value]) => {
      if (typeof value === "string") {
        url.searchParams.append(key, value);
      }
    });

    // Build headers
    const headers: Record<string, string> = {
      ...this.extractHeaders(req),
      ...this.config.headers,
    };

    const init: RequestInit = { method: req.method, headers };

    // Add body for non-GET requests
    if (req.method !== "GET" && req.method !== "HEAD" && req.body) {
      init.body = JSON.stringify(req.body);
      headers["content-type"] = "application/json";
    }

    if (this.config.debug) {
      console.log(`[Proxy] ${req.method} ${url.toString()}`);
    }

    return { url: url.toString(), init };
  }

  /**
   * Execute a single request
   */
  private async executeRequest(url: string, init: RequestInit): Promise<ProxyResponse> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);

    try {
      // A redirect to another origin is the caller's to follow.
      const response = await fetchFollowing(
        url,
        init,
        controller.signal,
        () => undefined,
        isPlainRedirect,
      );
      clearTimeout(timeoutId);
      return {
        status: response.status,
        headers: response.headers,
        body: await readBody(response, controller, this.config.timeout),
      };
    } catch (error) {
      clearTimeout(timeoutId);
      throw error;
    }
  }

  /**
   * Extract relevant headers from incoming request
   */
  private extractHeaders(req: Request): Record<string, string> {
    const headers: Record<string, string> = {};
    const forwardHeaders = [
      "authorization",
      "content-type",
      "accept",
      "user-agent",
      "x-request-id",
      "x-trace-id",
      "x-span-id",
      "x-correlation-id",
    ];

    forwardHeaders.forEach((header) => {
      const value = req.headers[header];
      if (typeof value === "string") {
        headers[header] = value;
      }
    });

    // Add X-Forwarded headers
    headers["x-forwarded-for"] = req.ip || req.socket.remoteAddress || "unknown";
    headers["x-forwarded-host"] = req.headers.host || "";
    headers["x-forwarded-proto"] = req.protocol;

    return headers;
  }

  /**
   * Delay helper
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Get circuit breaker stats (if enabled)
   */
  getCircuitBreakerStats(): ReturnType<CircuitBreaker["getStats"]> | undefined {
    return this.config.circuitBreaker?.getStats();
  }
}

/**
 * Create a new service proxy
 */
export function createProxy(config: ServiceProxyConfig): ServiceProxy {
  return new ServiceProxy(config);
}
