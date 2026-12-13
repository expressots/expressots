import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { micro } from "../micro";
import { serve } from "./index";

// Its own file: Jest gives each file fresh globals, and a lightweight server
// in the same file would already have replaced globalThis.Request.
describe("the Node adapter with lightweight: false", () => {
  it("builds a full Request for every request and touches no global", async () => {
    const original = globalThis.Request;
    let kind = "";
    const app = micro().post("/kind", async (request, ctx) => {
      kind = request.constructor.name;
      return { body: await ctx.body() };
    });
    const server: Server = await serve(app, {
      port: 0,
      hostname: "127.0.0.1",
      lightweight: false,
    });
    try {
      const { port } = server.address() as AddressInfo;
      const answer = await fetch(`http://127.0.0.1:${port}/kind`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ a: 1 }),
      });
      expect(await answer.json()).toEqual({ body: { a: 1 } });
      expect(kind).toBe("Request");
      expect(globalThis.Request).toBe(original);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
