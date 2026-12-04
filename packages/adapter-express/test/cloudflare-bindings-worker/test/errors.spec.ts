import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

// workerd sets no NODE_ENV, as a deployed Worker without one configured.
// An unexpected error must not reach the client with its message or stack.
describe("errors on workerd", () => {
  it("sends neither the message nor the stack of an unexpected error", async () => {
    const response = await SELF.fetch("https://fixture/boom");
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(text).not.toContain("ECONNREFUSED");
    expect(text).not.toContain("worker.ts");
  });

  it("lists no routes in a 404", async () => {
    const response = await SELF.fetch("https://fixture/kv");
    expect(response.status).toBe(404);
    expect(await response.json()).not.toHaveProperty("suggestions");
  });
});
