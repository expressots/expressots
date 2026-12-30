/**
 * How v5 stops a start: every mistake says who made it, why it cannot work
 * and what to write instead, under a code. One place, so that a check costs
 * little more than its words.
 */

import type { FrameworkErrorCode } from "../diagnostics/error-codes.js";
import { FrameworkError } from "../diagnostics/framework-error.js";
import type { StandardSchema } from "./records.js";

/** Why it cannot work, and what to write instead. */
export type Advice = readonly [why: string, fix: string];

/**
 * The error to throw: `who` did `what`. `code` is written out where it is
 * thrown, so a search finds it.
 */
export function fail(
  code: FrameworkErrorCode,
  who: string,
  what: string,
  [why, fix]: Advice,
  dependencyChain?: ReadonlyArray<string>,
): FrameworkError {
  return new FrameworkError(`${who} ${what}.`, code, {
    requestedBy: who,
    dependencyChain: dependencyChain as Array<string> | undefined,
    why,
    fix,
  });
}

/**
 * The advice about a value that is wrong. One that is `undefined` where a name
 * was written is nearly always an import cycle, which no other advice solves.
 */
export function adviceFor(value: unknown, why: string, fix: string): Advice {
  return value === undefined
    ? [
        "it is not loaded yet: two files import each other.",
        "Move what both need into a third.",
      ]
    : [why, fix];
}

/**
 * Says which entry of a list is wrong: its name, or its token's, or its place
 * where it has none.
 */
export function cannotTake(value: unknown, place = "an entry"): string {
  const entry = value as { name?: string; provide?: { name?: string } } | null;
  return `cannot take ${entry?.name || entry?.provide?.name || place}`;
}

/** The fix for what is made per request and is needed once: it works for a class and for a token. */
export const madeOnce = (name: string, more = ""): string =>
  `Mark ${name}'s class with @provideSingleton(), or list it with scope: "application"${more}.`;

/** Options that take a list. One that is written but `undefined` is no list either. */
const LISTS = ["guards", "interceptors", "middleware", "overrides"];

/** The parts of a request a route's options can hold a schema for. */
export const PART_NAMES = ["body", "params", "query", "headers"] as const;

/**
 * Refuse an option that is not in `known`. `known` has to hold every name of
 * the options' type and no other, or the call does not compile: a new option
 * cannot be left out of its list.
 *
 * @param owner - The route or class the options belong to, as the error names it.
 * @throws FrameworkError EXP4006, with all the names there are.
 */
export function checkNames<O extends object, K extends keyof O & string>(
  options: O,
  known: ReadonlyArray<K> &
    ([Exclude<keyof O, K>] extends [never]
      ? unknown
      : { readonly missing: Exclude<keyof O, K> }),
  owner: string,
): void {
  for (const [name, value] of Object.entries(options)) {
    if (!known.includes(name as K))
      throw fail("EXP4006", owner, `has no option "${name}"`, [
        "it would do nothing.",
        `The options are ${known.join(", ")}.`,
      ]);
    const list = LISTS.includes(name);
    if (
      list
        ? !Array.isArray(value)
        : PART_NAMES.includes(name as never) &&
          !(value as Partial<StandardSchema> | null)?.["~standard"]?.validate
    )
      throw fail(
        "EXP4006",
        owner,
        `has a "${name}" that is no ${list ? "list" : "schema"}`,
        adviceFor(
          value,
          "it would do nothing.",
          list
            ? `Write ${name}: [ ... ].`
            : "Pass a Standard Schema, such as z.object({ ... }).",
        ),
      );
  }
}
