/** The README's rate limit on the routes of createAuth(): every spelling of their paths is counted. */

import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createAuth, github } from "@expressots/auth";
import {
  createApp,
  createModule,
  defineController,
  requireAuth,
  type CreateAppOptions,
} from "@expressots/core/next";
import { rateLimit, serve } from "@expressots/micro/node";

type Middleware = NonNullable<CreateAppOptions["middleware"]>[number];

const Home = defineController("/home", {
  name: "Home",
  routes: (route) => ({ home: route.GET("/", { public: true }, () => "home") }),
});

let server: Server;
afterEach(() => new Promise((resolve) => server.close(resolve)));

async function start(prefix: string, middleware: Middleware): Promise<void> {
  const auth = createAuth({
    origin: "https://app.example.com",
    secret: "0123456789abcdef0123456789abcdef",
    providers: [github({ clientId: "id", clientSecret: "secret" })],
  });
  const app = createApp([createModule([Home], { name: "App" }), auth.module], {
    prefix,
    authenticate: auth.authenticator,
    guards: [requireAuth()],
    middleware: [middleware],
  });
  server = await serve(app, { port: 0, studio: false, shutdown: false, trustProxy: false });
}

/** Sent as it is: `fetch()` would tidy the path. */
const call = (path: string, method = "GET"): Promise<number | undefined> =>
  new Promise((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    httpRequest({ port, path, method, agent: false }, (res) => {
      res.resume();
      resolve(res.statusCode);
    })
      .on("error", reject)
      .end();
  });

const spellings = (prefix: string): Array<string> => [
  `${prefix}/auth/github`,
  `${prefix}/AUTH/GitHub/`,
  `${prefix}/auth/github?returnTo=/home`,
  `${prefix}/x/../auth/%2e/github`,
  `${prefix}/auth/github/callback?state=x&code=y`,
];
const elsewhere = (prefix: string): Array<string> => [
  `${prefix}/%61uth/github`,
  `${prefix}//auth/github`,
  `${prefix}/auth%2Fgithub`,
];

it("counts all of /auth, whatever the case, slashes and encoding", async () => {
  const limit = rateLimit({ max: 1 });
  await start("", (request, ctx, next) =>
    /^\/auth\//i.test(ctx.url.pathname) ? limit(request, ctx, next) : next(),
  );
  expect(await call("/auth/github")).toBe(303);
  for (const path of spellings("")) expect([path, await call(path)]).toEqual([path, 429]);
  expect(await call("/Auth/Logout", "POST")).toBe(429);
  // The router does not match these, so there is nothing to count.
  for (const path of elsewhere("")) expect([path, await call(path)]).toEqual([path, 404]);
  for (let count = 0; count < 3; count++) expect(await call("/home")).toBe(200);
});

it("does so with createApp()'s prefix in the pattern", async () => {
  const limit = rateLimit({ max: 1 });
  await start("/api", (request, ctx, next) =>
    /^\/api\/auth\//i.test(ctx.url.pathname) ? limit(request, ctx, next) : next(),
  );
  expect(await call("/api/auth/github")).toBe(303);
  for (const path of spellings("/api")) expect([path, await call(path)]).toEqual([path, 429]);
  for (const path of elsewhere("/api")) expect([path, await call(path)]).toEqual([path, 404]);
});
