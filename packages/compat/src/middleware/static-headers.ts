import { validateHeaderName, validateHeaderValue } from "node:http";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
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
 * Each is checked here, at the start, so that sending it cannot fail (EXP4006).
 *
 * @param config - What `static()` was given.
 * @internal
 */
export function staticHeaders(config: StaticConfig): {
  forFiles: Array<[string, string]>;
  forPage: Record<string, string>;
} {
  const own = Object.entries(config.headers ?? {});
  const forFiles =
    config.cacheControl === undefined
      ? own
      : [["Cache-Control", config.cacheControl] as [string, string], ...own];

  forFiles.forEach(([name, value], index) => {
    const problem = problemOf(name, value);
    if (!problem) return;
    const option =
      index < forFiles.length - own.length ? "cacheControl" : "headers";
    throw new FrameworkError(
      `The header "${name}" in \`${option}\` of static() ${problem}.`,
      "EXP4006",
      {
        requestedBy: `this.Middleware.static() for "${config.path}", or a preset with static`,
        why: "it is sent with every file, so no file could be answered. An environment variable that is not set gives undefined.",
        fix: `leave "${name}" out of \`${option}\`, or give it a text on one line. If it reads an environment variable, set that.`,
      },
    );
  });
  return { forFiles, forPage: Object.fromEntries(own) };
}
