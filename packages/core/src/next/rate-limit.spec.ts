// rateLimit() and clientAddress() from @expressots/micro/node in a v5
// application, over HTTP. As the other specs here, it runs twice: with legacy
// and with standard decorators.

import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { clientAddress, rateLimit, serve } from "@expressots/micro/node";
import {
  GET,
  POST,
  controller,
  createApp,
  createModule,
  requireAuth,
  type Authenticator,
  type Guard,
} from "./index";

const ran = { authenticator: 0, handler: 0 };

class CountingAuth implements Authenticator {
  authenticate(): { details: object } {
    ran.authenticator++;
    return { details: {} };
  }
}

const office: Guard = {
  name: "office",
  check: ({ request }) => clientAddress(request) === "203.0.113.9",
};

@controller("/session")
class Sessions {
  @POST("/", { middleware: [rateLimit({ max: 2 })] })
  signIn(): string {
    return `${++ran.handler}`;
  }

  @GET("/address", { public: true })
  address({ request }: { request: Request }): { address?: string } {
    return { address: clientAddress(request) };
  }

  @GET("/office", { guards: [office] })
  office(): string {
    return "in";
  }
}

const app = createApp([createModule([Sessions])], {
  prefix: "/api",
  authenticate: CountingAuth,
  guards: [requireAuth()],
});

let server: Server;
beforeAll(async () => {
  server = await serve(app, {
    port: 0,
    studio: false,
    shutdown: false,
    trustProxy: 1,
  });
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

/** A raw exchange, through one proxy: `fetch()` would tidy the path. */
function call(
  method: string,
  path: string,
  client: string,
): Promise<{ status?: number; body: string }> {
  const { port } = server.address() as AddressInfo;
  const headers = { "x-forwarded-for": `6.6.6.6, ${client}` };
  return new Promise((resolve, reject) => {
    httpRequest({ port, method, path, headers, agent: false }, (res) => {
      let body = "";
      res.on("data", (chunk: Buffer) => (body += chunk.toString()));
      res.on("end", () => resolve({ status: res.statusCode, body }));
    })
      .on("error", reject)
      .end();
  });
}

describe("rateLimit() on a v5 route", () => {
  it("refuses before the authenticator, the guards and the handler run", async () => {
    const statuses: Array<number | undefined> = [];
    for (const path of [
      "/api/session",
      "/API/Session/",
      "/api/session?x",
      "/api/./session",
    ])
      statuses.push((await call("POST", path, "203.0.113.9")).status);
    expect(statuses).toEqual([200, 200, 429, 429]);
    expect(ran).toEqual({ authenticator: 2, handler: 2 });
    expect((await call("POST", "/api/session", "203.0.113.10")).status).toBe(
      200,
    );
  });

  it("leaves the other routes alone", async () => {
    for (let count = 0; count < 5; count++)
      expect(
        (await call("GET", "/api/session/address", "203.0.113.9")).status,
      ).toBe(200);
  });
});

it("clientAddress(request) tells a handler and a guard who calls", async () => {
  expect(
    JSON.parse(
      (await call("GET", "/api/session/address", "203.0.113.77")).body,
    ),
  ).toEqual({ address: "203.0.113.77" });
  expect((await call("GET", "/api/session/office", "203.0.113.9")).status).toBe(
    200,
  );
  expect((await call("GET", "/api/session/office", "203.0.113.8")).status).toBe(
    403,
  );
});
