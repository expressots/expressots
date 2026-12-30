// Where the middleware of `this.Middleware.add({ path, middlewares })` runs,
// and the start warning for a path that no route has.

import {
  startupWarning,
  FrameworkError,
  middlewareNameOf,
  type ExpressoMiddleware,
  type FrameworkErrorDetails,
} from "@expressots/core";
import express from "express";
import type { MiddlewareConfig } from "../application-express.types.js";
import { callInstance } from "./thrown-error.js";
import { withUnreadBodyHeaders } from "./unread-body-headers.js";

/** On a handler whose number of parameters does not say that it answers. */
const ANSWERS = Symbol("expressots.answers");

/** Handlers that take `next` and answer all the same, by name. */
const ANSWERING = new Set(["serveStatic", "spaHandler", "mounted_app"]);

/** Characters of a path that make it a pattern, a `:param` aside. */
const PATTERN = /[*{}()[\]?+!\\]/;

/** The middleware of one path, as it was mounted. */
export interface MountedPath {
  /** As the application wrote it. */
  path: string;
  /** Where Express has it. */
  at: Array<string | RegExp>;
  handlers: Array<express.RequestHandler>;
  /** As they were given. */
  middlewares: ReadonlyArray<unknown>;
}

/**
 * The global prefix with one leading slash and no trailing one: `/api` for
 * `api`, `/api` and `/api/`. Without a prefix it is `/`.
 */
export function normalizePrefix(prefix: string | undefined): string {
  let cleaned = prefix ?? "";
  while (cleaned.endsWith("/")) cleaned = cleaned.slice(0, -1);
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

/**
 * Join the global prefix and a path with exactly one slash. An empty path is
 * `/`: everything below the prefix.
 */
export function joinPrefix(prefix: string | undefined, path: string | undefined): string {
  const root = normalizePrefix(prefix);
  const own = String(path ?? "")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/|\/$/g, "");
  if (!own) return root;
  // `{/v:version}` has its slash inside.
  return `${root === "/" ? "" : root}${own.startsWith("{/") ? "" : "/"}${own}`;
}

/**
 * Where the middleware for `path` is mounted: below the prefix and, when the
 * path begins with the prefix itself, also as it is written. Each path of a
 * list is read like this; a RegExp is left to Express as it is.
 */
