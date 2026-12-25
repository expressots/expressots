/**
 * How often sign-ins at the same time ask the provider for its discovery
 * document and its keys, over real HTTP: the provider is a server that counts.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createAuth, oidc } from "@expressots/auth";
import { createApp, createModule, type App } from "@expressots/core/next";
import {
  Browser,
  CLIENT_ID,
  CLIENT_SECRET,
  FakeProvider,
  makeKey,
  signJwt,
  type SigningKey,
} from "./fake-provider";

const ORIGIN = "https://app.test";
const DISCOVERY = "/.well-known/openid-configuration";
const PATH = "/auth/corp";
const AT_ONCE = 50;
/** For each test, in ms: 100 sign-ins take about a second, and more than five on a busy Windows machine. */
const TIME_LIMIT = 60_000;

let server: Server;
let provider: FakeProvider;
let app: App;
/** One path whose answers, once made, wait for `until` before they are sent. */
let held: { path: string; until: () => Promise<unknown> } | undefined;
/** The answers from the token endpoint that were sent. */
let tokensSent: number;
let unhandled: Array<unknown>;

const realNow = Date.now;
const realError = console.error;
const note = (error: unknown): void => void unhandled.push(error);
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function newApp(): App {
  const auth = createAuth({
    origin: ORIGIN,
    secret: "0123456789abcdef0123456789abcdef",
    providers: [
      oidc({
        id: "corp",
        issuer: provider.issuer,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
      }),
    ],
  });
  return createApp([createModule([], { name: "App" }), auth.module], {
    authenticate: auth.authenticator,
  });
}

