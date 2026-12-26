/**
 * Sign-ins at the same time on workerd, where a fetch ends with the request
 * that began it: whoever else waits for that fetch gets no answer. So
 * @expressots/auth lets each request fetch the provider's documents itself.
 */

import { exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createAuth, oidc } from "@expressots/auth";
import { createApp } from "@expressots/core/next";
import {
  Browser,
  CLIENT_ID,
  CLIENT_SECRET,
  FakeProvider,
} from "../../../../auth/test/fake-provider";
import { served } from "../src/sign-in";

const ORIGIN = "https://app.test";
const ISSUER = "https://id.test";
const PATH = "/auth/corp";
const DISCOVERY = "/.well-known/openid-configuration";

const { SignInApp, SignInProvider } = exports as unknown as Record<string, Fetcher>;

let provider: FakeProvider;
/** The path whose answers wait. */
let held: string | undefined;
/** The requests the application got, and those it answered. */
let asked: number;
let answered: number;

beforeEach(async () => {
  held = undefined;
  asked = answered = 0;
  provider = await new FakeProvider(ISSUER, [`${ORIGIN}${PATH}/callback`]).start();
  served.provider = async (request) => {
    const answer = await provider.handler(request);
    // Polled: a promise the test resolves would belong to another request.
    while (new URL(request.url).pathname === held) await scheduler.wait(5);
    return answer;
  };
  const auth = createAuth({
    origin: ORIGIN,
    secret: "0123456789abcdef0123456789abcdef",
    providers: [
      oidc({
        id: "corp",
        issuer: ISSUER,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
      }),
    ],
  });
  const app = createApp([auth.module]);
  served.app = async (request) => {
    asked++;
    const answer = await app.handler(request);
    answered++;
    return answer;
  };
  // What the application fetches is I/O of the request that asks.
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => SignInProvider.fetch(url, init));
});

afterEach(() => {
  held = undefined;
  vi.unstubAllGlobals();
});

const newBrowser = (): Browser =>
  new Browser(ORIGIN, async (request) =>
    new URL(request.url).origin === ORIGIN ? SignInApp.fetch(request) : provider.handler(request),
  );

it.each([
  ["discovery document", DISCOVERY, async () => PATH],
  ["key set", "/jwks", (browser: Browser) => browser.toCallback(PATH)],
])(
  "a sign-in ends well when another one leaves while both need the %s",
  async (_, path, urlFor) => {
    const [first, second] = [newBrowser(), newBrowser()];
    const urls = [await urlFor(first), await urlFor(second)];
    const before = answered;
    held = path;

    const leaving = new AbortController();
    const left = first.request(urls[0], { signal: leaving.signal }).catch(() => "left");
    await vi.waitUntil(() => provider.count(path) === 1);
    const staying = second.request(urls[1]);
    await vi.waitUntil(() => asked === before + 2);
    // Time to reach the provider, or to join the first one's fetch.
    await scheduler.wait(100);
    leaving.abort();
    expect(await left).toBe("left");
    held = undefined;

    const response = await staying;
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toMatch(
      path === DISCOVERY ? `${ISSUER}/authorize?` : `${ORIGIN}/`,
    );
    // The first one's request ended with its caller, and each asked for itself.
    expect(answered).toBe(before + 1);
    expect(provider.count(path)).toBe(2);
  },
);