export function mountPaths(prefix: string | undefined, path: unknown): Array<string | RegExp> {
  if (path instanceof RegExp) return [path];
  if (Array.isArray(path) && path.length > 0) {
    return [...new Set(path.flatMap((one) => mountPaths(prefix, one)))];
  }
  const own = String(path ?? "");
  const root = normalizePrefix(prefix);
  const joined = joinPrefix(root, own);
  if (root === "/") return [joined];
  // `/api{*rest}` is for `/api` too, which `/api/{*rest}` is not. It comes
  // first, so that `req.params` stay what they were. Below `/:tenant` there
  // is no such path: Express cannot read `/:tenant{*rest}`.
  if (/^[*{:]/.test(own)) {
    const direct = `${root}${own}`;
    return direct !== joined && isReadable(direct) ? [direct, joined] : [joined];
  }
  const written = joinPrefix("/", own);
  return isBelow(written, root) ? [joined, written] : [joined];
}

/** Whether Express can read a path. */
function isReadable(path: string): boolean {
  try {
    express.Router().use(path, () => {});
    return true;
  } catch {
    return false;
  }
}

/** Whether `path` is `parent` or below it, read by segments as Express does. */
function isBelow(path: string, parent: string): boolean {
  return `${path}/`.toLowerCase().startsWith(`${parent}/`.toLowerCase());
}

/** Say that this handler can answer, whatever its parameters are. */
export function markAnswering<T extends object>(handler: T): T {
  return Object.assign(handler, { [ANSWERS]: true });
}

/**
 * Whether a handler can be the end of a request: a router or an application,
 * a function that takes no `next`, or one known to answer.
 */
function canAnswer(handler: unknown): boolean {
  if (typeof handler !== "function") return false;
  return (
    handler.length < 3 ||
    ANSWERS in handler ||
    "stack" in handler ||
    "handle" in handler ||
    "upgrade" in handler ||
    ANSWERING.has(handler.name)
  );
}

/**
 * The function Express calls for a middleware: the function itself, or the
 * `handler` or `use` method of an object, whose promise rejects with an error.
 *
 * @returns `undefined` for an object that has neither.
 */
export function toHandler(middleware: unknown): express.RequestHandler | undefined {
  if (typeof middleware === "function") return middleware as express.RequestHandler;
  const object = middleware as Partial<ExpressoMiddleware> & {
    handler?: express.RequestHandler;
  };
  if (typeof object?.handler === "function") {
    // Not bound: Express reads a function of four parameters as one for errors.
    const call: express.RequestHandler = (req, res, next) =>
      callInstance(object, "handler", req, res, next);
    return canAnswer(object.handler) ? markAnswering(call) : call;
  }
  if (typeof object?.use !== "function") return undefined;
  // Express gives a method of four parameters the errors.
  if (object.use.length > 3) return object.use.bind(object) as express.RequestHandler;
  const call: express.RequestHandler = (req, res, next) =>
    callInstance(object, "use", req, res, next);
  return canAnswer(object.use as express.RequestHandler) ? markAnswering(call) : call;
}

/**
 * Mount the middleware of one path. All its places share one layer for each
 * handler, so a request runs it once.
 *
 * @param at - Where: see {@link mountPaths}.
 * @param onUnusable - Told of each middleware that has nothing to call.
 */
export function mountPath(
  app: express.Application,
  at: Array<string | RegExp>,
  { path = "", middlewares }: MiddlewareConfig,
  onUnusable: (middleware: unknown) => void,
): MountedPath {
  const handlers: Array<express.RequestHandler> = [];
  for (const middleware of middlewares) {
    const handler = toHandler(middleware);
    if (!handler) {
      onUnusable(middleware);
      continue;
    }
    try {
      app.use(at.length === 1 ? at[0] : at, ...withUnreadBodyHeaders(handler));
    } catch (error) {
      throw new FrameworkError(
        `Express cannot read the path "${path}" of this.Middleware.add().`,
        "EXP4014",
        {
          requestedBy: added(path, middlewares),
          why: error instanceof Error ? error.message : String(error),
          fix: "write a parameter as /users/:id, everything below a path as /files, a wildcard with a name as /files/*rest, and an optional part as /files{/:name}.",
        },
      );
    }
    handlers.push(handler);
  }
  return { path, at, handlers, middlewares };
}

/** An entry of `Middleware.getMiddlewarePipeline()`, as far as it is read here. */
interface PipelineEntry {
  middleware: unknown;
  baseName?: string;
  isBuiltIn?: boolean;
}

/** Whether an entry is the page of `static({ spa: true })`, which runs after the routes. */
export function isSpaFallback({ baseName, isBuiltIn }: PipelineEntry): boolean {
  return isBuiltIn === true && baseName === "spa-fallback";
}

/**
 * Mount the pages of `static({ spa: true })`. It is called after the routes.
 * Each is where its files are: below its prefix, or everywhere without one.
 *
 * @returns The entries, and where they are.
 */
export function mountSpaFallbacks(
  app: express.Application,
  prefix: string | undefined,
  pipeline: ReadonlyArray<PipelineEntry>,
): Array<MountedPath> {
  const pages = pipeline
    .filter(isSpaFallback)
    .map(({ middleware }) =>
      typeof middleware === "function"
        ? { path: "", middlewares: [middleware as express.RequestHandler] }
        : (middleware as MiddlewareConfig),
    );
  // The page of `/admin` goes before one for every path.
  pages.sort((a, b) => (b.path ?? "").length - (a.path ?? "").length);
  return pages.map((page) =>
    mountPath(app, page.path ? mountPaths(prefix, page.path) : ["/"], page, () => {}),
  );
}

/** `this.Middleware.add({ … })` as the application wrote it, for a message. */
function added(path: string, middlewares: ReadonlyArray<unknown>): string {
  const names = middlewares.map((one) =>
    typeof one === "function"
      ? middlewareNameOf(one) || "a function"
      : (one?.constructor?.name ?? "unknown"),
  );
  return `this.Middleware.add({ path: "${path}", middlewares: [${names.join(", ")}] })`;
}

const segmentsOf = (path: string): Array<string> => path.toLowerCase().split("/").filter(Boolean);

/** Whether a request for `route` can be one for `mount`, which has all below it. */
function fits(mount: string, route: string): boolean {
  const wanted = segmentsOf(mount);
  const has = segmentsOf(route);
  for (let index = 0; index < wanted.length; index++) {
    const [one, other] = [wanted[index], has[index]];
    if (PATTERN.test(one) || (other !== undefined && PATTERN.test(other))) return true;
    if (other === undefined) return false;
    if (one !== other && !one.includes(":") && !other.includes(":")) return false;
  }
  return true;
}

/** The controllers' routes. */
interface ServedRoutes {
  /** As it is mounted on the application. */
  readonly router: unknown;
  /** The full path of each. */
  readonly routes: ReadonlyArray<string>;
}

interface StackLayer {
  handle?: unknown;
  route?: { path?: unknown };
}

/**
 * The paths that are answered: the routes of the controllers, and what the
 * application added by hand.
 *
 * @returns `undefined` when something is added whose paths cannot be read.
 */
function answeredPaths(
  app: express.Application,
  { router, routes }: ServedRoutes,
  mounted: ReadonlyArray<MountedPath>,
): Array<string> | undefined {
  const paths = [...routes];
  const withPath = new Set<unknown>();
  for (const { at, handlers } of mounted) {
    for (const handler of handlers) withPath.add(handler);
    if (!handlers.some(canAnswer)) continue;
    if (!areTexts(at)) return undefined;
    paths.push(...at.map((one) => joinPrefix(one, "*rest")), ...at);
  }
  for (const layer of (app.router as unknown as { stack: Array<StackLayer> }).stack) {
    // Behind the controllers come the 404 and the errors.
    if (layer.handle === router) break;
    if (layer.route) {
      const own = [layer.route.path].flat();
      if (!areTexts(own)) return undefined;
      paths.push(...own);
    } else if (!withPath.has(layer.handle) && canAnswer(layer.handle)) return undefined;
  }
  return paths;
}

function areTexts(paths: ReadonlyArray<unknown>): paths is Array<string> {
  return paths.every((one) => typeof one === "string");
}

/** The number of letters to change to get from one text to the other. */
function distance(from: string, to: string): number {
  let row = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let i = 1; i <= from.length; i++) {
    const next = [i];
    for (let j = 1; j <= to.length; j++) {
      const change = from[i - 1] === to[j - 1] ? 0 : 1;
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + change));
    }
    row = next;
  }
  return row[to.length];
}

