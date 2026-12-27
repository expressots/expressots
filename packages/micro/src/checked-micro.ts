/**
 * `micro()` as an application calls it: with a check of what `use()` is given.
 * The check is here and not in `./micro.ts` because `createApp()` gives
 * `use()` no path, so its Worker does not have to carry the text.
 */

import { failure } from "./failure.js";
import { micro as uncheckedMicro, type MicroApp, type MicroOptions } from "./micro.js";
import { joinPath } from "./router.js";

/**
 * Up to the segment with a wildcard, a parameter, or a character that no
 * request's path has. A ":" before anything but a name is text: `/at/10:30`.
 */
const PATTERN = /^(.*?)\/[^/]*(?:\*|:[A-Za-z_$]|[?#\\])/;

/** Refuse a path that is no plain prefix: its middleware would never run. */
function checkPrefix(path: string): void {
  const pattern = PATTERN.exec(joinPath("", path));
  if (!pattern) return;
  // Never narrower than what was meant: "/api/:id/admin" becomes "/api".
  const below = pattern[1] && `use("${pattern[1]}", ...) for ${pattern[1]} and all below it, or `;
  throw failure(
    `use("${path}")`,
    "has a path that matches no request",
    "the path is a prefix, which covers itself and all below it; it takes no pattern.",
    `Write ${below}use(...) without a path for every request.`,
  );
}

/**
 * Create a micro application.
 *
 * `use(path, ...)` takes a plain prefix: `"/admin"` covers `/admin` and all
 * below it. A pattern, such as `"/admin/*"`, throws (EXP4006).
 *
 * @example
 * ```typescript
 * import { micro } from "@expressots/micro";
 *
 * const app = micro({ globalPrefix: "/api" });
 * app.get("/users/:id", (request, ctx) => ({ id: ctx.params.id }));
 *
 * export default { fetch: app.handler };
 * ```
 * @public API
 */
export function micro<TEnv = unknown>(options?: MicroOptions): MicroApp<TEnv> {
  const app = uncheckedMicro<TEnv>(options);
  const add = app.use as (...args: Array<unknown>) => MicroApp<TEnv>;
  app.use = (...args: Array<unknown>): MicroApp<TEnv> => {
    if (typeof args[0] === "string") checkPrefix(args[0]);
    return add(...args);
  };
  return app;
}
