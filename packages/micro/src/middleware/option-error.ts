/**
 * The error a middleware's option is refused with. It is thrown while the
 * application is being built, by the call that has the mistake.
 *
 * It reads as core's `FrameworkError` (name, message, `code`, `details`),
 * which is how `expressots check` recognises one. Core cannot be imported
 * here, since core depends on this package; a test in core
 * (`src/diagnostics/micro-option-error.spec.ts`) compares the two.
 */
export function optionError(
  middleware: string,
  option: string,
  value: unknown,
  fix: string,
  why?: string,
): Error {
  const code = "EXP4006";
  const requestedBy = `${middleware}({ ${option} })`;
  return Object.assign(
    new Error(
      // JSON has no NaN, which a missing environment variable gives.
      `${middleware}() cannot use ${typeof value === "number" ? value : JSON.stringify(value)} as ${option}.\n  Requested by: ${requestedBy}${
        why ? `\n  Why: ${why}` : ""
      }\n  Fix: ${fix}\n  Code: ${code}`,
    ),
    { name: "FrameworkError", code, details: { requestedBy, ...(why && { why }), fix } },
  );
}

/** Refuse an option `middleware` does not have, and what is not an options object. */
export function checkOptions(
  middleware: string,
  options: object,
  names: ReadonlyArray<string>,
): void {
  // `middleware: [cors]`, with no call, gives cors the request.
  if (typeof options !== "object" || options instanceof Request) {
    throw optionError(middleware, "options", typeof options, `Write ${middleware}({ ... }).`);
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
