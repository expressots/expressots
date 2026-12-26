/**
 * Requests to a test application that has no port. Each one is known by a
 * base URL of its own, so everything here that takes a base URL (the fluent
 * request, snapshots, load tests) reaches it as it reaches a server.
 */

import { FrameworkError } from "../diagnostics/framework-error.js";

/** Answers a request in process. */
type Handler = (request: Request) => Response | Promise<Response>;

const PREFIX = "http://expressots-test-";
const handlers = new Map<string, Handler>();
let made = 0;

/** Give a handler a base URL. `.test` is reserved, so it is never a real host. */
export function openInProcess(handler: Handler): string {
  const baseUrl = `${PREFIX}${++made}.test`;
  handlers.set(baseUrl, handler);
  return baseUrl;
}

/** Forget a handler: a request to it fails from now on. */
export function closeInProcess(baseUrl: string): void {
  handlers.delete(baseUrl);
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** What `fetch()` allows. */
const MAX_REDIRECTS = 20;
const OF_THE_BODY = [
  "content-encoding",
  "content-language",
  "content-length",
  "content-location",
  "content-type",
];
const OF_THE_ORIGIN = ["authorization", "cookie", "host"];

/** The answer, or a rejection when the signal aborts first: a handler need not listen to it. */
function untilAborted(
  answer: Response | Promise<Response>,
  signal: AbortSignal | null | undefined,
): Response | Promise<Response> {
  if (!signal) return answer;
  return new Promise((resolve, reject) => {
    const abort = (): void => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(answer)
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

/**
 * `fetch()`, answered in process when the URL is one from
 * {@link openInProcess}. Follows redirects as `fetch()` does, so a test sees
 * the same response either way.
 */
export async function send(url: string, init: RequestInit): Promise<Response> {
  if (!url.startsWith(PREFIX)) return fetch(url, init);
  let target = new URL(url);
  let sent = init;
  for (let followed = 0; ; followed++) {
    const { origin } = target;
    const handler = handlers.get(origin);
    if (!handler) {
      if (!origin.startsWith(PREFIX)) return fetch(target, sent);
      throw new FrameworkError(
        `${sent.method ?? "GET"} ${target.pathname} was sent to a test application that is closed.`,
        "EXP4007",
        { fix: "Send it before cleanup(), or call createTestApp() again." },
      );
    }
    const response = await untilAborted(
      handler(new Request(target, sent)),
      sent.signal,
    );
    const location = response.headers.get("location");
    if (!location || !REDIRECTS.has(response.status)) return response;
    if (followed === MAX_REDIRECTS)
      throw new TypeError(`${url} redirects more than ${MAX_REDIRECTS} times.`);

    target = new URL(location, target);
    const headers = new Headers(sent.headers);
    const { method = "GET" } = sent;
    const becomesGet =
      response.status === 303
        ? method !== "GET" && method !== "HEAD"
        : response.status < 303 && method === "POST";
    if (becomesGet) for (const name of OF_THE_BODY) headers.delete(name);
    if (target.origin !== origin)
      for (const name of OF_THE_ORIGIN) headers.delete(name);
    sent = {
      ...sent,
      headers,
      ...(becomesGet ? { method: "GET", body: undefined } : {}),
    };
  }
}
