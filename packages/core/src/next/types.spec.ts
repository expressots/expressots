// The compiler checks a handler against its route's schemas. Each
// `@ts-expect-error` below must meet an error, or this file does not
// compile: in standard mode (jest.next-standard.config.ts) and in legacy
// mode (jest.config.ts) alike.

import { z } from "zod";
import { Controller, Get, Post, controller } from "./index";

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

describe("handler types", () => {
  it("compiles only where each handler fits its route", () => {
    expect(new Checked().right({ params: { id: 7 } })).toBe(7);
  });
});
