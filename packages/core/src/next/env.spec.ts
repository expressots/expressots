import { inspect } from "node:util";
import { z } from "zod";
import {
  FrameworkError,
  createApp,
  createModule,
  defineController,
  defineEnv,
  inject,
  provideSingleton,
  token,
  type StandardSchema,
} from "./index";

const SECRET = "hunter2-s3cr3t";
const URL_WITH_SECRET = `postgres//admin:${SECRET}@db.internal:5432/orders`;

/** What defineEnv() throws. */
function refused(schema: StandardSchema, source?: object): FrameworkError {
  try {
    defineEnv(schema, source);
  } catch (error) {
    expect(error).toBeInstanceOf(FrameworkError);
    expect((error as FrameworkError).code).toBe("EXP4008");
    return error as FrameworkError;
  }
  throw new Error("defineEnv() accepted the environment");
}

/** `cause`, which ES2021's Error type does not have. */
const causeOf = (error: Error): unknown => (error as { cause?: unknown }).cause;

/** Everything an error can print, as a log, a tool or a person gets it. */
function printed(error: FrameworkError): string {
  const written: Array<string> = [];
  const write = jest
    .spyOn(console, "error")
    .mockImplementation((...args) => void written.push(inspect(args[0])));
  console.error(error);
  write.mockRestore();
  return [
    ...written,
    error.message,
    error.stack,
    error.details.why,
    error.details.fix,
    String(causeOf(error)),
    JSON.stringify(error),
    inspect(error, { showHidden: true, depth: null }),
  ].join("\n");
}

/** A schema that answers as the test says, for what zod does not do. */
const answering = (validate: () => unknown): StandardSchema =>
  ({
    "~standard": { version: 1, vendor: "test", validate },
  }) as StandardSchema;

const Port = z.coerce.number().int().min(1).max(65535).default(3000);

describe("defineEnv()", () => {
  it("returns the schema's output, typed, with only what it declares", () => {
    const env = defineEnv(
      z.object({ PORT: Port, DEBUG: z.stringbool().optional() }),
      { PORT: "8080", DEBUG: "true", OTHER: "x" },
    );
    const port: number = env.PORT;
    // @ts-expect-error the schema makes PORT a number, not a string
    const wrong: string = env.PORT;
    // @ts-expect-error the schema declares no OTHER
    const other: unknown = env.OTHER;
    expect([port, wrong, other]).toEqual([8080, 8080, undefined]);
    expect(env).toEqual({ PORT: 8080, DEBUG: true });
    expect(() => {
      // @ts-expect-error the environment is read-only
      env.PORT = 1;
    }).toThrow(TypeError);
  });

  it("does not compile with a plain object of schemas, and says what to pass", () => {
    // @ts-expect-error one schema, not an object of them
    const pass = (): unknown => defineEnv({ PORT: Port }, {});
    expect(pass).toThrow("Pass one synchronous schema, such as z.object(");
  });

  it("reads process.env by default, and leaves it as it was", () => {
    process.env.DEFINE_ENV_A = "a";
    process.env.DEFINE_ENV_B = "";
    try {
      const Schema = z.object({
        DEFINE_ENV_A: z.string(),
        DEFINE_ENV_B: z.string().default("b"),
      });
      const expected = { DEFINE_ENV_A: "a", DEFINE_ENV_B: "b" };
      expect(defineEnv(Schema)).toEqual(expected);
      expect(process.env.DEFINE_ENV_B).toBe("");
    } finally {
      delete process.env.DEFINE_ENV_A;
      delete process.env.DEFINE_ENV_B;
    }
  });

  it("works where there is no process, and says to pass the bindings", () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, "process")!;
    let withDefault: unknown;
    let error: unknown;
    Object.defineProperty(globalThis, "process", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    try {
      withDefault = defineEnv(z.object({ PORT: Port }));
      defineEnv(z.object({ API_KEY: z.string() }));
    } catch (thrown) {
      error = thrown;
    } finally {
      Object.defineProperty(globalThis, "process", saved);
    }
    expect(withDefault).toEqual({ PORT: 3000 });
    expect((error as FrameworkError).message).toContain("API_KEY is missing");
    expect((error as FrameworkError).details.fix).toContain(
      'import { env } from "cloudflare:workers"',
    );
  });

  it("names every variable at once, missing or wrong, and where to set it", () => {
    const error = refused(
      z.object({
        DATABASE_URL: z.url(),
        API_KEY: z.string().min(32),
        MODE: z.enum(["a", "b"]),
        PORT: Port,
      }),
      { API_KEY: "short", MODE: "c", PORT: "70000" },
    );
    expect(error.message.split("\n")[0]).toBe(
      "The environment is not valid: DATABASE_URL is missing; API_KEY is not valid (too_small); MODE is not valid (invalid_value); PORT is not valid (too_big).",
    );
    expect(error.details.requestedBy).toBe("defineEnv()");
    expect(error.details.fix).toMatch(
      /^Set DATABASE_URL, API_KEY, MODE, PORT .*\.env \(read by expressots dev and Bun; node needs --env-file-if-exists=\.env\), the platform's settings.*wrangler/,
    );
  });

  it("counts an empty variable as missing", () => {
    // Number("") is 0: without the rule, PORT= would listen on a random port.
    expect(defineEnv(z.object({ PORT: Port }), { PORT: "" })).toEqual({
      PORT: 3000,
    });
    expect(
      refused(z.object({ API_KEY: z.string() }), { API_KEY: "" }).message,
    ).toContain("API_KEY is missing");
    expect(
      defineEnv(z.object({ PREFIX: z.string().default("") }), { PREFIX: "" }),
    ).toEqual({ PREFIX: "" });
  });

  it("reports a rule over the whole schema, and a path given as objects", () => {
    const Either = z
      .object({ A: z.string().optional(), B: z.string().optional() })
      .refine(({ A, B }) => A ?? B, "one of them");
    const whole = refused(Either, {});
    expect(whole.message).toContain("the schema as a whole is not valid.");
    expect(whole.details.fix).toContain("z.strictObject()");
    // As valibot writes a path.
    expect(
      refused(
        answering(() => ({ issues: [{ message: "", path: [{ key: "A" }] }] })),
        { A: "1" },
      ).message,
    ).toContain("A is not valid.");
  });
});

