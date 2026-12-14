/**
 * Checking a request's parts against a route's schemas, and the 400 a
 * failure answers: v4's validation problem document, each error saying
 * which part it is `in`. Values sent are never repeated back.
 */

import { errorTypeUri } from "../error/error-type.js";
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

/** What a check found: the schema's output, or the errors. */
export type Checked = { value: unknown } | { errors: Array<FieldError> };

/**
 * Check a value. Synchronous when the schema is (zod is), so the common
 * case adds no promise to the request.
 */
export function check(
  schema: StandardSchema,
  value: unknown,
  part: Part,
): Checked | Promise<Checked> {
  const result = schema["~standard"].validate(value);
  return result instanceof Promise
    ? result.then((done) => checked(done, part))
    : checked(result, part);
}

function checked(result: StandardResult<unknown>, part: Part): Checked {
  if (!result.issues) return { value: result.value };
  return { errors: result.issues.flatMap((issue) => fieldErrors(issue, part)) };
}

function fieldErrors(issue: StandardIssue, part: Part): Array<FieldError> {
  const extra = issue as StandardIssue & { code?: unknown; keys?: unknown };
  const code = typeof extra.code === "string" ? extra.code : undefined;
  const path = (issue.path ?? []).map((key) =>
    String(typeof key === "object" && key !== null ? key.key : key),
  );
  // zod names unknown keys in one issue at the object's own path: give
  // each key its own error, as v4's adapter does since #1046.
  if (code === "unrecognized_keys" && Array.isArray(extra.keys)) {
    return extra.keys.map((key) => ({
      in: part,
      field: [...path, String(key)].join("."),
      message: `Unrecognized key: "${String(key)}"`,
      code,
    }));
  }
  return [
    {
      in: part,
      field: path.join("."),
      message: issue.message,
      ...(code ? { code } : {}),
    },
  ];
}

/** The summary line, worded as v4's validation errors word it. */
function summary(errors: ReadonlyArray<FieldError>): string {
  if (errors.length === 1)
    return `1 validation error in field "${errors[0].field}"`;
  const fields = [...new Set(errors.map((error) => error.field))];
  if (fields.length === 1)
    return `${errors.length} validation errors in field "${fields[0]}"`;
  if (fields.length <= 3)
    return `${errors.length} validation errors in fields: ${fields.join(", ")}`;
  return `${errors.length} validation errors in ${fields.length} fields`;
}

/** The 400 a failed check answers. */
export function validationResponse(
  errors: ReadonlyArray<FieldError>,
  instance: string,
): Response {
  return new Response(
    JSON.stringify({
      type: errorTypeUri("validation-failed"),
      title: "Validation Failed",
      status: 400,
      detail: summary(errors),
      instance,
      errorCode: "EXP3003",
      errors,
    }),
    { status: 400, headers: { "content-type": "application/problem+json" } },
  );
}
