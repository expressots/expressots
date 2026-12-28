// The compiler checks a handler against its route's schemas. Each
// `@ts-expect-error` below must meet an error, or this file does not
// compile: in standard mode (jest.next-standard.config.ts) and in legacy
// mode (jest.config.ts) alike.

import { z } from "zod";
import {
  DELETE,
  GET,
  PATCH,
  POST,
  PUT,
  controller,
  createApp,
  createModule,
  defineController,
  defineRoles,
  on,
  requireAuth,
  requireRoles,
  token,
  type Authenticator,
  type Guard,
  type Identity,
  type Input,
  type Interceptor,
  type ModuleRecord,
  type Principal,
  type RouteOptions,
} from "./index";

type Account = { name: string };
const Roles = defineRoles(["admin", "editor"] as const);

const Params = z.object({ id: z.coerce.number() });
const Body = z.object({ name: z.string() });

@controller("/checked")
export class Checked {
  @GET("/:id", { params: Params })
  right({ params }: { params: { id: number } }): number {
    return params.id;
  }

  // @ts-expect-error the schema makes `id` a number, not a string
  @GET("/:id/wrong", { params: Params })
  wrongParam({ params }: { params: { id: string } }): string {
    return params.id;
  }

  // @ts-expect-error the schema makes `body` an object with a name
  @POST("/", { body: Body })
  wrongBody({ body }: { body: number }): number {
    return body;
  }
}

export const Data = defineController("/data", {
  routes: (route) => ({
    right: route.GET("/:id", { params: Params }, ({ params }) =>
      params.id.toFixed(0),
    ),
    wrong: route.GET("/:id", { params: Params }, ({ params }) =>
      // @ts-expect-error `id` is a number: it has no toUpperCase()
      params.id.toUpperCase(),
    ),
  }),
});

// The RFC's four routes: only the one that reads the principal with no
// guard fails to compile.
@controller("/guarded")
export class Guarded {
  @GET("/me", { guards: [requireAuth<Account>()] })
  me({ principal }: { principal: Principal<Account> }): string {
    return principal.details.name;
  }

  @GET("/admin", { guards: [requireRoles("admin")] })
  admin({ principal }: { principal: Principal }): boolean {
    // Synchronous: nothing here can be forgotten without `await`.
    const isAdmin: boolean = principal.isInRole("admin");
    return isAdmin;
  }

  @GET("/public", { public: true })
  open(): string {
    return "ok";
  }

  // @ts-expect-error no guard on this route, so the principal may be undefined
  @GET("/oops")
  oops({ principal }: { principal: Principal<Account> }): string {
    return principal.details.name;
  }
}

export const typedRoles = () => [
  Roles.require("admin", "editor"),
  // @ts-expect-error a role the application did not declare
  Roles.require("admni"),
];

export const DataGuarded = defineController("/data-guarded", {
  routes: (route) => ({
    me: route.GET(
      "/me",
      { guards: [requireAuth<Account>()] },
      ({ principal }) => principal.details.name,
    ),
    oops: route.GET(
      "/oops",
      {},
      ({ principal }) =>
        // @ts-expect-error no guard: the principal may be undefined
        principal.details,
    ),
  }),
});

// What has a `then` is awaited, so its type is enough: no Promise of this realm
// is needed. An ORM's query is such a value.
type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
const same = <A, B>(_: Same<A, B>): void => undefined;
declare const later: <T>(value: T) => PromiseLike<T>;

export class LaterAuth implements Authenticator<Account> {
  authenticate(): PromiseLike<Identity<Account> | undefined> {
    return later({ details: { name: "Ada" } });
  }
}
export class WrongAuth implements Authenticator<Account> {
  // @ts-expect-error what it settles with is still checked
  authenticate(): PromiseLike<string> {
    return later("Ada");
  }
}
export const laterGuard: Guard<Account> = {
  name: "later",
  check: ({ principal }) => later(principal?.details.name === "Ada"),
};
export class LaterInterceptor implements Interceptor {
  intercept(_: unknown, next: () => Promise<unknown>): PromiseLike<unknown> {
    return next();
  }
}

@controller("/later", { interceptors: [LaterInterceptor] })
export class Later {
  @GET("/", { guards: [laterGuard] })
  find({ principal }: { principal: Principal<Account> }): PromiseLike<string> {
    return later(principal.details.name);
  }
}

