/**
 * Checking a request's parts against a route's schemas, and the 400 a
 * failure answers: v4's validation problem document, each error saying
 * which part it is `in`. Values sent are never repeated back.
 */

import { PROBLEM_JSON } from "@expressots/micro";
import { problem } from "./problem.js";
import type {
  StandardIssue,
  StandardResult,
  StandardSchema,
} from "./records.js";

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
 * Check one part of a handler's input: put the schema's output in its place,
 * or add to the errors. At once when the schema is synchronous (zod is), so
 * the common case adds no promise to the request; `pending` gets the rest.
 */
export function check(
  schema: StandardSchema,
  input: Record<Part, unknown>,
  part: Part,
  errors: Array<FieldError>,
  pending: Array<Promise<void>>,
): void {
  const take = (result: StandardResult<unknown>): void => {
    if (!result.issues) input[part] = result.value;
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
            ...(typeof code === "string" && code && { code }),
          });
      }
  };
  const result = schema["~standard"].validate(input[part]);
  if (result instanceof Promise) pending.push(result.then(take));
  else take(result);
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
  return new Response(
    problem(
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
    ),
    { status: 400, headers: { "content-type": PROBLEM_JSON } },
  );
}
