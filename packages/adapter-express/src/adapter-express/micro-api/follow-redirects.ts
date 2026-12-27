/** As many redirects as `fetch` follows. */
const MAX_REDIRECTS = 20;

/** What `fetch` removes with the body when a redirect turns a request into a GET. */
const BODY_HEADERS = [
  "content-encoding",
  "content-language",
  "content-length",
  "content-location",
  "content-type",
];

/** A redirect that `fetch` refuses to follow. The service answered, so it is no failure of it. */
export class RedirectError extends Error {}

/**
 * The request to send when a redirect leads to another origin, or `undefined`
 * to return the redirect itself.
 */
export type LeaveOrigin = (init: RequestInit, from: URL, to: URL) => RequestInit | undefined;

/** Whether to follow a redirect to `to`, for which the service sent `location`. */
export type FollowsTo = (to: URL, location: string) => boolean;

/**
 * Send a request and follow redirects with the method, the body and the limit
 * of `fetch`. One that leads to another origin is up to `leaveOrigin`. A
 * redirect without an http address to go to is returned, and so is one that
 * `followsTo` declines.
 */
export async function fetchFollowing(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  leaveOrigin: LeaveOrigin,
  followsTo: FollowsTo = () => true,
): Promise<Response> {
  for (let redirects = 0; ; redirects++) {
    const response = await fetch(url, { ...init, redirect: "manual", signal });
    const to = redirectTarget(response, url);
    if (!to || !followsTo(to, response.headers.get("location")!)) return response;

    const from = new URL(url);
    const next = to.origin === from.origin ? init : leaveOrigin(init, from, to);
    if (!next) return response;

    await response.body?.cancel();
    if (redirects === MAX_REDIRECTS) {
      throw new RedirectError(`The service redirects more than ${MAX_REDIRECTS} times.`);
    }
    if (to.username || to.password) {
      throw new RedirectError("The service redirects to an address with a user name or password.");
    }
    init = redirectedInit(next, response.status);
    url = to.href;
  }
}

/** Where the answer sends the client, or `undefined` when it is no redirect to follow. */
function redirectTarget(response: Response, from: string): URL | undefined {
  if (![301, 302, 303, 307, 308].includes(response.status)) return undefined;
  const location = response.headers.get("location");
  if (location === null) return undefined;
  try {
    // A header is read as Latin-1; a URL in it is UTF-8.
    const to = new URL(Buffer.from(location, "latin1").toString("utf8"), from);
    return /^https?:$/.test(to.protocol) ? to : undefined;
  } catch {
    return undefined;
  }
}

/** The request that follows a redirect of this status, as `fetch` makes it. */
function redirectedInit(init: RequestInit, status: number): RequestInit {
  const toGet =
    status === 303
      ? init.method !== "GET" && init.method !== "HEAD"
      : status < 303 && init.method === "POST";
  if (!toGet) return init;
  const headers = new Headers(init.headers);
  for (const name of BODY_HEADERS) headers.delete(name);
  return { ...init, headers, method: "GET", body: undefined };
}