describe("defineEnv() never shows a value", () => {
  const source = { DATABASE_URL: URL_WITH_SECRET, PORT: "3000" };
  const field = (schema: z.ZodType): StandardSchema =>
    z.object({ DATABASE_URL: schema });

  it.each<[string, StandardSchema]>([
    ["a wrong type", field(z.coerce.number())],
    ["a wrong format", field(z.url())],
    ["an enum", field(z.enum(["a", "b"]))],
    ["a literal", field(z.literal("a"))],
    [
      "a custom message",
      field(z.url({ error: (issue) => `not a URL: ${issue.input}` })),
    ],
    [
      "a custom issue, with the value in its path and parameters",
      field(
        z.string().superRefine((value, context) => {
          context.addIssue({
            code: "custom",
            message: value,
            path: [value],
            params: { value },
            input: value,
          });
        }),
      ),
    ],
    [
      "an issue whose code is the value",
      answering(() => ({
        issues: [
          {
            message: URL_WITH_SECRET,
            code: URL_WITH_SECRET,
            path: ["DATABASE_URL", URL_WITH_SECRET],
          },
        ],
      })),
    ],
  ])("in %s", (_, schema) => {
    const error = refused(schema, source);
    expect(error.message).toContain("DATABASE_URL is not valid");
    expect(printed(error)).not.toContain(SECRET);
    expect(causeOf(error)).toBeUndefined();
  });

  it.each<[string, StandardSchema]>([
    ["an asynchronous check", field(z.string().refine(async () => false))],
    [
      "a transform that throws, which zod turns into a rejection",
      field(z.string().transform((value) => JSON.parse(value))),
    ],
    [
      "a schema that throws",
      answering(() => {
        throw new Error(URL_WITH_SECRET);
      }),
    ],
    [
      "a schema that rejects",
      answering(() => Promise.reject(new Error(URL_WITH_SECRET))),
    ],
  ])("in %s, and says how to fix it", async (_, schema) => {
    const unhandled: Array<unknown> = [];
    const listen = (reason: unknown): void => void unhandled.push(reason);
    process.on("unhandledRejection", listen);
    try {
      const error = refused(schema, source);
      expect(error.details.why).toContain("asynchronous or threw");
      expect(error.details.fix).toContain("synchronous schema");
      expect(printed(error)).not.toContain(SECRET);
      expect(causeOf(error)).toBeUndefined();
      // Node reports an unhandled rejection after the microtasks.
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listen);
    }
  });
});

describe("the environment as a provider", () => {
  it("is injected by its token, and replaced with overrides", async () => {
    const env = defineEnv(z.object({ REGION: z.string() }), { REGION: "eu" });
    const ENV = token<typeof env>("ENV");

    @provideSingleton()
    class Region {
      private readonly env = inject(ENV);
      name(): string {
        return this.env.REGION;
      }
    }
    const Regions = defineController("/region", {
      deps: { region: Region },
      routes: (route) => ({
        get: route.GET("/", {}, (_, { region }) => region.name()),
      }),
    });
    const root = createModule([Regions, { provide: ENV, useValue: env }]);
    const answer = async (app: ReturnType<typeof createApp>): Promise<string> =>
      (await app.handler(new Request("https://api.test/region"))).text();

    expect(await answer(createApp(root))).toBe("eu");
    expect(
      await answer(
        createApp(root, {
          overrides: [{ provide: ENV, useValue: { REGION: "us" } }],
        }),
      ),
    ).toBe("us");
  });
});
