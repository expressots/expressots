import { RedirectError } from "../follow-redirects.js";

/** What Node's `fetch` says of a request that it did not send. */
const NOT_SENT: ReadonlySet<unknown> = new Set([
  "UND_ERR_INVALID_ARG",
  "UND_ERR_NOT_SUPPORTED",
  "UND_ERR_REQ_CONTENT_LENGTH_MISMATCH",
]);

/**
 * Whether an error of `fetch(url, init)` says something about the service: no
 * connection, or no answer in time. It says nothing about it when the request
 * itself cannot be sent, for its method, a header or its body, or when the
 * service answered with a redirect that cannot be followed.
 */
export function isServiceFailure(error: unknown, url: string, init: RequestInit): boolean {
  if (error instanceof RedirectError) return false;
  const { cause } = Object(error) as { cause?: { code?: unknown } };
  if (NOT_SENT.has(cause?.code)) return false;
  try {
    // Refuses what `fetch` refuses before it sends anything.
    new Request(url, init);
    return true;
  } catch {
    return false;
  }
}
