/**
 * What the framework logs for operators. In production each entry is one
 * line of JSON, so a log collector keeps a stack together; elsewhere it is
 * text for people. Not a logger for applications: there are no levels to
 * set and nowhere to send it but the console.
 */

/**
 * The environment an application runs in: the one it names, else `NODE_ENV`,
 * else what the runtime means. `createApp()` in `@expressots/core/next` asks
 * it too, so the two cannot differ.
 * @internal
 */
export function environmentOf(named?: string): string {
  if (named) return named;
  const runtime = globalThis as {
    process?: { env?: Record<string, string | undefined> };
    navigator?: { userAgent?: string };
  };
  const env = runtime.process?.env;
  if (env?.NODE_ENV) return env.NODE_ENV;
  // Neither a Worker nor a Lambda function has NODE_ENV unless one is
  // configured, and a deployed one is production. Elsewhere an unset
  // NODE_ENV means development. The same rule as isProductionEnvironment()
  // in core.
  if (env?.AWS_LAMBDA_FUNCTION_NAME) return "production";
  if (runtime.navigator?.userAgent === "Cloudflare-Workers") return "production";
  return runtime.process ? "development" : "production";
}

/**
 * Characters that end a line, drive a terminal or reorder what it shows:
 * control characters, Unicode's line separators and direction overrides.
 */
// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const UNSAFE = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g;

/** On one line, and harmless to a terminal. JSON stays JSON: it escapes its own control characters. */
const escaped = (text: string): string => text.replace(UNSAFE, (char) => encodeURIComponent(char));

/** `text`, cut where it is longer than any honest one. */
const cut = (text: string, length: number): string =>
  text.length > length ? `${text.slice(0, length)}…` : text;

/**
 * A request's method and path as every log prints them: the path on one
 * line, and of bounded length, whatever the caller sent. Give it without its
 * query, where tokens travel. A method needs no such care: HTTP has only
 * letters and a few signs for it, and runtimes refuse anything else.
 */
export function requestFields(method: string, path: string): { method: string; path: string } {
  return { method, path: escaped(cut(path, 1024)) };
}

/**
 * What a line of JSON tells of an error. Anything can be thrown, so each part
 * is read on its own and one that throws costs only itself; a chain of
 * causes ends, also one that is a circle.
 */
function errorFields(error: unknown, depth = 0): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    message: Object(error) === error ? `Thrown ${typeof error}` : cut(String(error), 4096),
  };
  for (const key of ["name", "message", "stack", "cause"]) {
    try {
      const value = (error as Record<string, unknown> | null)?.[key];
      if (value === undefined || (key === "cause" && depth > 2)) continue;
      fields[key] = key === "cause" ? errorFields(value, depth + 1) : cut(String(value), 4096);
    } catch {
      fields[key] = "(unreadable)";
    }
  }
  return fields;
}

/**
 * Log one entry. It never throws.
 *
 * `severity` repeats `level` in Google Cloud's words, which reads no other
 * name. An HTTP status is never named `status`: Datadog takes that for the
 * level.
 *
 * @param environment - The application's, as {@link environmentOf} takes it.
 * @param fields - More about it, for the line of JSON only, but for `error`,
 *   which is printed everywhere. A path comes from {@link requestFields}.
 * @internal
 */
export function log(
  environment: string | undefined,
  level: "info" | "warn" | "error",
  message: string,
  fields: { error?: unknown; [name: string]: unknown } = {},
): void {
  const { error } = fields;
  const failed = "error" in fields;
  if (environmentOf(environment) === "production") {
    const line = {
      time: new Date().toISOString(),
      level,
      severity: level === "warn" ? "WARNING" : level.toUpperCase(),
      message,
      ...fields,
      error: failed ? errorFields(error) : undefined,
    };
    return console[level](escaped(JSON.stringify(line)));
  }
  const text = `[expressots] ${message}`;
  try {
    // With a second argument the first is a format, and a path may hold "%s".
    if (failed) return console[level](text.replace(/%/g, "%%"), error);
  } catch {
    // An error the console cannot print: what happened is still told.
  }
  console[level](text);
}
