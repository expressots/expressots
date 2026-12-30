import { validateHeaderName, validateHeaderValue } from "node:http";
import { startupWarning } from "../diagnostics/dev-warning.js";
import type { StaticConfig } from "./middleware-config.js";

/** Why a header cannot be sent with a file, or undefined when it can. */
function problemOf(name: string, value: unknown): string | undefined {
  if (value === undefined || value === null) return "has no value";
  try {
    validateHeaderName(name);
  } catch {
    return "has a name that HTTP does not allow";
  }
  // Node.js sends it only with an answer in chunks, and a file has a length.
  if (name.toLowerCase() === "trailer") return "cannot be sent with a file";
  try {
    validateHeaderValue(name, value as string);
  } catch {
    return "has a value with a character that HTTP does not allow";
  }
  return undefined;
}

/**
 * The headers `static()` sends with every file, and with the page of SPA mode.
 * Each is checked here, at the start, so that sending it cannot fail. One that
 * cannot be sent is left out, and a warning at every start names it (EXP4006).
 *
 * @param config - What `static()` was given.
 * @internal
 */
export function staticHeaders(config: StaticConfig): {
  forFiles: Array<[string, string]>;
  forPage: Record<string, string>;
} {
  const sendable = (
    option: "cacheControl" | "headers",
    headers: Array<[string, string]>,
  ): Array<[string, string]> =>
    headers.filter(([name, value]) => {
      const problem = problemOf(name, value);
      if (!problem) return true;
      startupWarning(
        "EXP4006",
        () => ({
          summary: `The header "${name}" in \`${option}\` of static() ${problem}, so it is not sent.`,
          details: {
            requestedBy: `this.Middleware.static() for "${config.path}", or a preset with static`,
            why: "it would be sent with every file, so no file could be answered. An environment variable that is not set gives undefined.",
            fix: `leave "${name}" out of \`${option}\`, or give it a text on one line. If it reads an environment variable, set that.`,
          },
        }),
        `static:${config.path}:${name}`,
      );
      return false;
    });

  const own = sendable("headers", Object.entries(config.headers ?? {}));
  const cacheControl =
    config.cacheControl === undefined
      ? []
      : sendable("cacheControl", [["Cache-Control", config.cacheControl]]);
  return {
    forFiles: [...cacheControl, ...own],
    forPage: Object.fromEntries(own),
  };
}
