/**
 * Paths: compiling a route's path, matching a request against it, and
 * finding the routes closest to a path that matched none.
 *
 * Matching follows Express's defaults, so an application moved from
 * `micro()` on Express keeps its URLs: case-insensitive, a trailing slash
 * ignored, `:name` for a parameter, `*name` for the rest of the path.
 */

import { HttpError } from "./problem.js";

/** A route's path, compiled. */
export interface CompiledPath {
  /** The path as written, with the global prefix. */
  path: string;
  regex: RegExp;
  /** Parameter names, in the order of the regular expression's groups. */
  keys: Array<string>;
}

const PARAM = /:([A-Za-z_$][\w$]*)/g;
const NAME = /^[A-Za-z_$][\w$]*$/;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Join a prefix and a path into one path with a leading slash and no
 * trailing one (the root stays `/`).
 */
export function joinPath(prefix: string, path: string): string {
  const joined = `/${prefix}/${path}`.replace(/\/{2,}/g, "/");
  return joined.length > 1 ? joined.replace(/\/$/, "") : joined;
}

/**
 * Compile a route path.
 *
 * @throws An error naming the path, when a parameter or wildcard has no
 *   valid name or a wildcard is not the last segment.
 */
export function compilePath(path: string): CompiledPath {
  const keys: Array<string> = [];
  const segments = path.split("/").filter(Boolean);
  let source = "";

  segments.forEach((segment, index) => {
    if (segment.startsWith("*")) {
      const name = segment.slice(1);
      if (!NAME.test(name)) {
        throw new Error(
          `Route "${path}": a wildcard needs a name, as in "/*rest". The value is the rest of the path.`,
        );
      }
      if (index !== segments.length - 1) {
        throw new Error(`Route "${path}": a wildcard can only be the last segment.`);
      }
      keys.push(name);
      source += "/(.+)";
      return;
    }

    let pattern = "";
    let last = 0;
    for (const match of segment.matchAll(PARAM)) {
      const start = match.index ?? 0;
      pattern += escape(segment.slice(last, start)) + "([^/]+?)";
      keys.push(match[1]);
      last = start + match[0].length;
    }
    const rest = segment.slice(last);
    if (rest.includes(":")) {
      throw new Error(
        `Route "${path}": "${segment}" has a ":" that does not start a parameter name.`,
      );
    }
    source += "/" + pattern + escape(rest);
  });

  return { path, keys, regex: new RegExp(`^${source}/?$`, "i") };
}

/**
 * Match a pathname against a compiled path.
 *
 * @returns The decoded parameters, or `undefined` when the path does not
 *   match.
 * @throws HttpError 400 when a parameter is not valid percent-encoding.
 */
export function matchPath(
  compiled: CompiledPath,
  pathname: string,
): Record<string, string> | undefined {
  const match = compiled.regex.exec(pathname);
  if (!match) return undefined;
  const params: Record<string, string> = {};
  compiled.keys.forEach((key, index) => {
    const raw = match[index + 1];
    try {
      params[key] = decodeURIComponent(raw);
    } catch {
      throw new HttpError(400, `The path parameter "${key}" is not valid percent-encoding.`);
    }
  });
  return params;
}

/** Whether a pathname is a mount path or below it, as Express's `app.use(path)` decides. */
export function underMount(mount: string, pathname: string): boolean {
  if (mount === "/") return true;
  const path = pathname.toLowerCase();
  const base = mount.toLowerCase();
  return path === base || path.startsWith(base + "/");
}

/** A route offered in a 404's `suggestions`. */
export interface RouteSuggestion {
  method: string;
  path: string;
  /** How close the route is to the request, from 0 to 100. */
  similarity: number;
  reason: string;
}

function levenshtein(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] =
        a[i - 1] === b[j - 1]
          ? previous[j - 1]
          : 1 + Math.min(previous[j], current[j - 1], previous[j - 1]);
    }
    previous = current;
  }
  return previous[b.length];
}

/** A path with its parameters and ids replaced, so `/users/7` and `/users/:id` compare equal. */
function normalize(path: string): string {
  return (path.replace(/\/$/, "") || "/")
    .replace(/:[^/]+/g, ":param")
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "/:id")
    .replace(/\/\d+/g, "/:id");
}

/**
 * The routes closest to a request that matched none, as core's suggestion
 * engine finds them: by edit distance between the normalized paths, with
 * the same threshold, reasons and limit.
 */
