/**
 * Checking a request's parts against a route's schemas, and the 400 a
 * failure answers: v4's validation problem document, each error saying
 * which part it is `in`. Values sent are never repeated back.
 */

import { heldPromise, isPending } from "@expressots/micro";
import { problem } from "./problem.js";
import type { StandardIssue, StandardResult } from "./records.js";

/** The parts of a request a route can check. */
export type Part = "body" | "params" | "query" | "headers";

/** One error of a failed check, as the problem document lists it. */
export interface FieldError {
  in: Part;
  field: string;
  message: string;
  code?: string;
}

/**
 * Use what a promise of the application gives, once it is there. `await`, and
 * not `Promise.resolve(value).then()`: a native promise can have a `then` of
 * its own, which may return nothing, and `await` does not call it.
 */
export const afterAwait = async <T>(
  value: T,
  use: (found: Awaited<T>) => unknown,
): Promise<unknown> => use(await value);

/**
 * Take what a schema gave for one part of a handler's input: put its output
 * in the part's place, or add to the errors. At once when the schema is synchronous (zod is), so
 * the common case adds no promise to the request; `pending` gets the rest.
 */
export function take(
  result: StandardResult<unknown> | Promise<StandardResult<unknown>>,
  input: Record<Part, unknown>,
  part: Part,
  errors: Array<FieldError>,
  pending: Array<Promise<unknown>>,
): void {
  if (isPending(result))
    // Held: the body is read before anybody awaits it.
    pending.push(
      heldPromise(
        afterAwait(result, (found) =>
          take(found, input, part, errors, pending),
        ),
      ),
    );
  else if (!result.issues) input[part] = result.value;
  else
    for (const issue of result.issues) {
      const { code, keys } = issue as StandardIssue & {
        code?: unknown;
        keys?: unknown;
      };
      const path = (issue.path ?? []).map((key) =>
        String(typeof key === "object" && key !== null ? key.key : key),
      );
      // zod names unknown keys in one issue at the object's own path: give
      // each key its own error, as v4's adapter does since #1046.
      const found =
        code === "unrecognized_keys" && Array.isArray(keys)
          ? keys.map((key) => [
              [...path, String(key)].join("."),
              `Unrecognized key: "${String(key)}"`,
            ])
          : [[path.join("."), issue.message]];
      for (const [field, message] of found)
        errors.push({
          in: part,
          field,
          message,
          code: (typeof code === "string" && code) || undefined,
        });
    }
}

/**
 * The 400 a failed check answers. Its summary line is worded as v4's
 * validation errors word it.
 */
export function validationResponse(
  errors: ReadonlyArray<FieldError>,
  instance: string,
): Response {
  const fields = [...new Set(errors.map((error) => error.field))];
  const count = fields.length;
  return problem(
    "validation-failed",
    "Validation Failed",
    400,
    `${errors.length} validation error${errors.length === 1 ? "" : "s"} in ${
      count === 1
        ? `field "${fields[0]}"`
        : count <= 3
          ? `fields: ${fields.join(", ")}`
          : `${count} fields`
    }`,
    instance,
    "EXP3003",
    errors,
  );
}
