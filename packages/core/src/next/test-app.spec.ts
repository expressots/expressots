/**
 * `createTestApp()` of `@expressots/core/testing`: a test that checks nothing
 * fails, and `process.env` comes back whatever order applications close in.
 * Here and not in `src/testing`, so that it runs in both decorator modes.
 */

import { rateLimit } from "@expressots/micro/node";
import { createTestApp } from "../testing/index";
import {
  GET,
  controller,
  createApp,
  createModule,
  provideSingleton,
} from "./index";

let stopped = 0;

@provideSingleton()
class Store {
  shutdown(): void {
    stopped++;
  }
}

let answered = 0;

@controller("/open")
class OpenController {
  @GET("/") read(): { open: boolean } {
    answered++;
    return { open: true };
  }
}

const app = createApp([createModule([OpenController, Store])]);

/** What a promise rejects with. */
const failure = (promise: Promise<unknown>): Promise<Error | undefined> =>
  promise.then(
    () => undefined,
    (error) => error,
  );

beforeEach(() => {
  stopped = 0;
  answered = 0;
});

describe("a request with expectations that was never sent", () => {
  it("fails cleanup() with EXP1015, naming the request, its line and the fix", async () => {
    const test = await createTestApp(app);
    const above = /:(\d+):\d+\)?$/.exec(new Error().stack!.split("\n")[1])![1];
    await test.request.get("/open").expectStatus(401);

    const error = await failure(test.cleanup());

    expect(answered).toBe(0);
    expect(error).toMatchObject({ name: "FrameworkError", code: "EXP1015" });
    const [, line] =
      /Requested by: GET \/open \(\S*test-app\.spec\.ts:(\d+):\d+\)$/m.exec(
        error?.message ?? "",
      ) ?? [];
    expect(line).toBe(String(Number(above) + 1));
    expect(error?.message).toMatch(/Fix: .*\.execute\(\)/);
  });

  it("names every one, whichever expectation it has", async () => {
    const test = await createTestApp(app);
    const { request } = test;
    request.post("/a").expectBody({});
    request.put("/b").expectBodyPath("a", 1);
    request.patch("/c").expectHeader("a", "b");
    request.delete("/d").expectTime({ lessThan: 1 });
    request.head("/e").expectContentType("text");
    request.request("OPTIONS", "/f").expect(() => {});

    const error = await failure(test.cleanup());

    expect(error?.message).toContain("6 test requests were never sent");
    for (const name of [
      "POST /a",
      "PUT /b",
      "PATCH /c",
      "DELETE /d",
      "HEAD /e",
      "OPTIONS /f",
    ])
      expect(error?.message).toContain(`${name} (`);
  });

  it("is told after everything is cleaned up, by close() and by each call", async () => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "before";
    try {
      const test = await createTestApp(app);
      test.app.get(Store);
      test.request.get("/open").expectStatus(200);

      const error = await failure(test.app.close());

      expect(error).toMatchObject({ code: "EXP1015" });
      expect(stopped).toBe(1);
      expect(process.env.NODE_ENV).toBe("before");
      await expect(test.request.get("/open").execute()).rejects.toMatchObject({
        code: "EXP4007",
      });
      expect(await failure(test.cleanup())).toBe(error);
    } finally {
      process.env.NODE_ENV = before;
    }
  });

  it("is told when the expectation came after the request was sent", async () => {
    const test = await createTestApp(app);
    const request = test.request.get("/open");
    await request.execute();
    request.expectStatus(401);
    await expect(test.cleanup()).rejects.toMatchObject({ code: "EXP1015" });
  });

  it("does not touch another test application", async () => {
    const forgot = await createTestApp(app);
    const sent = await createTestApp(app);
    forgot.request.get("/open").expectStatus(200);
    await sent.request.get("/open").expectStatus(200).execute();
    await sent.cleanup();
    await expect(forgot.cleanup()).rejects.toMatchObject({ code: "EXP1015" });
  });
});

it("lets cleanup() pass when every request with expectations was sent", async () => {
  const test = await createTestApp(app);
  const { request } = test;
  await request.get("/open").expectStatus(200).execute();
  await request.get("/open").expectStatus(200).end();
  // Its failure was the test's own: cleanup() has nothing to add.
  await expect(
    request.get("/open").expectStatus(401).execute(),
  ).rejects.toThrow("Expected status 401");
  // An async function may prepare a request, and one may be sent twice.
  const prepare = async () => request.get("/open").accept("application/json");
  const prepared = (await prepare()).expectStatus(200);
  await prepared.execute();
  await prepared.execute();
  // Without expectations there is nothing it promised to check.
  request.get("/open");
  expect(answered).toBe(5);
  await test.cleanup();
});