export const DataLater = defineController("/data-later", {
  routes: (route) => ({
    guarded: route.GET("/", { guards: [laterGuard] }, ({ principal }) => {
      same<typeof principal, Principal<Account>>(true);
      return later(principal.details.name);
    }),
    open: route.POST("/", { body: Body }, ({ principal, body }) => {
      same<typeof principal, Principal | undefined>(true);
      same<typeof body, { name: string }>(true);
      // @ts-expect-error and `same` tells types apart
      same<typeof body, { name: number }>(true);
    }),
  }),
});

// A name no option has does not compile, in the four places that take options.
const held = { public: true, guard: [requireAuth()] };
const heldAlone = { guard: [requireAuth()] };
const either = Math.random() < 0.5;

@controller("/misspelled")
export class Misspelled {
  // @ts-expect-error `guard` for `guards`, alone
  @DELETE("/alone", { guard: [Roles.require("admin")] })
  alone(): void {}

  // @ts-expect-error `guard` for `guards`, beside an option there is
  @DELETE("/beside", { status: 200, guard: [Roles.require("admin")] })
  beside(): void {}

  // @ts-expect-error `any` does not hide it
  @PUT("/any", { status: 200, guard: [] as any }) // eslint-disable-line @typescript-eslint/no-explicit-any
  any(): void {}

  // @ts-expect-error `maxBody` for `maxBodySize`, beside a spread
  @POST("/spread", { ...{ status: 200 }, maxBody: 1 })
  spread(): void {}

  // One error, at the name: the handler keeps the types of what is right.
  @POST("/typed", {
    body: Body,
    guards: [requireAuth<Account>()],
    // @ts-expect-error `maxBody` for `maxBodySize`
    maxBody: 1,
  })
  typed(input: { body: { name: string }; principal: Principal<Account> }) {
    return [input.body.name, input.principal.details.name];
  }

  // @ts-expect-error the const holds `guard`
  @PATCH("/held", held)
  held(): void {}

  // @ts-expect-error the const holds nothing else
  @GET("/held-alone", heldAlone)
  heldAlone(): void {}

  // @ts-expect-error one of the two holds `guard`
  @GET("/either", either ? held : { status: 200 })
  either(): void {}
}

export const DataMisspelled = defineController("/data-misspelled", {
  routes: (route) => ({
    // @ts-expect-error `guard` for `guards`
    literal: route.DELETE("/", { status: 200, guard: [] }, () => null),
    // @ts-expect-error the const holds `guard`
    held: route.DELETE("/held", held, () => null),
  }),
});

// @ts-expect-error `guard` for `guards`
export const controllerOption = controller("/", { guard: [requireAuth()] });

export const appOption = (): unknown =>
  // @ts-expect-error `guard` for `guards`
  createApp([], { prefix: "/api", guard: [requireAuth()] });

// Options kept in a const, spread in or chosen type the handler as those
// written in place do.
const kept = { params: Params, guards: [requireAuth<Account>()] };
const plain: RouteOptions = { status: 200 };

@controller("/kept")
export class Kept {
  @GET("/:id", kept)
  held(input: { params: { id: number }; principal: Principal<Account> }) {
    return [input.params.id, input.principal.details.name];
  }

  @PUT("/:id", { ...kept, body: Body, status: 201 })
  spread(input: {
    params: { id: number };
    body: { name: string };
    principal: Principal<Account>;
  }) {
    return [input.params.id, input.body.name, input.principal.details.name];
  }

  @GET("/plain", plain)
  plain(): void {}

  @GET("/either", either ? kept : { status: 200 })
  either(): void {}

  // @ts-expect-error the const's schema makes `id` a number
  @GET("/:id/wrong", kept)
  wrong({ params }: { params: { id: string } }): string {
    return params.id;
  }
}

export const DataKept = defineController("/data-kept", {
  routes: (route) => ({
    held: route.GET("/:id", kept, ({ params, principal }) => [
      params.id.toFixed(0),
      principal.details.name,
    ]),
    spread: route.PUT(
      "/:id",
      { ...kept, body: Body, query: Params, headers: Body },
      ({ params, body, query, headers, principal }) => [
        params.id.toFixed(0),
        body.name.trim(),
        query.id.toFixed(0),
        headers.name.trim(),
        principal.details.name,
      ],
    ),
  }),
});

