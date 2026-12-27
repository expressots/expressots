// One environment rule for micro and createApp(), on every runtime, and what
// an application says under it.

import { environmentOf } from "@expressots/micro";
import {
  POST,
  controller,
  createApp,
  createModule,
  provideSingleton,
} from "./index";

const SECRET = "postgres://admin:hunter2@db.internal:5432/orders";

@provideSingleton()
class Database {
  bootstrap(): void {
    throw new Error(`cannot connect to ${SECRET}`);
  }
}

type Runtime = "node" | "lambda" | "worker";
const saved = { ...process.env };
const navigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

/** Look like a runtime: a Worker has `process` too, under nodejs_compat. */
function runOn(runtime: Runtime, nodeEnv?: string): void {
  if (nodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = nodeEnv;
  if (runtime === "lambda") process.env.AWS_LAMBDA_FUNCTION_NAME = "orders";
  else delete process.env.AWS_LAMBDA_FUNCTION_NAME;
  Object.defineProperty(globalThis, "navigator", {
    value: {
      userAgent: runtime === "worker" ? "Cloudflare-Workers" : "Node.js/22",
    },
    configurable: true,
  });
}

afterEach(() => {
  for (const name of ["NODE_ENV", "AWS_LAMBDA_FUNCTION_NAME"]) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  if (navigator) Object.defineProperty(globalThis, "navigator", navigator);
  else delete (globalThis as { navigator?: unknown }).navigator;
});

/** NODE_ENV, and what the environment then is. */
const VALUES: Array<[string | undefined, string]> = [
  [undefined, "production"],
  ["", "production"],
  ["production", "production"],
  ["development", "development"],
  ["test", "test"],
  ["staging", "staging"],
];

describe("the environment", () => {
  it.each(
    (["node", "lambda", "worker"] as const).flatMap((runtime) =>
      VALUES.map(([value, expected]) => [runtime, value, expected] as const),
    ),
  )("on %s with NODE_ENV %p is %s", (runtime, value, expected) => {
    runOn(runtime, value);
    expect(environmentOf()).toBe(expected);
    expect(environmentOf("test")).toBe("test");
  });
});

@controller("/orders")
class OrderController {
  @POST("/")
  create(): void {
    throw new Error(SECRET);
  }
}

@provideSingleton()
class Nobody {
  authenticate(): undefined {
    return undefined;
  }
}

describe("createApp()", () => {
  /** What an application tells: the caller, the log, and whoever starts it. */
  async function tells(environment?: string) {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const app = createApp(createModule([OrderController]), {
        environment,
        authenticate: Nobody,
      });
      const response = await app.handler(
        new Request("https://api.test/orders", { method: "POST" }),
      );
      expect(response.status).toBe(500);
      return {
        text: (await response.text()).includes(SECRET),
        json: String(error.mock.calls[0]?.[0]).startsWith("{"),
        warning: warn.mock.calls.length > 0,
      };
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  }

  const under = (name: string) => ({
    text: name === "development" || name === "test",
    json: name === "production",
    warning: name !== "production",
  });

  it.each(VALUES)(
    "with NODE_ENV %p tells what %s does, unless `environment` names another",
    async (value, expected) => {
      runOn("node", value);
      const told = await tells();
      expect(told).toMatchObject({
        text: under(expected).text,
        warning: under(expected).warning,
      });
      // An error whose text was sent is not logged.
      if (!told.text) expect(told.json).toBe(under(expected).json);
      for (const name of ["production", "development", "test", "staging"])
        expect((await tells(name)).text).toBe(under(name).text);
    },
  );
});

describe("an application that did not start", () => {
  const answer = async (environment?: string): Promise<string> => {
    const errors = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const app = createApp(createModule([Database], { name: "Root" }), {
        environment,
      });
      const response = await app.handler(new Request("https://api.test/"));
      expect(response.status).toBe(503);
      // The log has it, wherever the answer does not.
      expect(errors.mock.calls[0].map(String).join()).toContain(SECRET);
      return await response.text();
    } finally {
      errors.mockRestore();
    }
  };

  it.each<[Runtime, string | undefined, string | undefined]>([
    ["lambda", undefined, undefined],
    ["worker", undefined, undefined],
    ["node", undefined, undefined],
    ["node", "staging", undefined],
    ["node", "test", undefined],
    ["node", "development", "production"],
  ])(
    "on %s with NODE_ENV %p and environment %p does not say why",
    async (runtime, value, environment) => {
      runOn(runtime, value);
      const body = await answer(environment);
      expect(body).not.toContain("hunter2");
      expect(JSON.parse(body)).toMatchObject({
        detail: "The application did not start. The error is in its log.",
        errorCode: "EXP4003",
      });
    },
  );

  it.each<[Runtime, string | undefined, string | undefined]>([
    ["node", "development", undefined],
    ["lambda", "development", undefined],
    ["worker", undefined, "development"],
  ])(
    "on %s with NODE_ENV %p and environment %p says why",
    async (runtime, value, environment) => {
      runOn(runtime, value);
      expect(JSON.parse(await answer(environment)).detail).toBe(
        `The application did not start: cannot connect to ${SECRET}`,
      );
    },
  );
});
