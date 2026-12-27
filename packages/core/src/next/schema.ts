/**
 * Checking a request's parts against a route's schemas, and the 400 a
 * failure answers: v4's validation problem document, each error saying
 * which part it is `in`. Values sent are never repeated back.
 */

import { adopt, heldPromise, isPending } from "@expressots/micro";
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
 * Take what a schema gave for one part of a handler's input: put its output
 * in the part's place, or add to the errors. At once when the schema is synchronous (zod is), so
 * the common case adds no promise to the request; `pending` gets the rest.
 * An answer lists 100 errors: one more is collected, to know there are more.
 * A field is cut to 200 characters and a message to 500, as both can repeat a
 * key that was sent.
 */
export function take(
  result: StandardResult<unknown> | Promise<StandardResult<unknown>>,
  input: Record<Part, unknown>,
  part: Part,
  errors: Array<FieldError>,
  pending: Array<Promise<void>>,
): void {
  if (isPending(result))
    // Held: the body is read before anybody awaits it.
    pending.push(
      heldPromise(
        adopt(result).then((found) =>
          take(found, input, part, errors, pending),
        ),
      ),
    );
  else if (!result.issues) input[part] = result.value;
  else
    for (const issue of result.issues) {
      if (errors[100]) return;
      const { code, keys } = issue as StandardIssue & {
        code?: unknown;
        keys?: unknown;
      };
      const path = (issue.path ?? []).map((key) =>
        String(typeof key === "object" && key !== null ? key.key : key).slice(
          0,
          200,
        ),
      );
      // zod names unknown keys in one issue at the object's own path: give
      // each key its own error, as v4's adapter does since #1046.
      const found =
        code === "unrecognized_keys" && Array.isArray(keys)
          ? keys.slice(0, 101).map((key) => {
              const name = String(key).slice(0, 200);
              return [[...path, name].join("."), `Unrecognized key: "${name}"`];
            })
          : [[path.join("."), issue.message?.slice(0, 500)]];
      for (const [field, message] of found)
        errors.push({
          in: part,
          field: field.slice(0, 200),
          message,
          code: (typeof code === "string" && code) || undefined,
        });
    }
}

/**
 * The 400 a failed check answers. Its summary line is worded as v4's
 * validation errors word it, up to the errors it lists.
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
    errors[100]
      ? "More than 100 validation errors"
      : `${errors.length} validation error${errors.length === 1 ? "" : "s"} in ${
          count === 1
            ? `field "${fields[0]}"`
            : count <= 3
              ? `fields: ${fields.join(", ")}`
              : `${count} fields`
        }`,
    instance,
    "EXP3003",
    errors.slice(0, 100),
  );
}
