// This package is v4 on the errors, the test client and the engine of v5,
// which it installs as `@expressots/core-v5`. One copy of each at run time.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as v5 from "@expressots/core-v5";
import * as diagnostics from "@expressots/core-v5/diagnostics";
import * as compat from "./index";
import * as next from "./next";
import * as testing from "./testing/index";

it("offers v5 at /next, the very module of @expressots/core-v5", () => {
  expect(Object.keys(next)).toEqual(Object.keys(v5));
  expect(next.createApp).toBe(v5.createApp);
});

it("has one FrameworkError for v4 and v5", () => {
  const failed = (): unknown =>
    next.createApp([], { prefx: "/api" } as next.CreateAppOptions);
  expect(next.FrameworkError).toBe(compat.FrameworkError);
  expect(diagnostics.FrameworkError).toBe(compat.FrameworkError);
  expect(failed).toThrow(compat.FrameworkError);
});

it("has a createTestApp() that takes a v5 application and its tokens", async () => {
  interface Bindings {
    KEY: string;
  }
  const KEY = next.token<string>("KEY");
  const app: next.App<Bindings> = next.createApp<Bindings>([
    next.createModule([{ provide: KEY, useValue: "real" }]),
  ]);
  const test = await testing.createTestApp(app, {
    mockProviders: [{ provide: KEY, useValue: "mocked" }],
  });
  const key: string = test.app.get(KEY);
  expect(key).toBe("mocked");
  await test.cleanup();
});

it("depends on v5 under a name of its own, never on @expressots/core", () => {
  // In a v4 project `@expressots/core` is this package.
  const { dependencies, peerDependencies = {} } = JSON.parse(
    readFileSync(join(__dirname, "../package.json"), "utf8"),
  );
  expect(dependencies["@expressots/core-v5"]).toContain("@expressots/core@");
  expect({ ...dependencies, ...peerDependencies }).not.toHaveProperty([
    "@expressots/core",
  ]);
});