// Input<typeof options> states the handler's type once: the const's schemas
// and guards type params, query, body, headers and principal.
const Add = {
  params: z.object({ topic: z.string() }),
  query: z.object({ page: z.coerce.number() }),
  body: Body,
  headers: z.object({ "x-tag": z.string() }),
  status: 201,
  guards: [requireRoles<Account>("admin"), requireAuth<Account>()],
};
const Open = { params: Params, public: true };
const NoGuards = { guard: [requireAuth<Account>()], body: Body };
const OnlyWrong = { guard: [requireAuth<Account>()] };

@controller("/stated-once")
export class StatedOnce {
  @POST("/:topic", Add)
  add({ params, query, body, headers, principal }: Input<typeof Add>): {
    texts: Array<string>;
    page: number;
  } {
    // @ts-expect-error `topic` is a string, not `any`
    params.topic.toFixed();
    // @ts-expect-error the schema has no `title`
    void body.title;
    // @ts-expect-error `Account` has no `id`
    void principal.details.id;
    return {
      texts: [
        params.topic,
        body.name,
        headers["x-tag"],
        principal.details.name,
      ],
      page: query.page,
    };
  }

  @GET("/:id", Open)
  open({ params, principal }: Input<typeof Open>): string {
    // @ts-expect-error no guard here, so there may be no caller
    void principal.details;
    return params.id.toFixed(0);
  }

  // A route with more options than the const: its handler asks for less.
  @DELETE("/:id", { ...Open, public: false, guards: [requireAuth()] })
  remove({ params }: Input<typeof Open>): string {
    return params.id.toFixed(0);
  }

  // @ts-expect-error the handler states the type of another route
  @PUT("/:id", Open)
  other({ params }: Input<typeof Add>): string {
    return params.topic;
  }

  // @ts-expect-error `guard` for `guards`, reported at the route
  @PATCH("/", NoGuards)
  misspelt({ body }: Input<typeof NoGuards>): string {
    return body.name;
  }

  // @ts-expect-error nothing else in the const: reported here
  @GET("/", OnlyWrong)
  // @ts-expect-error and here
  alone({ request }: Input<typeof OnlyWrong>): string {
    return request.url;
  }
}

// createApp() lists modules. What a module lists belongs in createModule().
const NAME = token<string>("NAME");
export const lists = (): Array<unknown> => [
  createApp(createModule([Checked, Data])),
  createApp([createModule([Checked]), createModule([Data])]),
  // @ts-expect-error a controller
  createApp([createModule([Data]), Checked]),
  // @ts-expect-error a controller alone
  createApp(Checked),
  // @ts-expect-error a controller from defineController
  createApp([Data]),
  // @ts-expect-error that one alone
  createApp(Data),
  // @ts-expect-error a provider's object form
  createApp([{ provide: NAME, useValue: "x" }]),
  // @ts-expect-error a listener
  createApp([on(Date, {}, () => undefined)]),
  // @ts-expect-error a list in the list
  createApp([[createModule([Data])]]),
  // @ts-expect-error a name
  createApp(["Checked"]),
  // @ts-expect-error what an import may not have
  createApp([undefined]),
];

// `authenticate` takes a class, and checks what its authenticate() gives.
export const authenticated = (none: ModuleRecord): Array<unknown> => [
  createApp([none], {
    authenticate: class {
      authenticate(): undefined {}
    },
  }),
  // @ts-expect-error an arrow function
  createApp([none], { authenticate: () => undefined }),
  // @ts-expect-error an async function
  createApp([none], { authenticate: async () => undefined }),
  createApp([none], {
    // @ts-expect-error a function that takes the request and gives a caller
    authenticate: function (request: Request) {
      return { details: request.url };
    },
  }),
  createApp([none], {
    // @ts-expect-error a caller has `details`
    authenticate: class {
      authenticate = () => ({ name: "Ada" });
    },
  }),
  createApp([none], {
    // @ts-expect-error `true` says nothing about who is calling
    authenticate: class {
      authenticate = () => true;
    },
  }),
  // @ts-expect-error the class has no authenticate()
  createApp([none], { authenticate: class {} }),
];

describe("handler types", () => {
  it("compiles only where each handler fits its route", () => {
    expect(new Checked().right({ params: { id: 7 } })).toBe(7);
  });
});
