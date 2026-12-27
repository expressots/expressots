// The test helpers do what they are asked, or say that they cannot: a test
// that passes without doing so proves nothing.

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IWebServer, IWebServerConstructor } from "@expressots/shared";
import { Container } from "../di/inversify";
import {
  cleanupAllTestApps,
  createTestApp,
  createTestDatabase,
  getActiveTestAppCount,
  mockProvider,
  snapshotRequest,
  type CreateTestAppOptions,
} from "./index";

const environment = { ...process.env };
const seen: Array<string | undefined> = [];

/** What createTestApp() uses of AppExpress. */
class FakeApp {
  readonly container?: unknown = { Container: new Container() };
  async listen(): Promise<void> {
    process.env.SET_BY_APP = "yes";
    process.env.TEST_OPTION += "!";
  }
  async close(): Promise<void> {
    seen.push("close");
  }
  async stop(): Promise<void> {
    seen.push("stop", process.env.TEST_OPTION);
  }
}
const start = (options: CreateTestAppOptions = {}, app: unknown = FakeApp) =>
  createTestApp(app as IWebServerConstructor<IWebServer>, {
    env: { TEST_OPTION: "a" },
    autoCleanup: false,
    ...options,
  });

beforeEach(() => void (seen.length = 0));
afterEach(() => {
  for (const name of Object.keys(process.env)) {
    if (!(name in environment)) delete process.env[name];
  }
  Object.assign(process.env, environment);
});

describe("cleanup() and close()", () => {
  it.each(["cleanup", "close"] as const)(
    "%s() stops the application once, then puts back the environment",
    async (name) => {
      const env = process.env;
      const test = await start({ env: { TEST_OPTION: "a", NODE_ENV: "x" } });
      const end = name === "close" ? () => test.app.close() : test.cleanup;
      await Promise.all([end(), end()]);

      expect(seen).toEqual(["close", "stop", "a!"]);
      expect(process.env).toBe(env);
      expect({ ...process.env }).toEqual(environment);
      expect(getActiveTestAppCount()).toBe(0);
    },
  );

  it("only closes with shutdown: false, or without a stop()", async () => {
    class WithoutStop extends FakeApp {
      override stop = undefined as never;
    }
    await (await start({ shutdown: false })).cleanup();
    await (await start({}, WithoutStop)).cleanup();

    expect(seen).toEqual(["close", "close"]);
    expect({ ...process.env }).toEqual(environment);
  });

  it("keeps the environment of an application that is still open", async () => {
    const first = await start({ env: { FIRST: "1" } });
    const second = await start({ env: { SECOND: "2" } });

    await first.cleanup();
    expect(process.env.SECOND).toBe("2");
    expect(process.env.FIRST).toBeUndefined();
    expect(process.env.NODE_ENV).toBe("test");
    await second.cleanup();
    expect({ ...process.env }).toEqual(environment);

    await Promise.all([start(), start()]);
    await cleanupAllTestApps();
    expect({ ...process.env }).toEqual(environment);
  });

  it("puts it back in place when the start fails", async () => {
    const env = process.env;
    class Failing extends FakeApp {
      override async listen(): Promise<void> {
        throw new Error("no database");
      }
    }

    await expect(start({}, Failing)).rejects.toThrow("no database");

    expect(process.env).toBe(env);
    expect({ ...process.env }).toEqual(environment);
    expect(seen).toContain("stop");
  });
});

it("refuses an application without a container with EXP1014", async () => {
  class NoContainer extends FakeApp {
    override readonly container = undefined;
  }

  await expect(start({}, NoContainer)).rejects.toMatchObject({
    code: "EXP1014",
    details: {
      requestedBy: "NoContainer",
      why: expect.stringContaining("container"),
      fix: expect.stringContaining("AppExpress"),
    },
  });
  expect({ ...process.env }).toEqual(environment);
});

describe("a mock without a value", () => {
  class Mailer {}
  const cases = [
    { provide: Mailer },
    { provide: Mailer, useValue: undefined },
    { provide: Mailer, useFactory: () => undefined },
  ];

  it.each(cases)("is refused with EXP4015: %j", async (mock) => {
    const refused = {
      code: "EXP4015",
      message: expect.stringContaining("The mock for Mailer has no value."),
    };
    await expect(start({ mockProviders: [mock] })).rejects.toMatchObject(
      refused,
    );
    class Service {}
    expect(() => mockProvider(Service, { additionalBindings: [mock] })).toThrow(
      expect.objectContaining(refused),
    );
  });

  it("is not one that is null or false", async () => {
    const test = await start({
      mockProviders: [
        { provide: "a", useValue: null as never },
        { provide: "b", useValue: false },
      ],
    });

    expect([test.app.get("a"), test.app.get("b")]).toEqual([null, false]);
    await test.cleanup();
  });
});

it("refuses an SQL UPDATE, and leaves the records as they are", async () => {
  const db = createTestDatabase({ type: "in-memory" });
  await db.insert("users", { id: 1, name: "Ada" });

  await expect(
    db.query("UPDATE users SET name = $1 WHERE id = $2", ["Bob", 1]),
  ).rejects.toMatchObject({
    code: "EXP4006",
    details: { fix: expect.stringContaining("db.update(") },
  });

  expect(await db.update("users", { id: 1 }, { name: "Bob" })).toBe(1);
  expect(await db.findOne("users", { id: 1 })).toMatchObject({ name: "Bob" });
});

describe("a snapshot that does not exist", () => {
  let server: Server;
  let directory: string;

  beforeEach(async () => {
    jest.spyOn(console, "log").mockImplementation();
    directory = join(mkdtempSync(join(tmpdir(), "snapshot-")), "nested");
    server = createServer((_request, response) => {
      response.setHeader("content-type", "application/json");
      response.end('{"ok":true}');
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    rmSync(join(directory, ".."), { recursive: true });
    await new Promise((resolve) => server.close(resolve));
  });

  const compare = (): Promise<void> => {
    const { port } = server.address() as AddressInfo;
    return snapshotRequest(`http://localhost:${port}`)
      .get("/")
      .expectSnapshot({ directory, name: "it" });
  };

  it.each(["true", "1"])("fails with CI=%s", async (ci) => {
    process.env.CI = ci;

    await expect(compare()).rejects.toThrow("it.snap is missing");
    expect(existsSync(directory)).toBe(false);
  });

  it.each([undefined, "false"])("is written with CI=%s", async (ci) => {
    if (ci === undefined) delete process.env.CI;
    else process.env.CI = ci;

    await compare();
    process.env.CI = "true";
    await compare();
    expect(existsSync(join(directory, "it.snap"))).toBe(true);
  });
});
