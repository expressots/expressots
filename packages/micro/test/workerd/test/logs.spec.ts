import { createApp, createModule, defineController } from "@expressots/core/next";
import { micro } from "@expressots/micro";
import { requestLog } from "@expressots/micro/middleware";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// A Worker with no `environment` is production: what it logs is JSON, and
// requestLog() works without anything of Node's.
const lines: Array<Record<string, unknown>> = [];

beforeEach(() => {
  lines.length = 0;
  for (const level of ["info", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => {
      expect(args).toHaveLength(1);
      expect(args[0]).not.toContain("\n");
      lines.push(JSON.parse(args[0] as string));
    });
  }
});
afterEach(() => vi.restoreAllMocks());

const Boom = defineController("/boom", {
  name: "Boom",
  routes: (route) => ({
    boom: route.GET("/", {}, () => {
      throw new Error("two\nlines");
    }),
  }),
});

it.each([
  [
    "micro()",
    () =>
      micro()
        .use(requestLog())
        .get("/boom", () => {
          throw new Error("two\nlines");
        }),
  ],
  [
    "createApp()",
    () => createApp([createModule([Boom], { name: "Root" })], { middleware: [requestLog()] }),
  ],
])("%s logs one line of JSON for an error and for each request", async (_, make) => {
  const app = make();
  await app.handler(new Request("https://worker.test/boom?token=s3cret"));
  await app.handler(new Request("https://worker.test/none"));
  expect(JSON.stringify(lines)).not.toContain("s3cret");
  expect(lines).toMatchObject([
    { severity: "ERROR", path: "/boom", error: { name: "Error", message: "two\nlines" } },
    { severity: "INFO", message: "GET /boom 500", statusCode: 500 },
    { severity: "INFO", message: "GET /none 404", statusCode: 404 },
  ]);
  expect(lines[1]).not.toHaveProperty("clientAddress");
});
