import { environmentOf, log, requestFields } from "./log";
import { micro } from "./micro";
import { HttpError } from "./problem";
import { requestLog, secureHeaders } from "./middleware";

type Line = Record<string, unknown> & { error: Record<string, unknown> };

let printed: Array<{ level: string; args: Array<unknown> }>;

beforeEach(() => {
  printed = [];
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(console, level).mockImplementation((...args) => void printed.push({ level, args }));
  }
});
afterEach(() => jest.restoreAllMocks());

/** The only line printed, parsed: one console call, one string, no character that ends a line. */
const onlyLine = (): Line => {
  expect(printed).toHaveLength(1);
  const { args } = printed[0];
  expect(args).toHaveLength(1);
  // eslint-disable-next-line no-control-regex -- what must not be there
  expect(args[0]).not.toMatch(/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202e]/);
  return JSON.parse(args[0] as string) as Line;
};

const get = (app: { handler: (r: Request) => Promise<Response> }, path: string, init = {}) =>
  app.handler(new Request(`https://api.test${path}`, init));

const throwing = (error: unknown, environment = "production") =>
  micro({ environment }).get("/boom", () => {
    throw error;
  });

/** Everything about it throws, but it is an object, so it can be thrown. */
const hostile = (): unknown =>
  new Proxy(new Error("x"), {
    get() {
      throw new Error("no");
    },
    getPrototypeOf() {
      throw new Error("no");
    },
  });

describe("an unexpected error in production", () => {
  it("is one line of JSON with the error, its cause and the request", async () => {
    const error = new TypeError("no rows\nin set", { cause: new Error("connection reset") });
    const answer = await get(throwing(error), "/boom?token=s3cret", {
      headers: { authorization: "Bearer s3cret", cookie: "s=s3cret" },
    });
    expect(answer.status).toBe(500);
    expect(printed[0].level).toBe("error");
    expect(JSON.stringify(printed)).not.toContain("s3cret");
    const line = onlyLine();
    expect(Object.keys(line).slice(0, 4)).toEqual(["time", "level", "severity", "message"]);
    expect(new Date(line.time as string).toISOString()).toBe(line.time);
    expect(line).toMatchObject({
      level: "error",
      severity: "ERROR",
      message: "Unhandled error in GET /boom",
      method: "GET",
      path: "/boom",
      error: {
        name: "TypeError",
        message: "no rows\nin set",
        stack: expect.stringContaining("log.spec.ts"),
        cause: { name: "Error", message: "connection reset" },
      },
    });
    expect(line).not.toHaveProperty("status");
  });

  const circular = new Error("circular") as Error & { cause?: unknown };
  circular.cause = circular;
  const getters = Object.defineProperties(new Error("m"), {
    message: {
      get() {
        throw new Error("no");
      },
    },
    toJSON: {
      value() {
        throw new Error("no");
      },
    },
  });
  it.each<[string, () => unknown, unknown]>([
    ["a circle of causes", () => circular, { message: "circular", cause: { message: "circular" } }],
    ["getters that throw", () => getters, { name: "Error", message: "(unreadable)" }],
    ["nothing readable", hostile, { message: "(unreadable)", stack: "(unreadable)" }],
    ["a string", () => "text", { message: "text" }],
    ["undefined", () => undefined, { message: "undefined" }],
    ["null", () => null, { message: "null" }],
    ["a symbol", () => Symbol("s"), { message: "Symbol(s)" }],
    ["a bigint", () => 1n, { message: "1" }],
    ["no prototype", () => Object.create(null), { message: "Thrown object" }],
    ["a message that is no text", () => ({ message: { a: 1n } }), { message: "[object Object]" }],
    ["a cause that cannot be text", () => ({ cause: Object.create(null) }), { cause: {} }],
  ])("is one line, and a 500, with %s", async (_, make, expected) => {
    const answer = await get(throwing(make()), "/boom");
    expect(answer.status).toBe(500);
    expect(await answer.json()).toMatchObject({ status: 500, errorCode: "EXP2002" });
    expect(onlyLine().error).toMatchObject(expected as object);
  });

  it("answers 500 when the details of an error for the client are not JSON", async () => {
    const details: Record<string, unknown> = {};
    details.self = details;
    const answer = await get(throwing(new HttpError(400, "bad", { details })), "/boom");
    expect(answer.status).toBe(500);
    expect(onlyLine().error).toMatchObject({ message: "bad" });
  });

  it("cuts a message, a stack and a chain of causes that are too long", async () => {
    let error = new Error("x".repeat(100_000));
    for (let index = 0; index < 50; index++) {
      error = new Error("y".repeat(100_000), { cause: error });
    }
    await get(throwing(error), "/boom");
    onlyLine();
    expect((printed[0].args[0] as string).length).toBeLessThan(40_000);
  });

  it("does not log an error that is the caller's", async () => {
    expect((await get(throwing(new HttpError(404, "none")), "/boom")).status).toBe(404);
    expect(printed).toEqual([]);
  });

  it("logs work given to waitUntil() that failed", async () => {
    const app = micro({ environment: "production" }).get("/", (_, ctx) => {
      ctx.waitUntil(Promise.reject(new Error("late")));
      return "ok";
    });
    await get(app, "/");
    await new Promise((resolve) => setImmediate(resolve));
    expect(onlyLine()).toMatchObject({
      message: "A waitUntil() promise failed",
      error: { message: "late" },
    });
  });
});

