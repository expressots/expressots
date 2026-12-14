// The compiler checks a handler against its route's schemas. Each
// `@ts-expect-error` below must meet an error, or this file does not
// compile: in standard mode (jest.next-standard.config.ts) and in legacy
// mode (jest.config.ts) alike.

import { z } from "zod";
import {
  GET,
  POST,
  controller,
  defineController,
  defineRoles,
  requireAuth,
  requireRoles,
  type Principal,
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

export const typedRoles = [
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

describe("handler types", () => {
  it("compiles only where each handler fits its route", () => {
    expect(new Checked().right({ params: { id: 7 } })).toBe(7);
  });
});
