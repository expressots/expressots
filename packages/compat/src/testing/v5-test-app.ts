/**
 * `createTestApp()` for a v5 application: core's own, with the parts of v4's
 * result that a v5 application cannot have refusing by name.
 */

import type { Container } from "../di/inversify.js";
import type { App, TypedToken } from "@expressots/core-v5";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
import {
  startTestApp,
  type CreateTestAppOptions as V5Options,
} from "@expressots/core-v5/testing";
import type {
  CreateTestAppOptions,
  ServiceIdentifier,
  TestAppResult,
} from "./testing.interfaces.js";

/** What a test may name a provider by; a v5 application has the class and the token. */
type Id<T = unknown> = ServiceIdentifier<T> | TypedToken<T>;

/** A method v4 has and a v5 application cannot have: it says what to do instead. */
function refuse(name: string): () => never {
  return () => {
    throw new FrameworkError(
      `${name}() cannot change a v5 application: its providers are already wired.`,
      "EXP4007",
      {
        fix: "Pass createTestApp(app, { mockProviders: [{ provide, useValue }] }).",
      },
    );
  };
}

/** Start a v5 application for a v4 test. */
export async function createV5TestApp(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  original: App<any>,
  options: CreateTestAppOptions,
): Promise<TestAppResult> {
  // A symbol or string for a provider is v4's: core refuses it by name.
  const test = await startTestApp(
    original,
    options as V5Options,
    options.shutdown !== false,
  );
  const get = test.app.get as <T>(id: Id<T>) => T;
  const isBound = test.app.isBound as (id: Id) => boolean;
  return {
    ...test,
    app: {
      get,
      isBound,
      close: test.app.close,
      overrideProvider: refuse("overrideProvider"),
      getHttpServer: (): never => {
        throw new FrameworkError(
          "A v5 test application has no HTTP server: its requests are answered in process.",
          "EXP4007",
          {
            fix: "Use the request createTestApp() returns, or serve(app, { port: 0 }) from @expressots/micro/node.",
          },
        );
      },
    },
    container: {
      get,
      isBound,
      bind: refuse("container.bind"),
      rebind: refuse("container.rebind"),
      unbind: refuse("container.unbind"),
    } as unknown as Container,
    port: 0,
  };
}
