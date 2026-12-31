// Every failure of v5 names its fix. Each error code v5 can raise is caused
// here for real, as an application would, and its text is checked. The last
// test compares the codes in the source with the cases: a new code needs one.
// Runs in both decorator modes, as next.spec.ts does.

import { readdirSync, readFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { cors } from "@expressots/micro/middleware";
import { rateLimit, serve, toNodeHandler } from "@expressots/micro/node";
import { z } from "zod";
import {
  GET,
  POST,
  anyGuards,
  combineGuards,
  controller,
  cookie,
  createApp,
  createModule,
  defineController,
  defineEnv,
  defineRoles,
  inject,
  on,
  onEvent,
  provide,
  provideSingleton,
  requireAuth,
  requireRoles,
  token,
} from "./index";

/** In every environment variable, header, cookie and body below, and in no text. */
const SECRET = "s3cret-Zq81";
/** What stands in a text where the name of something was not known. */
const NAMELESS = /\(anonymous\)|undefined|\[object \w+\]/;

type Failure = Error & {
  code?: string;
  details?: { requestedBy?: string; why?: string; fix?: string };
};
type Check = "requestedBy" | "why" | "fix" | "names";

/** A mistake whose error the developer reads: at the start, or in the log. */
interface Mistake {
  code: string;
  mistake: string;
  /** Makes the mistake: throws, rejects, or gives what was logged. */
  make: () => unknown;
  /** What the text has to name. */
  names: ReadonlyArray<string>;
  /**
   * Known faults: what this text lacks today. Each runs as `it.failing`, so
   * it turns red once it is fixed. Then take it out of the list.
   */
  lacks?: ReadonlyArray<Check>;
  /** Words that hold "undefined" and mean the value, not a missing name. */
  means?: string;
}

/** A failure that answers a request. The caller reads it, so it holds no fix. */
interface Answer {
  code: string;
  failure: string;
  status: number;
  app: () => ReturnType<typeof createApp>;
  request?: [path: string, init?: RequestInit];
  /** What the answer has to name. */
  names?: ReadonlyArray<string>;
  /** What the answer must not tell its caller. */
  hides?: ReadonlyArray<string>;
  /** What the line in the log has to name, where there is one. */
  logs?: ReadonlyArray<string>;
  /** A known fault, as `lacks` above. */
  logLacksName?: boolean;
}

const API_KEY = token<string>("API_KEY");

class Accounts {
  authenticate(request: Request) {
    const id = request.headers.get("x-user");
    return id ? { details: { id }, roles: ["editor"] } : undefined;
  }
}

@controller("/users")
class UserController {
  @GET("/")
  list() {
    return [];
  }
}

@controller("/admin")
class AdminController {
  @GET("/", { guards: [requireAuth()] })
  read() {
    return "for a caller";
  }

  @GET("/audit", { guards: [requireRoles("superuser")] })
  audit() {
    return "for few";
  }
}

const start = (entries: Parameters<typeof createModule>[0], more?: object) =>
  createApp(
    [createModule(entries, { name: "ShopModule" })],
    more as Parameters<typeof createApp>[1],
  );

/** The application's answer, with a secret in all a caller can send. */
const call = (
  app: ReturnType<typeof createApp>,
  path: string,
  { headers, ...init }: RequestInit = {},
) =>
  app.handler(
    new Request(`https://shop.test${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${SECRET}`,
        cookie: `sid=${SECRET}`,
        ...(headers as Record<string, string>),
      },
    }),
  );

let logged: jest.SpyInstance;
beforeEach(() => {
  process.env.SHOP_SECRET = SECRET;
  logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  delete process.env.SHOP_SECRET;
  logged.mockRestore();
});

/** A controller whose one route has these options. */
const routeWith = (options: object) =>
  defineController("/orders", {
    name: "OrderController",
    routes: (route) => ({ create: route.POST("/", options, () => "made") }),
  });

/** A guard, as a class. */
class OpenHours {
  readonly name = "open hours";
  check() {
    return true;
  }
}

/** An event handler that a module lists by hand. */
const receipts = () => {
  class OrderPlaced {}
  @onEvent(OrderPlaced)
  class SendReceipt {
    handle() {}
  }
  return { provide: SendReceipt, useClass: SendReceipt };
};