export function suggestRoutes(
  routes: Array<{ method: string; path: string }>,
  method: string,
  pathname: string,
): Array<RouteSuggestion> {
  const requested = normalize(pathname);
  const found: Array<RouteSuggestion> = [];
  const seen = new Set<string>();

  for (const route of routes) {
    const candidate = normalize(route.path);
    const longest = Math.max(requested.length, candidate.length);
    const similarity = longest === 0 ? 1 : 1 - levenshtein(requested, candidate) / longest;
    if (similarity < 0.3) continue;

    let reason: string;
    if (candidate === requested && route.method !== method) {
      reason = `Route exists but method is ${route.method} (you used ${method})`;
    } else if (similarity >= 0.8) {
      reason = "Very similar route";
    } else if (similarity >= 0.6) {
      reason = "Similar route";
    } else if (route.path.startsWith(pathname)) {
      reason = "Route starts with this path";
    } else {
      reason = "Possible match";
    }
    seen.add(`${route.method} ${route.path}`);
    found.push({
      method: route.method,
      path: route.path,
      similarity: Math.round(similarity * 100),
      reason,
    });
  }

  found.sort((a, b) => b.similarity - a.similarity);

  const prefix = pathname.replace(/\/$/, "") || "/";
  for (const route of routes) {
    if (!seen.has(`${route.method} ${route.path}`) && route.path.startsWith(prefix)) {
      found.push({
        method: route.method,
        path: route.path,
        similarity: 50,
        reason: "Route starts with this path",
      });
    }
  }
  return found.slice(0, 3);
}

/** The methods a route can have; HEAD is answered by GET routes. */
const ROUTE_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

/**
 * The literal segments a route path starts with, lowercased: a request can
 * match the path only when its own first segments are these. Stops at a
 * parameter, a wildcard, or a segment with characters other than printable
 * ASCII, whose case-insensitive match a lowercase compare might not mirror.
 */
function literalPrefix(path: string): Array<string> {
  const literal: Array<string> = [];
  for (const segment of path.split("/")) {
    if (segment === "") continue;
    if (segment.startsWith("*") || segment.includes(":") || !/^[\x20-\x7e]+$/.test(segment)) break;
    literal.push(segment.toLowerCase());
  }
  return literal;
}

interface IndexNode {
  children: Map<string, IndexNode>;
  /** Routes whose literal prefix ends here: their position in the stack, and method. */
  routes: Array<{ at: number; method: string }>;
  parent: IndexNode | undefined;
  /** For each method, the stack positions a request reaching this node has to try, in order. */
  lists: Map<string, Array<number>>;
}

const indexNode = (parent: IndexNode | undefined): IndexNode => ({
  children: new Map(),
  routes: [],
  parent,
  lists: new Map(),
});

/**
 * Which layers of the stack a request can reach, so it tries a few routes
 * instead of every one. Routes sit in a tree under the literal segments
 * their paths start with; a request walks the tree along its own segments,
 * and only routes on that walk can match. The answer keeps the stack's
 * order and every middleware layer, so the first route that matches is the
 * one it always was, and the route's regular expression still decides.
 */
export class RouteIndex {
  readonly #root = indexNode(undefined);
  readonly #middleware: Array<number> = [];
  readonly #nodes: Array<IndexNode> = [this.#root];

  addRoute(at: number, method: string, path: string): void {
    let node = this.#root;
    for (const segment of literalPrefix(path)) {
      let child = node.children.get(segment);
      if (!child) {
        child = indexNode(node);
        node.children.set(segment, child);
        this.#nodes.push(child);
      }
      node = child;
    }
    node.routes.push({ at, method });
    this.#forget();
  }

  addMiddleware(at: number): void {
    this.#middleware.push(at);
    this.#forget();
  }

  /** The stack positions to try for a request, in stack order. */
  candidates(method: string, pathname: string): Array<number> {
    let node = this.#root;
    let start = 1;
    while (start < pathname.length) {
      let end = pathname.indexOf("/", start);
      if (end === -1) end = pathname.length;
      if (end > start) {
        const child = node.children.get(pathname.slice(start, end).toLowerCase());
        if (!child) break;
        node = child;
      }
      start = end + 1;
    }
    // A method no route can have reaches only middleware, under one key.
    const key = method === "HEAD" ? "GET" : ROUTE_METHODS.has(method) ? method : "";
    let list = node.lists.get(key);
    if (!list) {
      list = [...this.#middleware];
      for (let at: IndexNode | undefined = node; at; at = at.parent) {
        for (const route of at.routes) if (route.method === key) list.push(route.at);
      }
      list.sort((a, b) => a - b);
      node.lists.set(key, list);
    }
    return list;
  }

  /** A route or middleware added after requests came in changes every list. */
  #forget(): void {
    for (const node of this.#nodes) node.lists.clear();
  }
}