describe("an unexpected error in development", () => {
  it("is text and the error itself, and a path is not read as a format", async () => {
    const error = new Error("no");
    const app = micro({ environment: "development" }).use(() => {
      throw error;
    });
    await get(app, "/a%s%25%o?token=s3cret");
    expect(printed).toEqual([
      { level: "error", args: ["[expressots] Unhandled error in GET /a%%s%%25%%o", error] },
    ]);
  });

  it("is still logged, and answered, when the console cannot print it", async () => {
    (console.error as jest.Mock).mockImplementation((...args: Array<unknown>) => {
      if (args.length > 1) throw new Error("cannot inspect");
      printed.push({ level: "error", args });
    });
    expect((await get(throwing(hostile(), "development"), "/boom")).status).toBe(500);
    expect(printed[0].args).toEqual(["[expressots] Unhandled error in GET /boom"]);
  });
});

describe("a path in a log", () => {
  it.each([
    ["line breaks", "/a\r\n{}\u2028\u2029\u0085"],
    ["terminal escapes", "/\x1b[2J\x9b31m\x07\x7f"],
    ["text direction", "/\u202egnp.exe\u2066"],
    ["half a character", "/\ud800"],
  ])("has no %s", (_, path) => {
    const fields = requestFields("GET", path);
    // eslint-disable-next-line no-control-regex -- what must not be there
    expect(fields.path).not.toMatch(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/);
    log("production", "warn", fields.path, fields);
    expect(onlyLine()).toMatchObject({ level: "warn", severity: "WARNING" });
  });

  it("is cut when it is very long", () => {
    expect(requestFields("GET", `/${"a".repeat(100_000)}`).path).toHaveLength(1025);
  });
});

describe("requestLog()", () => {
  const app = (environment: string, options = {}) =>
    micro({ environment })
      .use(requestLog(options), secureHeaders())
      .use("/admin", () => new Response(null, { status: 401 }))
      .use("/busy", () => new Response(null, { status: 429 }))
      .get("/ok", () => ({ ok: true }))
      .post("/made", () => new Response("x", { status: 201 }))
      .get("/boom", () => {
        throw new Error("no");
      });

  it.each([
    ["GET", "/ok", 200],
    ["HEAD", "/ok", 200],
    ["OPTIONS", "/ok", 200],
    ["POST", "/made", 201],
    ["GET", "/none", 404],
    ["GET", "/admin/x", 401],
    ["GET", "/busy", 429],
    ["GET", "/boom", 500],
  ])("first in the list, logs %s %s as %i", async (method, path, status) => {
    const answer = await get(app("production"), `${path}?token=s3cret`, { method });
    expect(answer.status).toBe(status);
    // It wraps what is after it, and changes nothing about it.
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    expect(JSON.stringify(printed)).not.toContain("s3cret");
    const access = printed.filter(({ level }) => level === "info");
    printed = access;
    const line = onlyLine();
    expect(line).toEqual({
      time: expect.any(String),
      level: "info",
      severity: "INFO",
      message: `${method} ${path} ${status}`,
      method,
      path,
      statusCode: status,
      durationMs: expect.any(Number),
    });
  });

  it("is a short line in development", async () => {
    await get(app("development"), "/ok?token=s3cret");
    expect(printed).toHaveLength(1);
    expect(printed[0].args).toEqual([expect.stringMatching(/^GET \/ok 200 [\d.]+ ms$/)]);
  });

  it("follows NODE_ENV when the application names no environment", async () => {
    const saved = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      await get(micro().use(requestLog()), "/none");
    } finally {
      process.env.NODE_ENV = saved;
    }
    expect(onlyLine()).toMatchObject({ statusCode: 404 });
  });

  it("cannot be made to print a second line", async () => {
    for (const environment of ["production", "development"]) {
      printed = [];
      await get(app(environment), "/%0A%1B[2J\u0085\u202e\n/x");
      expect(printed).toHaveLength(1);
      // eslint-disable-next-line no-control-regex -- what must not be there
      expect(printed[0].args[0]).not.toMatch(/[\x00-\x1f\x7f-\x9f\u2028-\u202e]/);
    }
  });

  it("is off unless listed", async () => {
    await get(micro({ environment: "production" }), "/none");
    expect(printed).toEqual([]);
  });

  it.each([
    [{ clientAddress: "no" }, "Give false to leave"],
    [{ headers: true }, "There is no such option. Use clientAddress."],
  ])("refuses %p with EXP4006", (options, fix) => {
    const refused = (): unknown => requestLog(options as object);
    expect(refused).toThrow(fix);
    expect(refused).toThrow("EXP4006");
  });
});

describe("environmentOf()", () => {
  const saved = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = saved;
  });

  it.each([
    [undefined, "production"],
    ["", "production"],
    ["production", "production"],
    ["development", "development"],
    ["test", "test"],
    ["staging", "staging"],
  ])("with NODE_ENV %p is %s, unless the application names one", (value, expected) => {
    if (value === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = value;
    expect(environmentOf()).toBe(expected);
    expect(environmentOf("")).toBe(expected);
    for (const named of ["production", "development", "test", "prod"])
      expect(environmentOf(named)).toBe(named);
  });
});
