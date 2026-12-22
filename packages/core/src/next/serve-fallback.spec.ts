// A v4 application, which is an Express one, behind a v5 application on one
// port: serve(app, { fallback }) from @expressots/micro/node.

import type { AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import type { Express, Request, Response } from "express";
import {
  GET,
  POST,
  controller,
  createApp,
  createModule,
  inject,
  provideSingleton,
  requireAuth,
  type Authenticator,
  type Input,
} from "./index";

// By its file: core's jest.config.ts maps "express" itself to a mock.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require("express/lib/express") as typeof import("express");

const steps: Array<string> = [];

@provideSingleton()
class Database {
  async bootstrap() {
    await new Promise((resolve) => setTimeout(resolve, 10));
    steps.push("bootstrap");
  }
  shutdown() {
    steps.push("shutdown");
  }
}

@provideSingleton()
class KeyAuth implements Authenticator {
  authenticate(request: globalThis.Request) {
    return request.headers.get("authorization") === "Bearer key"
      ? { details: { id: 1 } }
      : undefined;
  }
}

@controller("/users")
class Users {
  readonly db = inject(Database);
  @GET("/:id", { guards: [requireAuth()] })
  find({ params }: Input) {
    return { by: "v5", id: (params as { id: string }).id };
  }
  @POST("/")
  create({ body }: Input) {
    return { by: "v5", body };
  }
}

/** The v4 side: it still has its own, unguarded, copy of a route that moved. */
function legacy(): Express {
  const app = express();
  app.use(express.json());
  app.get("/api/users/:id", (req: Request, res: Response) => {
    res.json({ by: "v4", id: req.params.id });
  });
  app.post("/api/orders", (req: Request, res: Response) => {
    res.status(201).json({ by: "v4", body: req.body });
  });
  app.get("/api/broken", () => {
    throw new Error("broken");
  });
  // Express's own answer to an error, without printing it in the test.
  app.set("env", "test");
  return app;
}

describe("an Express application behind a v5 one", () => {
  let base: string;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const app = createApp(
      createModule([Users, Database], { name: "UserModule" }),
      { prefix: "/api", authenticate: KeyAuth, environment: "production" },
    );
    const server = await serve(app, {
      port: 0,
      hostname: "127.0.0.1",
      studio: false,
      fallback: legacy(),
    });
    steps.push("listening");
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    };
  });

  it("runs bootstrap() before it listens", () => {
    expect(steps).toEqual(["bootstrap", "listening"]);
  });

  it("answers on one port, each application its own routes, bodies parsed by each", async () => {
    const post = (path: string) =>
      fetch(base + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Ada" }),
      });
    const moved = await post("/api/users");
    expect(await moved.json()).toEqual({ by: "v5", body: { name: "Ada" } });
    const old = await post("/api/orders");
    expect(old.status).toBe(201);
    expect(await old.json()).toEqual({ by: "v4", body: { name: "Ada" } });
  });

  it("never reaches the v4 copy of a route v5 guards, however the path is written", async () => {
    for (const path of ["/api/users/1", "/API/Users/1/", "/api/users/%31"]) {
      for (const method of ["GET", "HEAD"]) {
        expect((await fetch(base + path, { method })).status).toBe(401);
      }
    }
    const allowed = await fetch(`${base}/api/users/1`, {
      headers: { authorization: "Bearer key" },
    });
    expect(await allowed.json()).toEqual({ by: "v5", id: "1" });
    const options = await fetch(`${base}/api/users/1`, { method: "OPTIONS" });
    expect(options.headers.get("allow")).toBe("GET,HEAD");
  });

  it("leaves 404s and errors of the rest to Express", async () => {
    const missing = await fetch(`${base}/nowhere`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("x-powered-by")).toBe("Express");
    const broken = await fetch(`${base}/api/broken`);
    expect(broken.status).toBe(500);
    expect(broken.headers.get("x-powered-by")).toBe("Express");
  });

  it("runs shutdown() once the server has closed", async () => {
    await close();
    expect(steps).toEqual(["bootstrap", "listening", "shutdown"]);
  });
});
