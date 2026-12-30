/**
 * A middleware and an interceptor change the headers of what next() gives,
 * also where workerd makes them read-only: a redirect, and an answer of
 * another Worker. For workerd only: `next.spec.ts` runs on Bun and Deno too.
 */

import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Middleware } from "@expressots/micro";
import { GET, controller, createApp, createModule, type Interceptor } from "@expressots/core/next";

describe("the headers of what next() gives on workerd", () => {
  const stamp: Middleware = async (_request, _ctx, next) => {
    const response = await next();
    response.headers.append("x-seen", "middleware");
    return response;
  };
  const mark: Interceptor = {
    async intercept(_context, next) {
      const response = (await next()) as Response;
      response.headers.append("x-seen", "interceptor");
      return response;
    },
  };
  /** A WebSocket handshake another Worker answered, passed on. */
  const handshake = async (): Promise<Response> => {
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    return new Response(null, { status: 101, webSocket: client });
  };

  @controller("/")
  class Pages {
    @GET("/away", { interceptors: [mark], middleware: [stamp] })
    away(): Response {
      return Response.redirect("https://worker.test/login", 303);
    }
    @GET("/passed", { interceptors: [mark] })
    passed(): Promise<Response> {
      return SELF.fetch("https://worker.test/passed");
    }
    @GET("/socket", { interceptors: [mark] })
    socket(): Promise<Response> {
      return handshake();
    }
  }
  const app = createApp([createModule([Pages])], { middleware: [stamp] });
  const call = (path: string): Promise<Response> =>
    app.handler(new Request(`https://worker.test${path}`));

  it("are read-only as the platform makes them", async () => {
    for (const { headers } of [
      Response.redirect("https://worker.test/login", 303),
      await SELF.fetch("https://worker.test/passed"),
    ])
      expect(() => headers.set("x-seen", "1")).toThrow(TypeError);
  });

  it("can be changed on a redirect and on an answer passed on", async () => {
    const away = await call("/away");
    expect(away.status).toBe(303);
    expect(away.headers.get("location")).toBe("https://worker.test/login");
    expect(away.headers.get("x-seen")).toBe("interceptor, middleware, middleware");

    const direct = await SELF.fetch("https://worker.test/passed");
    const passed = await call("/passed");
    expect(passed.status).toBe(direct.status);
    expect(passed.headers.get("content-type")).toBe(direct.headers.get("content-type"));
    expect(passed.headers.get("x-seen")).toBe("interceptor, middleware");
    expect((await passed.text()).length).toBe((await direct.text()).length);
  });

  it("leave a WebSocket handshake its socket", async () => {
    const response = await call("/socket");
    expect(response.status).toBe(101);
    expect(response.webSocket).toBeTruthy();
  });
});
