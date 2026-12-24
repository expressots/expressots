/**
 * The answers this package writes itself: problem documents.
 */

import { PROBLEM_JSON, respond } from "@expressots/micro";
import {
  ERROR_TYPE_BLANK,
  errorTypeUri,
  type ErrorTypeName,
} from "../error/error-type.js";

/**
 * A response with a problem document. With no type name, its type says
 * nothing beyond the status.
 *
 * @param errors - What a failed check found.
 * @param headers - All of them, where the media type is not the only one.
 * @param hooks - The request's adapter's, so a refusal costs no more than an answer.
 */
export function problem(
  type: ErrorTypeName | undefined,
  title: string,
  status: number,
  detail: string,
  instance: string,
  errorCode: string,
  errors?: ReadonlyArray<unknown>,
  headers: Record<string, string> = { "content-type": PROBLEM_JSON },
  hooks?: Parameters<typeof respond>[3],
): Response {
  return respond(
    JSON.stringify({
      type: type ? errorTypeUri(type) : ERROR_TYPE_BLANK,
      title,
      status,
      detail,
      instance,
      errorCode,
      errors,
    }),
    status,
    headers,
    hooks,
  );
}