/** The route that is most like `path`, and what to write for it. */
function nearest(
  path: string,
  prefix: string,
  routes: ReadonlyArray<string>,
): { route: string; write: string; isLike: boolean } {
  const below = (full: string): string =>
    prefix !== "/" && isBelow(full, prefix) ? full.slice(prefix.length) || "/" : full;
  const wanted = below(joinPrefix("/", path)).toLowerCase();
  let best = { route: routes[0], write: "/", isLike: false };
  let least = Infinity;
  for (const route of routes) {
    let write = "";
    for (const segment of below(route).split("/").filter(Boolean)) {
      write += `/${segment}`;
      const cost = distance(wanted, write.toLowerCase());
      if (cost >= least) continue;
      least = cost;
      best = { route, write, isLike: cost * 2 <= Math.max(wanted.length, write.length) };
    }
  }
  return best;
}

/**
 * Warn, in every environment, of each configured path that fits no route of
 * the application (EXP4014). Nothing is said when that is not certain: with
 * something added by hand whose paths cannot be read, or without a route.
 *
 * @param prefix - Normalized: see {@link normalizePrefix}.
 */
export function warnOfUnusedPaths(
  app: express.Application,
  served: ServedRoutes,
  prefix: string,
  mounted: ReadonlyArray<MountedPath>,
): void {
  try {
    findUnusedPaths(app, served, prefix, mounted);
  } catch {
    // A check must never stop a start.
  }
}

function findUnusedPaths(
  app: express.Application,
  served: ServedRoutes,
  prefix: string,
  mounted: ReadonlyArray<MountedPath>,
): void {
  if (mounted.length === 0 || served.routes.length === 0) return;
  const answered = answeredPaths(app, served, mounted);
  if (!answered) return;

  for (const { path, at, handlers, middlewares } of mounted) {
    // A list or a RegExp is not judged.
    if (handlers.length === 0 || typeof path !== "string" || !areTexts(at)) continue;
    if (at.some((one) => answered.some((route) => fits(one, route)))) continue;
    startupWarning(
      "EXP4014",
      () => ({
        summary: `The middleware for path "${path}" fits no route of the application.`,
        details: unusedPath(path, at, prefix, served.routes, middlewares),
      }),
      `${path} ${at.join(" ")}`,
    );
  }
}

function unusedPath(
  path: string,
  at: ReadonlyArray<string>,
  prefix: string,
  routes: ReadonlyArray<string>,
  middlewares: ReadonlyArray<unknown>,
): FrameworkErrorDetails {
  const { route, write, isLike } = nearest(path, prefix, routes);
  const joined = prefix === "/" ? "" : ` The prefix ${prefix} is put before it.`;
  const wrapped = [...new Set(middlewares.map(asRouter))].join(" or ");
  return {
    why: `it is mounted at ${at.join(" and ")}, and no route is there or below. The nearest is ${route}.`,
    fix: `write ${isLike ? "" : "the path of a route in this.Middleware.add(), such as "}path: "${write}"${isLike ? " in this.Middleware.add()" : ""}.${joined} A middleware that answers this path itself is fine: give it as ${wrapped}, and this message ends.`,
  };
}

/** What to write for a middleware that answers its path: a router can. */
function asRouter(middleware: unknown): string {
  if (typeof middleware === "function") return "express.Router().use(middleware)";
  const method =
    typeof (middleware as { handler?: unknown })?.handler === "function" ? "handler" : "use";
  return `express.Router().use(middleware.${method}.bind(middleware))`;
}
