/**
 * The body of the answers this package writes itself: a problem document.
 */

import {
  ERROR_TYPE_BLANK,
  errorTypeUri,
  type ErrorTypeName,
} from "../error/error-type.js";

/**
 * A problem document, as JSON. With no type name, its type says nothing
 * beyond the status.
 */
export function problem(
  type: ErrorTypeName | undefined,
  title: string,
  status: number,
  detail: string,
  instance: string,
  errorCode: string,
  errors?: ReadonlyArray<unknown>,
): string {
  return JSON.stringify({
    type: type ? errorTypeUri(type) : ERROR_TYPE_BLANK,
    title,
    status,
    detail,
    instance,
    errorCode,
    errors,
  });
}