const mistakes: ReadonlyArray<Mistake> = [
  {
    code: "EXP1001",
    mistake: "a token no module provides",
    make: () => {
      @provideSingleton()
      class Mailer {
        readonly key = inject(API_KEY);
      }
      return start([Mailer]);
    },
    names: ["Mailer", "API_KEY"],
  },
  {
    code: "EXP1001",
    mistake: "an abstract class no module binds",
    make: () => {
      abstract class Clock {
        abstract now(): number;
      }
      @provideSingleton()
      class Mailer {
        readonly clock = inject(Clock);
      }
      return start([Mailer]);
    },
    names: ["Mailer", "not abstract", "{ provide: Clock, useClass"],
  },
  {
    code: "EXP1007",
    mistake: "an instance as authenticate, not its class",
    make: () => start([AdminController], { authenticate: new Accounts() }),
    names: ["authenticate"],
  },
  {
    code: "EXP1003",
    mistake: "a singleton that injects what is made per request",
    make: () => {
      @provide()
      class Tenant {}
      @provideSingleton()
      class Reports {
        readonly tenant = inject(Tenant);
      }
      return start([Tenant, Reports]);
    },
    names: ["Reports", "Tenant"],
  },
  {
    code: "EXP1003",
    mistake: "an authenticator made per request",
    make: () => {
      @provide()
      class Sessions extends Accounts {}
      return start([AdminController], { authenticate: Sessions });
    },
    names: ["Sessions"],
  },
  {
    code: "EXP1003",
    mistake: "a guard that is made per request, listed per request",
    make: () => {
      const guard = {
        provide: OpenHours,
        useClass: OpenHours,
        scope: "request" as const,
      };
      return start([guard, routeWith({ guards: [OpenHours] })], {
        authenticate: Accounts,
      });
    },
    names: ["createApp()", "OpenHours", 'scope: "application"'],
  },
  {
    code: "EXP1004",
    mistake: "two providers that need each other",
    make: () => {
      @provideSingleton()
      class Orders {
        readonly stock: unknown = inject(Stock);
      }
      @provideSingleton()
      class Stock {
        readonly orders: unknown = inject(Orders);
      }
      return start([Orders, Stock]);
    },
    names: ["Orders", "Stock"],
  },
  {
    code: "EXP1005",
    mistake: "inject() outside of a constructor",
    make: () => inject(API_KEY),
    names: ["API_KEY"],
  },
  {
    code: "EXP1006",
    mistake: "one token provided twice",
    make: () =>
      start([
        { provide: API_KEY, useValue: SECRET },
        { provide: API_KEY, useValue: `${SECRET}-2` },
      ]),
    names: ["API_KEY", "ShopModule"],
  },
  {
    code: "EXP1007",
    mistake: "guards without an authenticator",
    make: () => start([AdminController]),
    names: ["GET /admin", "AdminController.read", "authenticate"],
  },
  {
    code: "EXP1008",
    mistake: "an event handler made per request",
    make: () => {
      class OrderPlaced {}
      @onEvent(OrderPlaced)
      @provide()
      class SendReceipt {
        handle() {}
      }
      return start([SendReceipt]);
    },
    names: ["SendReceipt"],
  },
  {
    code: "EXP1009",
    mistake: "two handlers for one route",
    make: () => {
      @controller("/users")
      class PeopleController {
        @GET("/")
        all() {
          return [];
        }
      }
      return start([UserController, PeopleController]);
    },
    names: ["GET /users", "UserController.list", "PeopleController.all"],
  },
  {
    code: "EXP1010",
    mistake: "a shared controller with a field that can change",
    make: () => {
      @controller("/cart")
      class CartController {
        readonly items = [SECRET];
        @GET("/")
        list() {
          return this.items;
        }
      }
      return start([CartController]);
    },
    names: ["CartController.items"],
  },
  {
    code: "EXP4001",
    mistake: "a port that is in use",
    make: async () => {
      const other = createServer();
      await new Promise<void>((resolve) => other.listen(0, resolve));
      const { port } = other.address() as AddressInfo;
      try {
        const server = await serve(start([UserController]), {
          port,
          studio: false,
          shutdown: false,
        });
        server.close();
      } finally {
        other.close();
      }
    },
    names: ["port ", "serve("],
  },
  {
    code: "EXP1008",
    mistake: "an event handler listed per request",
    make: () => start([{ ...receipts(), scope: "request" }]),
    names: ["SendReceipt", 'scope: "application"'],
  },
  {
    code: "EXP1016",
    mistake: "a provider with no way to make it, which something needs",
    make: () => {
      const RATES = token<object>("RATES");
      @provideSingleton()
      class Prices {
        readonly rates = inject(RATES);
      }
      return start([Prices, { provide: RATES, usevalue: {} } as never]);
    },
    names: ["Prices", "RATES", "useValue", "useFactory"],
  },
  {
    code: "EXP1016",
    mistake: "a factory that is undefined",
    make: () => {
      const RATES = token<object>("RATES");
      @provideSingleton()
      class Prices {
        readonly rates = inject(RATES);
      }
      return start([
        Prices,
        { provide: RATES, useFactory: undefined as never },
      ]);
    },
    names: ["Prices", "RATES", "useFactory"],
  },
  {
    code: "EXP4006",
    mistake: "a function among the guards",
    make: () => {
      const isOpen = () => true;
      return start([routeWith({ guards: [isOpen] })], {
        authenticate: Accounts,
      });
    },
    names: ["isOpen", "Pass an object or a class"],
  },
  {
    code: "EXP4006",
    mistake: "a provider whose class an import cycle left undefined",
    make: () => {
      const RATES = token<object>("RATES");
      @provideSingleton()
      class Prices {
        readonly rates = inject(RATES);
      }
      return start([Prices, { provide: RATES, useClass: undefined as never }]);
    },
    names: ["Prices", "RATES", "import"],
  },
  {
    code: "EXP4006",
    mistake: "a provider among the modules",
    make: () => {
      @provideSingleton()
      class Mailer {}
      return createApp([Mailer as never]);
    },
    names: ["createApp()", "Mailer"],
  },
  {
    code: "EXP4006",
    mistake: "a module among the entries of a module",
    make: () =>
      start([createModule([UserController], { name: "UserModule" }) as never]),
    names: ["ShopModule", "UserModule", "Modules go in createApp([...])"],
  },
  {
    code: "EXP4006",
    mistake: "a module an import cycle left undefined",
    make: () => createApp([undefined as never]),
    names: ["createApp()"],
  },
  {
    code: "EXP4006",
    mistake: "a misspelled option of createApp()",
    make: () => start([UserController], { interceptor: [] }),
    names: ["createApp()", '"interceptor"', "interceptors"],
  },
  {
    code: "EXP4006",
    mistake: "a misspelled option of a route",
    make: () => {
      @controller("/orders")
      class OrderController {
        @POST("/", { stauts: 201 } as object)
        create() {
          return "made";
        }
      }
      return start([OrderController]);
    },
    names: ["POST /orders", "OrderController.create", '"stauts"', "status"],
  },
  {
    code: "EXP4006",
    mistake: "a size limit that is no number",
    make: () => start([UserController], { maxBodySize: "1mb" }),
    names: ["maxBodySize", "this string"],
  },
  {
    code: "EXP4006",
    mistake: "a cookie's value in place of its name",
    make: () => cookie(`${SECRET}=`, "sid"),
    names: ["cookie()", "name"],
  },
  {
    code: "EXP4006",
    mistake: "an origin of cors() that no browser sends",
    make: () => cors({ origin: "https://shop.test/" }),
    names: ["cors({ origin })", 'Write "https://shop.test"'],
  },
  {
    code: "EXP4006",
    mistake: "a rateLimit() of no requests",
    make: () => rateLimit({ max: 0 }),
    names: ["rateLimit({ max })"],
  },
  {
    code: "EXP4006",
    mistake: "a trustProxy that trusts everyone",
    make: () =>
      serve(start([UserController]), {
        port: 0,
        studio: false,
        shutdown: false,
        trustProxy: true as never,
      }),
    names: ["serve({ trustProxy })"],
  },
  {
    code: "EXP4008",
    mistake: "variables that are missing or not valid",
    make: () =>
      defineEnv(z.object({ SHOP_SECRET: z.url(), SHOP_PORT: z.string() })),
    names: ["SHOP_SECRET", "SHOP_PORT"],
  },
  {
    code: "EXP4008",
    mistake: "a schema that throws",
    make: () =>
      defineEnv(
        z.object({
          SHOP_SECRET: z.string().transform((value) => new URL(value).href),
        }),
      ),
    names: ["defineEnv()"],
  },
  {
    code: "EXP4016",
    mistake: "an authenticator that gives a bare user",
    make: async () => {
      class Tokens {
        authenticate(request: Request) {
          return { id: 1, token: request.headers.get("authorization") };
        }
      }
      const app = start([AdminController], { authenticate: Tokens });
      expect((await call(app, "/admin")).status).toBe(500);
      return logged.mock.calls.flat().find((part) => part instanceof Error);
    },
    names: ["Tokens"],
    means: "or undefined",
  },
  // What an import cycle leaves undefined.
  {
    code: "EXP1001",
    mistake: "inject() of an import that is not loaded yet",
    make: () => {
      @provideSingleton()
      class Mailer {
        readonly key = inject(undefined as never);
      }
      return start([Mailer]);
    },
    names: ["Mailer", "not loaded yet"],
  },
  {
    code: "EXP4006",
    mistake: "a provider an import cycle left undefined",
    make: () => start([UserController, undefined as never]),
    names: ["ShopModule", "entry 2", "import each other"],
  },
  ...[
    "guards",
    "interceptors",
    "middleware",
    "body",
    "params",
    "query",
    "headers",
  ].map((name) => ({
    code: "EXP4006" as const,
    mistake: `${name} of a route, written but undefined`,
    make: () => start([routeWith({ [name]: undefined })]),
    names: ["POST /orders", name, "import each other"],
  })),
  ...["guards", "interceptors", "middleware"].map((name) => ({
    code: "EXP4006" as const,
    mistake: `${name} of createApp(), written but undefined`,
    make: () => start([UserController], { [name]: undefined }),
    names: ["createApp()", name, "import each other"],
  })),
  ...["guards", "interceptors"].map((name) => ({
    code: "EXP4006" as const,
    mistake: `a nameless object among the ${name} of a route`,
    // The application's own come first, and are not counted.
    make: () =>
      start([routeWith({ [name]: [{}] })], {
        authenticate: Accounts,
        [name]: [name === "guards" ? requireAuth() : { intercept: () => 1 }],
      }),
    names: ["POST /orders", "cannot take an entry."],
  })),
  // What would be left out without a word.
  {
    code: "EXP4006",
    mistake: "guards given to createModule()",
    make: () =>
      createModule([UserController], { guards: [requireAuth()] } as object),
    names: ['"guards"', "The options are name"],
  },
  {
    code: "EXP1009",
    mistake: "a route that an earlier one with a parameter hides",
    make: () => {
      @controller("/users")
      class PeopleController {
        @GET("/:id")
        find() {
          return "one";
        }
        @GET("/me")
        me() {
          return "me";
        }
      }
      return start([PeopleController]);
    },
    names: ["PeopleController.find", "PeopleController.me", "List /users/me"],
  },
  ...["guards", "interceptors", "middleware"].map((name) => ({
    code: "EXP4006" as const,
    mistake: `${name} that is no list`,
    make: () => start([routeWith({ [name]: requireAuth() })]),
    names: ["POST /orders", `Write ${name}: [`],
  })),
  ...["guards", "interceptors"].map((name) => ({
    code: "EXP4006" as const,
    mistake: `an entry of ${name} without its method`,
    make: () =>
      start([routeWith({ [name]: [{ name: "empty" }] })], {
        authenticate: Accounts,
      }),
    names: [name === "guards" ? "check()" : "intercept()"],
  })),
  ...[{}, z, { name: z.string() }].map((body, at) => ({
    code: "EXP4006" as const,
    mistake: `a body that is no schema (${at + 1})`,
    make: () => start([routeWith({ body })]),
    names: ["POST /orders", "Standard Schema"],
  })),
  // Role helpers and joined guards.
  ...[[], [["admin"]], [undefined]].map((roles, at) => ({
    code: "EXP4006" as const,
    mistake: `requireRoles() without a role's name (${at + 1})`,
    make: () => requireRoles(...(roles as never as Array<string>)),
    names: ["requireRoles("],
  })),
  {
    code: "EXP4006",
    mistake: "requireRoles that is not called",
    make: () =>
      start([routeWith({ guards: [requireRoles] })], {
        authenticate: Accounts,
      }),
    names: ["requireRoles("],
  },
  {
    code: "EXP4006",
    mistake: "a role defineRoles() does not have",
    make: () => defineRoles(["admin"]).require("admni" as never),
    names: ["admni", "admin"],
  },
  ...[[], [[requireAuth()]], [Accounts]].map((guards, at) => ({
    code: "EXP4006" as const,
    mistake: `anyGuards() of what is no guard (${at + 1})`,
    make: () => anyGuards(...(guards as Array<never>)),
    names: ["anyGuards("],
  })),
  {
    code: "EXP4006",
    mistake: "combineGuards() of a class",
    make: () => combineGuards(Accounts as never),
    names: ["combineGuards("],
  },
  // Decorators.
  {
    code: "EXP4006",
    mistake: "@controller without ()",
    make: () => {
      @(controller as never as ClassDecorator)
      class OrderController {}
      return OrderController;
    },
    names: ["@controller on OrderController", '@controller("/")'],
  },
  {
    code: "EXP4006",
    mistake: "@GET without ()",
    make: () => {
      class OrderController {
        @(GET as never as (...given: Array<unknown>) => void)
        list() {}
      }
      return OrderController;
    },
    names: ["@GET on list", '@GET("/")'],
  },
  {
    code: "EXP4006",
    mistake: "@GET() without a path",
    make: () => (GET as () => unknown)(),
    names: ["@GET()"],
  },
  // Events.
  {
    code: "EXP4006",
    mistake: "@onEvent() of nothing",
    make: () => {
      @((onEvent as never as () => ClassDecorator)())
      class SendReceipt {
        handle() {}
      }
      return SendReceipt;
    },
    names: ["@onEvent() on SendReceipt"],
  },
  {
    code: "EXP4006",
    mistake: "an event handler without handle()",
    make: () => {
      @(onEvent(Accounts) as ClassDecorator)
      class SendReceipt {}
      return SendReceipt;
    },
    names: ["SendReceipt", "handle("],
  },
  {
    code: "EXP4006",
    mistake: "on() of nothing",
    make: () => on(undefined as never, {}, () => undefined),
    names: ["on()"],
  },
  {
    code: "EXP4006",
    mistake: "on() without a handler",
    make: () => on(Accounts, {}, undefined as never),
    names: ["on(Accounts)"],
  },
  // serve() and toNodeHandler().
  ...(
    [
      ["no application", undefined, {}, "not there"],
      ["a promise", Promise.resolve(), {}, "Await it"],
      ["a module", createModule([]), {}, "createApp(AppModule)"],
      ["a number for options", () => new Response(), 3000, "{ port: 3000 }"],
      ["host", () => new Response(), { host: "::1" }, "mean hostname?"],
      ["port", () => new Response(), { port: "abc" }, "0 to 65535"],
      ["fallback", () => new Response(), { fallback: {} }, "Express"],
      [
        "a timeout as text",
        () => new Response(),
        { shutdown: { timeout: "10s" }, studio: false },
        "milliseconds",
      ],
    ] as Array<[string, unknown, unknown, string]>
  ).map(([mistake, app, options, says]) => ({
    code: "EXP4006" as const,
    mistake: `serve() given ${mistake}`,
    make: () => serve(app as never, options as never),
    names: ["serve(", says],
  })),
  {
    code: "EXP4006",
    mistake: "toNodeHandler() given no application",
    make: () => toNodeHandler(undefined as never),
    names: ["toNodeHandler()"],
  },
];

