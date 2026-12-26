/**
 * How this package stops a start: with the shape of a `FrameworkError`, whose
 * class is `@expressots/core`'s, so that every tool reads it the same way.
 */
export function failure(
  who: string,
  what: string,
  why: string,
  fix: string,
  code = "EXP4006",
): Error {
  return Object.assign(
    new Error(
      `${who} ${what}.\n  Requested by: ${who}\n  Why: ${why}\n  Fix: ${fix}\n  Code: ${code}`,
    ),
    { name: "FrameworkError", code, details: { requestedBy: who, why, fix } },
  );
}
