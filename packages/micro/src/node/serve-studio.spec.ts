import type { AddressInfo } from "node:net";
import type { FetchHandler } from "../micro";
import { micro } from "../micro";

// Its own file: the Studio module is replaced for every test here.
const session = {
  wrapped: 0,
  seen: [] as Array<string>,
  routes: undefined as undefined | (() => Array<{ method: string; path: string }>),
  port: 0,
  stopped: false,
  wrap<TEnv>(handler: FetchHandler<TEnv>): FetchHandler<TEnv> {
    session.wrapped++;
    return (request, env, context) => {
      session.seen.push(`${request.method} ${new URL(request.url).pathname}`);
      return handler(request, env, context);
    };
  },
  listening(port: number) {
    session.port = port;
  },
  async stop() {
    session.stopped = true;
  },
};

jest.mock("./studio", () => ({
  startStudio: jest.fn(async (routes: typeof session.routes) => {
    session.routes = routes;
    return session;
  }),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { serve } = require("./index") as typeof import("./index");

describe("serve() with Studio", () => {
  it("sends every request through the agent, gives it the routes and the port, and stops it on close", async () => {
    const app = micro({ globalPrefix: "/api" }).get("/users/:id", (request, ctx) => ({
      id: ctx.params.id,
    }));
    const server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const { port } = server.address() as AddressInfo;

    const answer = await fetch(`http://127.0.0.1:${port}/api/users/7`);
    expect(await answer.json()).toEqual({ id: "7" });
    expect(session.wrapped).toBe(1);
    expect(session.seen).toEqual(["GET /api/users/7"]);
    expect(session.routes?.()).toEqual([{ method: "GET", path: "/api/users/:id" }]);
    expect(session.port).toBe(port);

    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    expect(session.stopped).toBe(true);
  });
});