const answers: ReadonlyArray<Answer> = [
  {
    code: "EXP2002",
    failure: "a handler throws",
    status: 500,
    app: () => {
      @controller("/broken")
      class BrokenController {
        @GET("/")
        read() {
          throw new Error(`no connection to postgres://shop:${SECRET}@db`);
        }
      }
      return start([BrokenController], { environment: "production" });
    },
    request: ["/broken"],
    logs: ["GET /broken"],
  },
  {
    code: "EXP2003",
    failure: "no route matches",
    status: 404,
    app: () => start([UserController]),
    request: [`/orders?key=${SECRET}`],
    names: ["GET /orders"],
  },
  {
    code: "EXP2005",
    failure: "a guarded route without a caller",
    status: 401,
    app: () => start([AdminController], { authenticate: Accounts }),
    request: ["/admin"],
  },
  {
    code: "EXP2006",
    failure: "a caller without the role",
    status: 403,
    app: () => start([AdminController], { authenticate: Accounts }),
    request: ["/admin/audit", { headers: { "x-user": "7" } }],
    // The role is not the caller's to know.
    hides: ["superuser", "editor", "requireRoles"],
  },
  {
    code: "EXP3003",
    failure: "a body the schema refuses",
    status: 400,
    app: () => {
      @controller("/users")
      class SignUpController {
        @POST("/", { body: z.object({ age: z.number() }) })
        create() {
          return "made";
        }
      }
      return start([SignUpController]);
    },
    request: [
      "/users",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ age: SECRET, password: SECRET }),
      },
    ],
    names: ["age"],
  },
  {
    code: "EXP4003",
    failure: "bootstrap() failed",
    status: 503,
    app: () => {
      @provideSingleton()
      class Database {
        async bootstrap() {
          throw new Error(`no connection to postgres://shop:${SECRET}@db`);
        }
      }
      return start([Database, UserController], { environment: "production" });
    },
    request: ["/users"],
    logs: ["Database"],
  },
];

