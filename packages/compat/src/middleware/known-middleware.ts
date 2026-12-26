/**
 * Which package a middleware comes from.
 *
 * Its name does not tell: helmet 9 returns a function without one, and a
 * middleware of the application may have any name. What the framework loads
 * itself carries a mark. One that the application made has the source text of
 * what the installed package makes. The middleware in question is never called.
 */
import { createRequire } from "node:module";
import { appRequire, nodeRequire } from "../utils/node-require.js";

/** A package whose middleware sets headers that any answer may need. */
export type HeaderPackage = "helmet" | "cors";

/** Global, for the CJS and the ESM build may both be loaded. */
const PACKAGE = Symbol.for("expressots.middleware-package");

/** Text shorter than this could be anybody's: `(req, res, next) => next()`. */
const TELLING_LENGTH = 200;

/** Remembers the package on a middleware that the framework loaded. */
export function markMiddleware<T>(middleware: T, packageName: string): T {
  if (typeof middleware === "function") {
    Reflect.defineProperty(middleware, PACKAGE, { value: packageName });
  }
  return middleware;
}

const textOf = (fn: unknown): string =>
  typeof fn === "function" ? Function.prototype.toString.call(fn) : "";

/** From the working directory, from the script that was started, from here. */
const LOADERS: ReadonlyArray<(name: string) => unknown> = [
  (name): unknown => appRequire()(name),
  (name): unknown => createRequire(process.argv[1])(name),
  (name): unknown => nodeRequire(name),
];

/** Whether an installed copy of the package makes a middleware of this text. */
function isMadeBy(packageName: HeaderPackage, text: string): boolean {
  return LOADERS.some((load) => {
    try {
      const loaded = load(packageName) as { default?: unknown };
      const factory = loaded.default ?? loaded;
      return textOf((factory as () => unknown)()) === text;
    } catch {
      // Not installed there: the application's is not this one.
      return false;
    }
  });
}

/**
 * The package of a middleware that `helmet()` or `cors()` made, whoever
 * called it. `undefined` for any other, and for one that a bundler rewrote.
 * For the start of the application, not for a request.
 *
 * @internal
 */
export function headerPackageOf(
  middleware: unknown,
): HeaderPackage | undefined {
  if (typeof middleware !== "function") return undefined;
  const isKnown = (name: unknown): name is HeaderPackage =>
    name === "helmet" || name === "cors";

  const mark = (middleware as unknown as Record<symbol, unknown>)[PACKAGE];
  if (mark !== undefined) return isKnown(mark) ? mark : undefined;

  const text = textOf(middleware);
  if (text.length < TELLING_LENGTH) return undefined;
  return (["helmet", "cors"] as const).find((name) => isMadeBy(name, text));
}

/**
 * The name to show for a middleware: its own, or for one without a name the
 * one that its package used to give it. Empty when there is neither.
 *
 * @internal
 */
export function middlewareNameOf(middleware: unknown): string {
  const own = (middleware as { name?: unknown } | null | undefined)?.name;
  if (typeof own === "string" && own !== "") return own;
  const packageName = headerPackageOf(middleware);
  return packageName ? `${packageName}Middleware` : "";
}
