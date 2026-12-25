// What createTestApp() says about an option it cannot do: `shutdown` for an
// application without stop(), and `skipModules` and `enableLogging`, which have
// no effect. For v4 and v5 applications. Nothing here uses a decorator, so one
// decorator mode is enough.

import type { IWebServer, IWebServerConstructor } from "@expressots/shared";
import { Container } from "../di/inversify";
import { resetDevWarnings } from "../diagnostics/dev-warning";
import { FrameworkError } from "../diagnostics/framework-error";
import { createApp, createModule } from "../../../core/src/next/index";
import { Logger } from "../provider/logger/logger.provider";
import { createTestApp, type CreateTestAppOptions } from "./index";

// What another test file of this process has logged does not count here.
jest.mock("node:diagnostics_channel", () =>
  jest.requireActual("../../test/support/own-channels"),
);

let started = 0;
let holdsOutput = false;

/** What createTestApp() uses of AppExpress, before AppExpress had stop(). */
class OldApp {
  static disableBuffering(): void {
    holdsOutput = false;
  }
  readonly container = { Container: new Container() };
  constructor() {
    holdsOutput = true;
  }
  async listen(): Promise<void> {
    started++;
  }
  async close(): Promise<void> {}
}
const V4App = OldApp as unknown as IWebServerConstructor<IWebServer>;
const v5App = createApp([createModule([])]);

const start = {
  v4: (options?: CreateTestAppOptions) =>
    createTestApp(V4App, { ...options, autoCleanup: false }),
  v5: (options?: CreateTestAppOptions) => createTestApp(v5App, options),
};

const environment = { ...process.env };
let warnings: Array<string>;

beforeEach(() => {
  started = 0;
  warnings = [];
  resetDevWarnings();
  delete process.env.EXPRESSOTS_DEV_WARNINGS;
  jest
    .spyOn(Logger.prototype, "warn")
    .mockImplementation((message: string) => void warnings.push(message));
});

afterEach(() => {
  jest.restoreAllMocks();
  resetDevWarnings();
  process.env = { ...environment };
});

describe("shutdown: true for an application without stop()", () => {
  it("is refused with EXP4015 before the application starts", async () => {
    const error = await start.v4({ shutdown: true }).catch((error) => error);

    expect(error).toBeInstanceOf(FrameworkError);
    expect(error.code).toBe("EXP4015");
    expect(error.details).toEqual({
      requestedBy: "OldApp",
      why: expect.stringContaining("stop()"),
      fix: expect.stringMatching(
        /^update @expressots\/adapter-express to 4\.6\.0 or later/,
      ),
    });
    expect(started).toBe(0);
    // Or the test runner could not print the error.
    expect(holdsOutput).toBe(false);
  });

  it("does not matter without the option, nor to a v5 application", async () => {
    await (await start.v4()).cleanup();
    await (await start.v5({ shutdown: true })).cleanup();

    expect(started).toBe(1);
  });
});

describe.each(["v4", "v5"] as const)("%s: options without effect", (kind) => {
  const run = async (options?: CreateTestAppOptions): Promise<void> =>
    (await start[kind](options)).cleanup();

  it("warns once for each, with what to do instead", async () => {
    await run({ skipModules: ["DatabaseModule"], enableLogging: false });
    await run({ skipModules: ["DatabaseModule"], enableLogging: true });

    expect(warnings).toEqual([
      expect.stringMatching(
        /^The skipModules option .*mockProviders.*EXP4015$/s,
      ),
      expect.stringMatching(
        /^The enableLogging option .*disableInTest.*EXP4015$/s,
      ),
    ]);
  });

  it("says nothing when neither is set", async () => {
    await run();
    await run({ env: {}, mockProviders: [], shutdown: false });
    await run({ skipModules: undefined, enableLogging: undefined });

    expect(warnings).toEqual([]);
  });

  it("says nothing with EXPRESSOTS_DEV_WARNINGS=off", async () => {
    process.env.EXPRESSOTS_DEV_WARNINGS = "off";
    await run({ skipModules: [], enableLogging: true });

    expect(warnings).toEqual([]);
  });
});