const failureOf = async ({ make }: Mistake): Promise<Failure> => {
  try {
    return (await make()) as Failure;
  } catch (error) {
    return error as Failure;
  }
};

const isText = (value: unknown, means = ""): boolean =>
  typeof value === "string" &&
  value.trim() !== "" &&
  !NAMELESS.test(value.replace(means, ""));

describe("the text of an unexpected error", () => {
  it.each([
    ["development", true],
    ["test", true],
    ["production", false],
    ["staging", false],
    ["prod", false],
    ["developments", false],
  ])(
    "in the environment %j is told to the caller: %s",
    async (environment, told) => {
      @controller("/broken")
      class BrokenController {
        @GET("/")
        read() {
          throw new Error("no connection to the database");
        }
      }
      const response = await call(
        start([BrokenController], { environment }),
        "/broken",
      );
      expect(response.status).toBe(500);
      expect((await response.text()).includes("no connection")).toBe(told);
    },
  );
});

describe("a mistake names its fix", () => {
  describe.each(mistakes)("$code: $mistake", (entry) => {
    const { code, names, lacks = [], means } = entry;
    const check = (what: Check) => (lacks.includes(what) ? it.failing : it);

    it("is a FrameworkError with its code, and repeats no secret", async () => {
      const failure = await failureOf(entry);
      expect(failure).toMatchObject({ name: "FrameworkError", code });
      expect(failure.message).toContain(`Code: ${code}`);
      expect(failure.message + JSON.stringify(failure.details)).not.toContain(
        SECRET,
      );
    });

    for (const part of ["requestedBy", "why", "fix"] as const)
      check(part)(`says ${part}`, async () => {
        const { message, details } = await failureOf(entry);
        expect(isText(details?.[part], means)).toBe(true);
        expect(message).toContain(details?.[part]);
      });

    check("names")("names what is concerned", async () => {
      const { message } = await failureOf(entry);
      for (const name of names) expect(message).toContain(name);
      expect(isText(message, means)).toBe(true);
    });
  });
});

