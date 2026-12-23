// serve() writes an answer that is there without the handler's promise. What
// comes before the answer still does: bootstrap(), the authenticator, guards.

import type { AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import {
  GET,
  controller,
  createApp,
  createModule,
  provideSingleton,
  requireAuth,
  requireRoles,
  type Authenticator,
} from "./index";

const steps: Array<string> = [];

@provideSingleton()
class KeyAuth implements Authenticator {
  async bootstrap() {
    await new Promise((resolve) => setTimeout(resolve, 10));
    steps.push("bootstrap");
  }
  authenticate(request: Request) {
    steps.push("authenticate");
    const key = request.headers.get("Authorization");
    return key === "Bearer ada" ? { details: { name: "Ada" } } : undefined;
  }
}

@controller("/")
class Routes {
  @GET("/open", { public: true })
  open() {
    steps.push("open");
    return { open: true };
  }
  @GET("/mine", { guards: [requireAuth()] })
  mine() {
    steps.push("mine");
    return { mine: true };
  }
  @GET("/admin", { guards: [requireRoles("admin")] })
  admin() {
    steps.push("admin");
    return { admin: true };
  }
}

const make = () =>
  createApp([createModule([Routes])], {
    authenticate: KeyAuth,
    environment: "test",
  });

describe("an answer that is there", () => {
  beforeEach(() => steps.splice(0));

  it("comes after the authenticator and the guards, with the refusals' headers", async () => {
    const app = make();
    // The second has a function around the handler, and so its promise.
    for (const served of [
      app,
      (...args: Parameters<typeof app.handler>) => app.handler(...args),
    ]) {
      steps.splice(0);
      const server = await serve(served, {
        port: 0,
        hostname: "127.0.0.1",
        studio: false,
      });
      const { port } = server.address() as AddressInfo;
      const get = (path: string, key?: string) =>
        fetch(`http://127.0.0.1:${port}${path}`, {
          headers: key ? { authorization: key } : {},
        });
      try {
        expect(await (await get("/open")).json()).toEqual({ open: true });
        expect(await (await get("/mine", "Bearer ada")).json()).toEqual({
          mine: true,
        });
        for (const key of [undefined, "Bearer eve", "bearer ada", "Bearer"]) {
          const refused = await get("/mine", key);
          expect(refused.status).toBe(401);
          expect(refused.headers.get("www-authenticate")).toBe("Bearer");
          expect(refused.headers.get("cache-control")).toBe("no-store");
        }
        const forbidden = await get("/admin", "Bearer ada");
        expect(forbidden.status).toBe(403);
        expect(forbidden.headers.get("cache-control")).toBe("no-store");
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
      expect(steps.filter((step) => step === "bootstrap").length).toBeLessThan(
        2,
      );
      expect(steps.filter((step) => step === "mine")).toHaveLength(1);
      expect(steps).not.toContain("admin");
    }
  });

  it("waits for bootstrap() when nothing has started the application", async () => {
    const answer = make().handler(new Request("http://a.test/open"));
    expect(answer).toBeInstanceOf(Promise);
    expect(steps).toEqual([]);
    expect(await (await answer).json()).toEqual({ open: true });
    expect(steps).toEqual(["bootstrap", "open"]);
  });
});
