/** The sign-in over real HTTP on Node: both servers, both `Set-Cookie`s, and no followed redirect. */

import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createAuth, oidc, type Profile } from "@expressots/auth";
import { createApp, createModule, defineController, requireAuth } from "@expressots/core/next";
import { serve } from "@expressots/micro/node";
import { Browser, CLIENT_ID, CLIENT_SECRET, FakeProvider, SETUP_TIME_LIMIT } from "./fake-provider";

const Me = defineController("/me", {
  name: "Me",
  routes: (route) => ({
    me: route.GET("/", { guards: [requireAuth<Profile>()] }, ({ principal }) => principal.details),
  }),
});

const servers: Array<Server> = [];
const listen = async (app: Parameters<typeof serve>[0]): Promise<string> => {
  const server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false });
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

let origin: string;
let provider: FakeProvider;

beforeAll(async () => {
  // Each needs the other's address, so the application is made on the first request.
  const redirectUris: Array<string> = [];
  let issuer = "";
  issuer = await listen({ handler: (request) => provider.handler(request) });
  provider = await new FakeProvider(issuer, redirectUris).start();

  let app: ReturnType<typeof createApp>;
  origin = await listen({ handler: (request, env, ctx) => app.handler(request, env, ctx) });
  redirectUris.push(`${origin}/auth/corp/callback`);
  const auth = createAuth({
    origin,
    secret: "0123456789abcdef0123456789abcdef",
    providers: [oidc({ id: "corp", issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET })],
  });
  app = createApp([createModule([Me], { name: "App" }), auth.module], {
    authenticate: auth.authenticator,
    guards: [requireAuth()],
  });
}, SETUP_TIME_LIMIT);

afterAll(() =>
  Promise.all(
    servers.map((server) => {
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      return closed;
    }),
  ),
);

it("signs in", async () => {
  const browser = new Browser(origin, (request) => fetch(request));
  expect((await browser.request("/me")).status).toBe(401);
  const done = await browser.signIn("/auth/corp?returnTo=/me");
  expect(done.headers.getSetCookie()).toHaveLength(2);
  expect(done.headers.get("location")).toBe(`${origin}/me`);
  expect(await (await browser.request("/me")).json()).toMatchObject({ id: "corp:user-1" });
});

it("does not follow a redirect with the client secret", async () => {
  const quiet = jest.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    provider.answers["/token"] = () =>
      new Response(null, { status: 307, headers: { location: `${provider.issuer}/elsewhere` } });
    const browser = new Browser(origin, (request) => fetch(request));
    expect((await browser.signIn("/auth/corp")).status).toBe(502);
    expect(provider.count("/elsewhere")).toBe(0);
  } finally {
    quiet.mockRestore();
  }
});

it("logs a failed sign-in as createApp()'s environment says, through serve()", async () => {
  const printed: Array<Array<unknown>> = [];
  const quiet = jest
    .spyOn(console, "error")
    .mockImplementation((...values) => void printed.push(values));
  const before = process.env.NODE_ENV;
  delete process.env.NODE_ENV;
  try {
    let app: ReturnType<typeof createApp>;
    const own = await listen({ handler: (request, env, ctx) => app.handler(request, env, ctx) });
    const auth = createAuth({
      origin: own,
      secret: "0123456789abcdef0123456789abcdef",
      providers: [
        oidc({
          id: "corp",
          issuer: "http://127.0.0.1:1",
          clientId: CLIENT_ID,
          clientSecret: CLIENT_SECRET,
        }),
      ],
    });
    app = createApp([auth.module], { environment: "production" });
    expect((await fetch(`${own}/auth/corp`)).status).toBe(502);
    expect(printed).toEqual([[expect.stringMatching(/^\{.*"A sign-in failed".*\}$/)]]);
  } finally {
    process.env.NODE_ENV = before;
    quiet.mockRestore();
  }
});