describe("a failed request is answered with its code", () => {
  describe.each(answers)("$code: $failure", (entry) => {
    const { code, status, names = [], hides = [], logs, logLacksName } = entry;
    const answer = () => call(entry.app(), ...(entry.request ?? ["/"]));

    it("tells the caller what failed, and no secret", async () => {
      const response = await answer();
      const text = await response.text();
      const { errorCode, title, detail, type } = JSON.parse(text);
      expect([response.status, errorCode]).toEqual([status, code]);
      for (const part of [title, detail, type]) expect(isText(part)).toBe(true);
      for (const name of names) expect(text).toContain(name);
      for (const hidden of [SECRET, ...hides])
        expect(text).not.toContain(hidden);
    });

    if (logs)
      (logLacksName ? it.failing : it)(
        "tells the developer where, in the log",
        async () => {
          await answer();
          const line = JSON.parse(logged.mock.calls[0][0]).message;
          for (const name of logs) expect(line).toContain(name);
        },
      );
  });
});

it("starts once the fix of EXP1003 and EXP1008 is followed", () => {
  const scope = "application" as const;
  const guard = { provide: OpenHours, useClass: OpenHours, scope };
  expect(() =>
    start(
      [{ ...receipts(), scope }, guard, routeWith({ guards: [OpenHours] })],
      { authenticate: Accounts },
    ),
  ).not.toThrow();
});

it("has a case for every code in the source, and no other", () => {
  const roots = [__dirname, join(__dirname, "../../../micro/src")];
  const files = roots.flatMap((root) =>
    readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => /(?<!\.spec|\.d)\.ts$/.test(file))
      .map((file) => join(root, file)),
  );
  const raised = files.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/["'`](EXP\d{4})["'`]/g)].map(
      ([, code]) => code,
    ),
  );
  const tried = [...mistakes, ...answers].map(({ code }) => code);
  const sorted = (codes: Array<string>) => [...new Set(codes)].sort();
  expect(sorted(tried)).toEqual(sorted(raised));
});
