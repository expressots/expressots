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
    else for (const issue of result.issues) addErrors(errors, issue, part);
  };
  const result = schema["~standard"].validate(input[part]);
  if (result instanceof Promise) pending.push(result.then(take));
  else take(result);
}

function addErrors(
  errors: Array<FieldError>,
  issue: StandardIssue,
  part: Part,
): void {
  const { code, keys } = issue as StandardIssue & {
    code?: unknown;
    keys?: unknown;
  };
  const path = (issue.path ?? []).map((key) =>
    String(typeof key === "object" && key !== null ? key.key : key),
  );
  const add = (field: Array<string>, message: string): void => {
    errors.push({
      in: part,
      field: field.join("."),
      message,
      ...(code && typeof code === "string" ? { code } : {}),
    });
  };
  // zod names unknown keys in one issue at the object's own path: give
  // each key its own error, as v4's adapter does since #1046.
  if (code === "unrecognized_keys" && Array.isArray(keys))
    for (const key of keys)
      add([...path, String(key)], `Unrecognized key: "${String(key)}"`);
  else add(path, issue.message);
}

/** The summary line, worded as v4's validation errors word it. */
function summary(errors: ReadonlyArray<FieldError>): string {
  const fields = [...new Set(errors.map((error) => error.field))];
  const where =
    fields.length === 1
      ? `field "${fields[0]}"`
      : fields.length <= 3
        ? `fields: ${fields.join(", ")}`
        : `${fields.length} fields`;
  return `${errors.length} validation error${errors.length === 1 ? "" : "s"} in ${where}`;
}

/** The 400 a failed check answers. */
export function validationResponse(
  errors: ReadonlyArray<FieldError>,
  instance: string,
): Response {
  return new Response(
    problem(
      "validation-failed",
      "Validation Failed",
      400,
      summary(errors),
      instance,
      "EXP3003",
      errors,
    ),
    { status: 400, headers: { "content-type": PROBLEM_JSON } },
  );
}
