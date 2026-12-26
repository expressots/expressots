import { failure } from "../failure.js";

/**
 * What an error says of a value it refuses. A text, or what an object holds,
 * may be a secret read from the wrong variable: only its kind is told.
 */
export function kindOf(value: unknown): string {
  if (value === "") return "an empty string";
  if (Array.isArray(value)) return "a list";
  const kind = typeof value;
  if (kind === "object" && value) return "an object";
  return /^(string|function|symbol)$/.test(kind) ? `a ${kind}` : String(value);
}

/**
 * The error a middleware's option is refused with. It is thrown while the
 * application is being built, by the call that has the mistake.
 *
 * It reads as core's `FrameworkError` (name, message, `code`, `details`),
 * which is how `expressots check` recognises one. Core cannot be imported
 * here, since core depends on this package; a test in compat
 * (`src/diagnostics/micro-option-error.spec.ts`) compares the two.
 *
 * `index` is the place of `value` in the list the option holds.
 */
export function optionError(
  middleware: string,
  option: string,
  value: unknown,
  fix: string,
  why = "used as it is, it would not do what it says.",
  index = -1,
): Error {
  const entry = index < 0 ? "" : `entry ${index + 1}, `;
  return failure(`${middleware}({ ${option} })`, `cannot use ${entry}${kindOf(value)}`, why, fix);
}

/** Refuse an option `middleware` does not have, and what is not an options object. */
export function checkOptions(
  middleware: string,
  options: object,
  names: ReadonlyArray<string>,
): void {
  // `middleware: [cors]`, with no call, gives cors the request.
  if (typeof options !== "object" || !options || options instanceof Request) {
    throw optionError(middleware, "options", options, `Write ${middleware}({ ... }).`);
  }
  for (const name of Object.keys(options)) {
    if (!names.includes(name)) {
      throw optionError(
        middleware,
        name,
        (options as Record<string, unknown>)[name],
        `There is no such option. Use ${names.join(", ")}.`,
      );
    }
  }
}
