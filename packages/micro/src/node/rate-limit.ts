/**
 * `rateLimit()`: a token bucket for each client, in this process's memory.
 */

import { adapterHooks, ENVIRONMENT, RESPOND } from "../adapter-hooks.js";
import { log } from "../log.js";
import { checkOptions, optionError } from "../middleware/option-error.js";
import type { Middleware } from "../micro.js";
import { PROBLEM_JSON, statusTitle } from "../problem.js";
import { hexOf, ipv4Number } from "./client-address.js";

/**
 * Options of {@link rateLimit}, named as in `express-rate-limit`.
 * @public API
 */
export interface RateLimitOptions {
  /** The window, in milliseconds. Defaults to 60000, a minute. */
  windowMs?: number;
  /** Requests a client may make at once; they come back evenly over a window. Defaults to 100. */
  max?: number;
}

/**
 * Clients remembered for each of two windows, so memory has a ceiling when
 * someone sends from a great many addresses. Past it the client seen first
 * is forgotten. Nobody gains by that: a sender with this many addresses has
 * a limit's worth of requests on each of them.
 */
const MAX_CLIENTS = 100_000;

/**
 * On a request of `createTestApp()`, which puts it there by its registered
 * name: an object for the test application it is sent to.
 */
const TEST_APP = /* @__PURE__ */ Symbol.for("expressots.micro.testApp");

/**
 * What a client is counted by. An IPv4 address, or the /64 of an IPv6 one,
 * which is the least a single subscriber gets. Numbers and short strings of
 * their own: a slice of a header would keep the whole header in memory.
 */
function keyOf(address: string | undefined): string | number {
  if (address === undefined) return "";
  return address.includes(":") ? hexOf(address).slice(0, 16) : ipv4Number(address);
}

/**
 * Limit how often one client may call, by its address: past the limit it is
 * answered with 429 and `Retry-After`, before guards, schemas and the handler
 * run. Put it on the routes that need it, such as sign-in, not on the whole
 * application: people behind one address share a limit.
 *
 * Each call makes a limit of its own, counted in this process alone. Behind a
 * proxy, tell `serve()` with `trustProxy`, or every client shares one limit.
 *
 * @example
 * ```typescript
 * app.post("/sign-in", rateLimit({ windowMs: 60_000, max: 10 }), signIn);
 *
 * // v5: before the guards
 * @POST("/sign-in", { public: true, middleware: [rateLimit()], body: SignIn })
 * ```
 * @throws FrameworkError EXP4006 when an option is not valid.
 * @public API
 */
export function rateLimit(options: RateLimitOptions = {}): Middleware {
  checkOptions("rateLimit", options, ["windowMs", "max"]);
  const { windowMs = 60_000, max = 100 } = options;
  if (!Number.isSafeInteger(windowMs) || windowMs < 1000) {
    throw optionError(
      "rateLimit",
      "windowMs",
      windowMs,
      "Give whole milliseconds, 1000 or more: 60_000 is a minute.",
    );
  }
  if (!Number.isSafeInteger(max) || max < 1) {
    throw optionError("rateLimit", "max", max, "Give a whole number of requests, 1 or more.");
  }

  return limiter(windowMs, max);
}

/** The middleware, counting for the application itself, or for one test application. */
function limiter(windowMs: number, max: number, testApp?: object): Middleware {
  // One number for each client: the time at which all its requests are paid
  // back, each costing `cost` milliseconds. No more than a window ahead.
  const cost = windowMs / max;
  // A client not seen for a window owes nothing. So no entry needs a time of
  // its own or a timer: once a window, the older of two maps is dropped whole.
  let current = new Map<string | number, number>();
  let previous = current;
  let oldest = current.keys();
  let rotateAt = 0;
  let warnedAt = -Infinity;
  // The middleware is made once, with the routes, and test applications share it.
  let forTests: WeakMap<object, Middleware> | undefined;

  return function rateLimit(request, ctx, next) {
    const sentTo = (request as { [TEST_APP]?: object })[TEST_APP];
    if (sentTo !== testApp && sentTo !== undefined) {
      forTests ??= new WeakMap();
      let own = forTests.get(sentTo);
      if (!own) forTests.set(sentTo, (own = limiter(windowMs, max, sentTo)));
      return own(request, ctx, next);
    }
    const now = performance.now();
    if (now >= rotateAt) {
      previous = current;
      current = new Map();
      oldest = current.keys();
      rotateAt = now + windowMs;
    }
    const address = ctx.clientAddress;
    // The client has gone, and its address with it: do no work for it.
    const gone = address === undefined && request.signal.aborted;
    if (address === undefined && !gone && now - warnedAt >= windowMs) {
      warnedAt = now;
      log(
        (ctx as { [ENVIRONMENT]?: string })[ENVIRONMENT],
        "warn",
        "rateLimit() cannot tell clients apart: this request has no client address, so all such requests share one limit.\n" +
          "  Fix: serve the application with serve() or toNodeHandler() from @expressots/micro/node, on Bun and Deno with serve() instead of an exported handler; behind a proxy on a Unix socket, with { trustProxy: 1 }. On Workers, use the platform's own rate limiting. In a test this is expected.",
      );
    }
    const key = keyOf(address);
    const owed = Math.max(0, (current.get(key) ?? previous.get(key) ?? 0) - now);
    const wait = owed + cost - windowMs;
    // Sums of `cost` are not exact: a hundredth of a request is not a refusal.
    if (!gone && wait <= cost / 100) {
      if (current.size >= MAX_CLIENTS && !current.has(key)) {
        current.delete(oldest.next().value as string | number);
      }
      current.set(key, now + owed + cost);
      return next();
    }

    const seconds = Math.max(1, Math.ceil(wait / 1000));
    const headers = {
      "content-type": PROBLEM_JSON,
      "retry-after": String(seconds),
      "cache-control": "no-store",
    };
    const body = JSON.stringify({
      type: "about:blank",
      title: statusTitle(429),
      status: 429,
      detail: `Too many requests. Try again in ${seconds} second${seconds === 1 ? "" : "s"}.`,
      instance: ctx.url.pathname,
    });
    const hooks = adapterHooks(request);
    return hooks
      ? hooks[RESPOND](body, 429, headers)
      : new Response(body, { status: 429, headers });
  };
}
