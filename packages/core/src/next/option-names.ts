/**
 * The check `createApp()` makes of every options object it is given: a name
 * nobody knows stops the start. Ignored, a misspelled `guards` would open
 * the route it was meant to close.
 */

import { FrameworkError } from "../diagnostics/framework-error.js";

/**
 * Refuse an option that is not in `known`. `known` has to hold every name of
 * the options' type and no other, or the call does not compile: a new option
 * cannot be left out of its list.
 *
 * @param owner - The route or class the options belong to, as the error names it.
 * @throws FrameworkError EXP4006, with the nearest name and all of them.
 */
export function checkNames<O extends object, K extends keyof O & string>(
  options: O,
  known: ReadonlyArray<K> &
    ([Exclude<keyof O, K>] extends [never]
      ? unknown
      : { readonly missing: Exclude<keyof O, K> }),
  owner: string,
): void {
  for (const name of Object.keys(options)) {
    if (known.includes(name as K)) continue;
    // The nearest: the same first letter, and more than half of the letters.
    const near = known.find(
      (other) =>
        other[0] === name[0] &&
        [...name].filter((letter) => other.includes(letter)).length >
          name.length / 2,
    );
    throw new FrameworkError(`${owner} has no option "${name}".`, "EXP4006", {
      requestedBy: owner,
      fix: `${near ? `Did you mean ${near}? ` : ""}The options are ${known.join(", ")}.`,
    });
  }
}