beforeEach(async () => {
  held = undefined;
  tokensSent = 0;
  unhandled = [];
  server = createServer(async (req, res) => {
    const chunks: Array<Buffer> = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const answer = await provider.handler(
      new Request(`${provider.issuer}${req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === "POST" ? Buffer.concat(chunks).toString() : undefined,
      }),
    );
    const body = await answer.text();
    if (held && held.path === req.url) await held.until();
    else await pause(20);
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(body);
    if (req.url === "/token") tokensSent++;
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  provider = await new FakeProvider(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, [
    `${ORIGIN}${PATH}/callback`,
  ]).start();
  app = newApp();
  console.error = (): void => undefined;
  process.on("unhandledRejection", note);
});

afterEach(async () => {
  Date.now = realNow;
  console.error = realError;
  await pause(10);
  process.off("unhandledRejection", note);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  expect(unhandled).toEqual([]);
});

const newBrowser = (): Browser =>
  new Browser(ORIGIN, async (request) =>
    new URL(request.url).origin === ORIGIN ? app.handler(request) : provider.handler(request),
  );
const atOnce = <T>(run: () => Promise<T>, times = AT_ONCE): Promise<Array<T>> =>
  Promise.all(Array.from({ length: times }, run));
const signIn = async (): Promise<number> => (await newBrowser().signIn(PATH)).status;
const start = async (): Promise<number> => (await newBrowser().request(PATH)).status;
const all = (status: number, times = AT_ONCE): Array<number> => Array(times).fill(status);
/** A token signed by a key id that the provider never publishes. */
const invented = (key: SigningKey) => (claims: Record<string, unknown>) =>
  signJwt(claims, key, { kid: `invented-${Math.random()}` });
/** Wait until the provider has seen `times` requests for a path. */
async function seen(path: string, times: number): Promise<void> {
  while (provider.count(path) < times) await pause(2);
}

it(
  "50 sign-ins at once share one fetch of each document, cold and after ten minutes",
  async () => {
    expect(await atOnce(signIn)).toEqual(all(303));
    expect([provider.count(DISCOVERY), provider.count("/jwks")]).toEqual([1, 1]);

    Date.now = () => realNow() + 11 * 60_000;
    expect(await atOnce(signIn)).toEqual(all(303));
    expect([provider.count(DISCOVERY), provider.count("/jwks")]).toEqual([2, 2]);
  },
  TIME_LIMIT,
);

it(
  "a failed discovery fails for all who waited, is kept five seconds, and then forgotten",
  async () => {
    provider.answers[DISCOVERY] = () => new Response("", { status: 503 });
    expect(await atOnce(start)).toEqual(all(502));
    expect(await start()).toBe(502);
    expect(provider.count(DISCOVERY)).toBe(1);

    provider.answers = {};
    Date.now = () => realNow() + 6_000;
    expect(await atOnce(signIn)).toEqual(all(303));
    expect(provider.count(DISCOVERY)).toBe(2);
  },
  TIME_LIMIT,
);

it(
  "a failed key set fails for all who waited, and the next sign-in asks again",
  async () => {
    provider.answers["/jwks"] = () => new Response("", { status: 503 });
    // Held until every token was sent, and read, so all wait for the one fetch.
    const until = async (): Promise<void> => {
      while (tokensSent < AT_ONCE) await pause(2);
      await pause(500);
    };
    held = { path: "/jwks", until };
    expect(await atOnce(signIn)).toEqual(all(502));
    expect(provider.count("/jwks")).toBe(1);

    provider.answers = {};
    held = undefined;
    expect(await signIn()).toBe(303);
    expect(provider.count("/jwks")).toBe(2);
  },
  TIME_LIMIT,
);

it(
  "50 sign-ins after a key rotation share one fetch, and none is refused",
  async () => {
    await signIn();
    await provider.useKey(await makeKey("key-2"));
    Date.now = () => realNow() + 60_000;
    expect(await atOnce(signIn)).toEqual(all(303));
    expect(provider.count("/jwks")).toBe(2);
  },
  TIME_LIMIT,
);

it(
  "finds a key published while an older answer is on its way",
  async () => {
    await signIn();
    Date.now = () => realNow() + 60_000;
    provider.idToken = invented(provider.key);
    let release = (): void => undefined;
    const until = (): Promise<void> => new Promise((resolve) => (release = resolve));
    held = { path: "/jwks", until };
    // Its answer is made before the rotation, and arrives after it.
    const refused = signIn();
    await seen("/jwks", 2);
    held = undefined;
    await provider.useKey(await makeKey("key-2"));
    provider.idToken = undefined;
    const signedIn = signIn();
    await seen("/token", 3);
    await pause(50);
    release();
    expect(await Promise.all([refused, signedIn])).toEqual([502, 303]);
    expect(provider.count("/jwks")).toBe(3);
  },
  TIME_LIMIT,
);

it(
  "unknown key ids cause at most one fetch a second, and a key rotated in is still found",
  async () => {
    await signIn();
    Date.now = () => realNow() + 60_000;
    provider.idToken = invented(provider.key);
    const began = realNow();
    const refused: Array<number> = [];
    for (let round = 0; round < 3; round++) refused.push(...(await atOnce(signIn, 10)));
    expect(refused).toEqual(all(502, 30));
    const fetches = provider.count("/jwks") - 1;
    expect(fetches).toBeLessThanOrEqual(1 + Math.ceil((realNow() - began) / 1_000));

    // A second has not passed: this one waits, and is not refused.
    await provider.useKey(await makeKey("key-2"));
    provider.idToken = undefined;
    expect(await signIn()).toBe(303);
    expect(provider.count("/jwks")).toBe(fetches + 2);
    // A known key causes none.
    expect(await signIn()).toBe(303);
    expect(provider.count("/jwks")).toBe(fetches + 2);
  },
  TIME_LIMIT,
);

it(
  "a cold key set is not fetched twice for an unknown key",
  async () => {
    provider.idToken = invented(provider.key);
    expect(await signIn()).toBe(502);
    expect(provider.count("/jwks")).toBe(1);
  },
  TIME_LIMIT,
);

it.each(["WebSocketPair", "EdgeRuntime"])(
  "with %s, as on Workers, a sign-in does not wait for another request's fetch",
  async (name) => {
    Object.defineProperty(globalThis, name, { value: "edge", configurable: true });
    try {
      app = newApp();
    } finally {
      delete (globalThis as Record<string, unknown>)[name];
    }
    let hang = true;
    let release = (): void => undefined;
    const until = async (): Promise<void> => {
      if (!hang) return;
      hang = false;
      await new Promise<void>((resolve) => (release = resolve));
    };
    held = { path: DISCOVERY, until };
    const first = signIn();
    await seen(DISCOVERY, 1);
    expect(await signIn()).toBe(303);
    release();
    expect(await first).toBe(303);
  },
  TIME_LIMIT,
);
