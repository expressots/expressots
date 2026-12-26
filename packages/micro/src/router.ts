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
  /** The path as the developer wrote it, with the global prefix. */
  path: string;
  regex: RegExp;
  /** Parameter names, in the order of the regular expression's groups. */
  keys: Array<string>;
}

const PARAM = /:([A-Za-z_$][\w$]*)/g;
const NAME = /^[A-Za-z_$][\w$]*$/;

/**
 * Join a prefix and a path into one path with a leading slash and no
 * trailing one (the root stays `/`).
 * @internal
 */
export function joinPath(prefix: string, path: string): string {
  return `/${prefix}/${path}`.replace(/\/+/g, "/").replace(/(?!^)\/$/, "");
}

/**
 * A path as a URL holds it: what the `URL` parser encodes on every runtime is
 * encoded. A `%` stays, so a path that is encoded already comes back the same.
 * Nothing is normalized: `é` as one character or as two are two addresses.
 *
 * Done when a path is registered, so a request is compared as it arrived.
 * @internal
 */
export function encodePath(path: string): string {
  return path.replace(/[^!-~]+|["<>`{}]/g, encodeURI);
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
      if (segments[index + 1]) {
        throw new Error(`Route "${path}": a wildcard can only be the last segment.`);
      }
      keys.push(name);
      source += "/(.+)";
      return;
    }

    // Text and parameter names by turns, from text to text.
    const parts = segment
      .split(PARAM)
      .map((part, at) =>
        at % 2 ? (keys.push(part), part) : encodePath(part).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      );
    if (parts.at(-1)!.includes(":")) {
      throw new Error(
        `Route "${path}": "${segment}" has a ":" that does not start a parameter name.`,
      );
    }
    // A parameter ends at the first text that stands before the next one, so
    // it must not hold that text after its first character. A segment then
    // has one way to be read, and the time to match grows with its length.
    // The last parameter has the rest of the segment.
    source +=
      "/" +
      parts
        .map((part, at) =>
          at % 2 ? (parts[at + 2] ? `([^/](?:(?!${parts[at + 1]})[^/])*)` : "([^/]+?)") : part,
        )
        .join("");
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
      // Decoding costs more than the match, and most values need none.
      params[key] = raw.includes("%") ? decodeURIComponent(raw) : raw;
    } catch {
      throw new HttpError(400, `The path parameter "${key}" is not valid percent-encoding.`);
    }
  });
  return params;
}

/** A route offered in a 404's `suggestions`. */
export interface RouteSuggestion {
  method: string;
  path: string;
  /** How close the route is to the request, from 0 to 100. */
  similarity: number;
  reason: string;
}

/** The edits between two texts, counted in one row that each letter of `a` rewrites. */
function distance(a: string, b: string): number {
  const row = [...Array(b.length + 1).keys()];
  for (const letter of a) {
    let diagonal = row[0]++;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = letter === b[j - 1] ? diagonal : 1 + Math.min(diagonal, above, row[j - 1]);
      diagonal = above;
    }
  }
  return row[b.length];
}

/** A path with its parameters and ids replaced, so `/users/7` and `/users/:id` compare equal. */
function normalize(path: string): string {
  return path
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
  const prefix = pathname.replace(/\/$/, "") || "/";
  const requested = normalize(prefix);
  const found: Array<RouteSuggestion> = [];
  // Too different to be close, but below the path that was asked for: these come last.
  const below: Array<RouteSuggestion> = [];
  for (const { method: own, path } of routes) {
    const encoded = encodePath(path);
    const candidate = normalize(encoded);
    // Never a division by 0: a normalized path has at least its "/".
    const similarity =
      1 - distance(requested, candidate) / Math.max(requested.length, candidate.length);
    const close = similarity >= 0.3;
    if (close || encoded.startsWith(prefix)) {
      (close ? found : below).push({
        method: own,
        path,
        similarity: close ? Math.round(similarity * 100) : 50,
        reason:
          candidate === requested && own !== method
            ? `Route exists but method is ${own} (you used ${method})`
            : similarity >= 0.8
              ? "Very similar route"
              : similarity >= 0.6
                ? "Similar route"
                : !close || encoded.startsWith(pathname)
                  ? "Route starts with this path"
                  : "Possible match",
      });
    }
  }
  found.sort((a, b) => b.similarity - a.similarity);
  return [...found, ...below].slice(0, 3);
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
 *
 * (Its members are described here because an unminified bundle ships
 * comments inside a class.)
 *
 * - `addRoute()` puts a route under the literal segments its path starts
 *   with, lowercased: a request can match the path only when its own first
 *   segments are these. They stop at a parameter or a wildcard. Encoded, both
 *   are ASCII, where lowercase compares as the regular expression does.
 *   A route or middleware added after requests came in changes every list, so
 *   each addition clears them.
 * - `candidates()` gives the stack positions to try for a request, in stack
 *   order.
 * - Middleware is added as a route without a method at the root, so it is on
 *   every walk and in every list.
 */
export class RouteIndex {
  private readonly root = indexNode(undefined);
  private readonly methods = new Set<string>();
  private readonly nodes = new Set([this.root]);

  addRoute(at: number, method: string, path: string): void {
    let node = this.root;
    for (const segment of encodePath(path).toLowerCase().split("/").filter(Boolean)) {
      if (/^\*|:/.test(segment)) break;
      const child = node.children.get(segment) ?? indexNode(node);
      node.children.set(segment, child);
      this.nodes.add(child);
      node = child;
    }
    node.routes.push({ at, method });
    this.methods.add(method);
    for (const known of this.nodes) known.lists.clear();
  }

  candidates(method: string, pathname: string): Array<number> {
    let node = this.root;
    // Segment by segment, so that a long path ends at the first one no route has.
    // Below a node with no children nothing is looked up: a parameter's value.
    for (let start = 1; start && node.children.size;) {
      const next = pathname.indexOf("/", start) + 1;
      const segment = pathname.slice(start, next ? next - 1 : undefined).toLowerCase();
      const child = segment && node.children.get(segment);
      if (child) node = child;
      else if (segment) break;
      start = next;
    }
    // A method no route can have reaches only middleware, under one key.
    const key = method === "HEAD" ? "GET" : this.methods.has(method) ? method : "";
    let list = node.lists.get(key);
    if (!list) {
      list = [];
      for (let at: IndexNode | undefined = node; at; at = at.parent) {
        for (const route of at.routes)
          if (!route.method || route.method === key) list.push(route.at);
      }
      list.sort((a, b) => a - b);
      node.lists.set(key, list);
    }
    return list;
  }
}
