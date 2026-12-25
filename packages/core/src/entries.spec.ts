// Until 5.0 this package offers v4's core, which is in @expressots/compat.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as compat from "@expressots/compat";
import * as compatDi from "@expressots/compat/di";
import * as compatPathResolver from "@expressots/compat/path-resolver";
import * as compatRender from "@expressots/compat/render";
import * as compatTesting from "@expressots/compat/testing";
import * as di from "./di/inversify";
import * as core from "./index";
import * as next from "./next/index";
import * as pathResolver from "./path-resolver/index";
import * as render from "./render/index";
import * as testing from "./testing/index";

const root = join(__dirname, "..");

it.each([
  ["the root", core, compat],
  ["/di", di, compatDi],
  ["/path-resolver", pathResolver, compatPathResolver],
  ["/render", render, compatRender],
  ["/testing", testing, compatTesting],
])("%s offers the very values of @expressots/compat", (_entry, own, moved) => {
  const names = Object.keys(moved);
  expect(names.length).toBeGreaterThan(0);
  expect(Object.keys(own).sort()).toEqual(names.sort());
  for (const name of names)
    expect(own[name as keyof typeof own]).toBe(
      moved[name as keyof typeof moved],
    );
});

it("has one FrameworkError for v4 and v5", () => {
  const failed = (): unknown =>
    next.createApp([], { prefx: "/api" } as next.CreateAppOptions);
  expect(next.FrameworkError).toBe(core.FrameworkError);
  expect(failed).toThrow(core.FrameworkError);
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

it("ships the llms.txt of @expressots/compat", () => {
  // `expressots llms` reads the one of the package an application installed.
  const read = (path: string): string => readFileSync(join(root, path), "utf8");
  expect(read("llms.txt")).toBe(read("../compat/llms.txt"));
});