describe("process.env with several test applications open", () => {
  const NAMES = ["NODE_ENV", "TEST_APP_SET", "TEST_APP_UNSET"] as const;
  const read = () => NAMES.map((name) => process.env[name]);
  const given = read();
  const put = (values: ReadonlyArray<string | undefined>): void =>
    NAMES.forEach((name, index) => {
      const value = values[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
  afterEach(() => put(given));

  it.each([
    [[0, 1, 2]],
    [[0, 2, 1]],
    [[1, 0, 2]],
    [[1, 2, 0]],
    [[2, 0, 1]],
    [[2, 1, 0]],
  ])("comes back when they close in the order %j", async (order) => {
    const before = ["before", "before", undefined];
    put(before);
    const envs: Array<Record<string, string>> = [
      { TEST_APP_SET: "0", TEST_APP_UNSET: "0" },
      { TEST_APP_SET: "1" },
      { TEST_APP_SET: "2", TEST_APP_UNSET: "2" },
    ];
    const tests = [];
    for (const env of envs) tests.push(await createTestApp(app, { env }));

    const open = new Set([0, 1, 2]);
    for (const index of order) {
      await tests[index].cleanup();
      open.delete(index);
      // The newest one still open has its own values.
      const newest = Math.max(...open);
      if (open.size > 0) {
        expect(process.env.NODE_ENV).toBe("test");
        expect(process.env.TEST_APP_SET).toBe(String(newest));
      }
    }
    expect(read()).toEqual(before);
  });

  it("comes back when one of them did not start", async () => {
    const before = ["before", undefined, undefined];
    put(before);
    class Broken {
      bootstrap(): void {
        throw new Error("no database");
      }
    }
    const broken = createApp([createModule([OpenController])]);
    const first = await createTestApp(app, { env: { TEST_APP_SET: "0" } });
    await expect(
      createTestApp(broken, {
        env: { TEST_APP_SET: "1" },
        mockProviders: [{ provide: Broken, useClass: Broken }],
      }),
    ).rejects.toThrow("no database");
    expect(process.env.TEST_APP_SET).toBe("0");
    await first.cleanup();
    expect(read()).toEqual(before);
  });
});

describe("a name that other test clients have", () => {
  it("says which one to use", async () => {
    const { request, cleanup } = await createTestApp(
      createApp([createModule([OpenController])]),
    );
    const post = request.post("/open");
    // @ts-expect-error the compiler says "Use set(name, value)"
    expect(() => post.header("x-a", "1")).toThrow(
      "A test request has no header(). Use set(name, value).",
    );
    // @ts-expect-error the compiler says "Use send(value)"
    expect(() => post.body({ a: 1 })).toThrow(
      "A test request has no body(). Use send(value).",
    );
    // @ts-expect-error the compiler says "Use send(value)"
    expect(() => post.withBody({ a: 1 })).toThrow(
      expect.objectContaining({ code: "EXP4006" }),
    );
    await cleanup();
  });
});

describe("rateLimit()", () => {
  const shared = rateLimit({ max: 2 });

  @controller("/limited")
  class LimitedController {
    @GET("/", { middleware: [shared] }) read(): string {
      return "in";
    }

    @GET("/too", { middleware: [shared] }) readToo(): string {
      return "in";
    }
  }
  const limited = createApp([createModule([LimitedController])]);

  it("counts from zero for each test application, also for two open at once", async () => {
    const first = await createTestApp(limited);
    const second = await createTestApp(limited);
    const get = async (
      test: typeof first,
      path: string,
      status: number,
    ): Promise<unknown> =>
      test.request.get(path).expectStatus(status).execute();
    try {
      await get(first, "/limited", 200);
      await get(first, "/limited/too", 200);
      await get(first, "/limited", 429);
      await get(second, "/limited", 200);
      await get(second, "/limited", 200);
      await get(second, "/limited/too", 429);
      await get(first, "/limited", 429);
    } finally {
      await first.cleanup();
      await second.cleanup();
    }
    const third = await createTestApp(limited);
    await get(third, "/limited", 200);
    await third.cleanup();
  });
});
