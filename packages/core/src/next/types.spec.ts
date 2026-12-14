// The compiler checks a handler against its route's schemas. Each
// `@ts-expect-error` below must meet an error, or this file does not
// compile: in standard mode (jest.next-standard.config.ts) and in legacy
// mode (jest.config.ts) alike.

import { z } from "zod";
import {
  Controller,
  Get,
  Post,
  RequireAuth,
  RequireRoles,
  controller,
  defineRoles,
  type Principal,
} from "./index";

type Account = { name: string };
const Roles = defineRoles(["admin", "editor"] as const);

const Params = z.object({ id: z.coerce.number() });
const Body = z.object({ name: z.string() });

@Controller("/checked")
export class Checked {
  @Get("/:id", { params: Params })
  right({ params }: { params: { id: number } }): number {
    return params.id;
  }

  // @ts-expect-error the schema makes `id` a number, not a string
  @Get("/:id/wrong", { params: Params })
  wrongParam({ params }: { params: { id: string } }): string {
    return params.id;
  }

  // @ts-expect-error the schema makes `body` an object with a name
  @Post("/", { body: Body })
  wrongBody({ body }: { body: number }): number {
    return body;
  }
}

export const Data = controller("/data", {
  routes: (route) => ({
    right: route.get("/:id", { params: Params }, ({ params }) =>
      params.id.toFixed(0),
    ),
    wrong: route.get("/:id", { params: Params }, ({ params }) =>
      // @ts-expect-error `id` is a number: it has no toUpperCase()
      params.id.toUpperCase(),
    ),
  }),
});

// The RFC's four routes: only the one that reads the principal with no
// guard fails to compile.
@Controller("/guarded")
export class Guarded {
  @Get("/me", { guards: [RequireAuth<Account>()] })
  me({ principal }: { principal: Principal<Account> }): string {
    return principal.details.name;
  }

  @Get("/admin", { guards: [RequireRoles("admin")] })
  admin({ principal }: { principal: Principal }): boolean {
    // Synchronous: nothing here can be forgotten without `await`.
    const isAdmin: boolean = principal.hasRole("admin");
    return isAdmin;
  }

  @Get("/public", { public: true })
  open(): string {
    return "ok";
  }

  // @ts-expect-error no guard on this route, so the principal may be undefined
  @Get("/oops")
  oops({ principal }: { principal: Principal<Account> }): string {
    return principal.details.name;
  }
}

export const typedRoles = [
  Roles.require("admin", "editor"),
  // @ts-expect-error a role the application did not declare
  Roles.require("admni"),
];

export const DataGuarded = controller("/data-guarded", {
  routes: (route) => ({
    me: route.get(
      "/me",
      { guards: [RequireAuth<Account>()] },
      ({ principal }) => principal.details.name,
    ),
    oops: route.get(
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
