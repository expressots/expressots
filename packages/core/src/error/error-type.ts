/**
 * Problem type URIs.
 *
 * An error response says what kind of problem it reports in its `type`
 * member (RFC 9457): a URI that identifies the problem type and, when
 * followed, leads to a page that explains it. Every type the framework
 * sends is built here, so there is one place that knows where those
 * pages live.
 */

/**
 * Where the page for each problem type is published. A type URI is this
 * followed by the type's name, e.g. `…/errors/not-found`.
 *
 * @public API
 */
export const ERROR_TYPE_BASE_URI = "https://doc.expresso-ts.com/docs/errors/";

/**
 * The type of a problem that says nothing beyond its HTTP status code
 * (RFC 9457, section 4.2.1).
 *
 * @public API
 */
export const ERROR_TYPE_BLANK = "about:blank";

/**
 * The problem types the framework sends, by HTTP status code. Each has a
 * page under {@link ERROR_TYPE_BASE_URI}.
 */
const errorTypeNames = {
  400: "bad-request",
  401: "unauthorized",
  403: "forbidden",
  404: "not-found",
  409: "conflict",
  415: "unsupported-media-type",
  422: "validation-failed",
  500: "internal-server-error",
} as const;

/**
 * Name of a problem type the framework sends.
 * @public API
 */
export type ErrorTypeName =
  (typeof errorTypeNames)[keyof typeof errorTypeNames];

/**
 * The URI of a problem type.
 *
 * @example
 * ```typescript
 * errorTypeUri("not-found");
 * // "https://doc.expresso-ts.com/docs/errors/not-found"
 * ```
 *
 * @param name - Name of the problem type.
 * @returns The type URI.
 * @public API
 */
export function errorTypeUri(name: ErrorTypeName): string {
  return `${ERROR_TYPE_BASE_URI}${name}`;
}

/**
 * The type URI for an error known only by its HTTP status code: the
 * status's own problem type when it has one, and `about:blank` when it
 * does not. `about:blank` is what RFC 9457 prescribes for a problem with
 * no meaning beyond its status, and it is never a dead link.
 *
 * @param status - HTTP status code.
 * @returns The type URI.
 * @public API
 */
export function errorTypeUriForStatus(status: number): string {
  const name = (errorTypeNames as Record<number, ErrorTypeName | undefined>)[
    status
  ];
  return name ? errorTypeUri(name) : ERROR_TYPE_BLANK;
}
