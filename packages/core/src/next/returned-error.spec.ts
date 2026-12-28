// An error that is returned is sent as a normal answer, so the compiler refuses
// it, and nothing else: in standard and in legacy mode alike. Each
// `@ts-expect-error` below must meet an error, or this file does not compile.

/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  AppError,
  GET,
  controller,
  createApp,
  createModule,
  defineController,
  type Token,
} from "./index";

const either = Math.random() < 0.5;
type U = { id: number };
class NotFound extends AppError {
  constructor() {
    super("no", 404);
  }
}

@controller("/x")
export class Returned {
  // @ts-expect-error this returns an error
  @GET("/1") a() {
    return new AppError("no", 404);
  }
  // @ts-expect-error this returns an error
  @GET("/2") async b() {
    return either ? { id: 1 } : new NotFound();
  }
  // @ts-expect-error this returns an error
  @GET("/3") c(): U | Error {
    return { id: 1 };
  }
  // @ts-expect-error this returns an error
  @GET("/4") d(): Promise<U> | AppError {
    return new AppError("x");
  }
}
export const ReturnedData = defineController("/d", {
  routes: (route) => ({
    // @ts-expect-error this returns an error
    a: route.GET("/", {}, () => new AppError("no", 404)),
    // @ts-expect-error this returns an error
    b: route.GET("/", {}, async () => (either ? { id: 1 } : new NotFound())),
    // @ts-expect-error this returns an error
    c: route.GET("/", {}, () => {
      if (either) return new TypeError("x");
      return "x";
    }),
  }),
});

/** What must stay clean. It has a name and a message, and is no error. */
class Contact {
  name = "a";
  message = "b";
}
abstract class Base<T, E extends object> {
  abstract one(): T;
  @GET("/t") t(): T {
    return this.one();
  }
  @GET("/pt") async pt(): Promise<T> {
    return this.one();
  }
  @GET("/ts") ts(): T[] {
    return [];
  }
  @GET("/tu") tu(): T | undefined {
    return undefined;
  }
  @GET("/tup") async tup(): Promise<T | undefined> {
    return undefined;
  }
  @GET("/e") e(): E {
    return {} as E;
  }
  @GET("/ep") async ep(): Promise<E | null> {
    return null;
  }
  @GET("/th") th(): this {
    return this;
  }
  @GET("/part") part(): Partial<T> {
    return {};
  }
  @GET("/page") page(): { items: T[]; at: T } {
    return { items: [], at: this.one() };
  }
  @GET("/g") g<V>(): V {
    return undefined as V;
  }
}
@controller("/x")
export class Fine extends Base<Contact, Contact> {
  one() {
    return new Contact();
  }
  @GET("/0") any(): any {
    return 1;
  }
  @GET("/00") async pany(): Promise<any> {
    return 1;
  }
  @GET("/1") unknown(): unknown {
    return 1;
  }
  @GET("/2") async punk(): Promise<unknown> {
    return 1;
  }
  @GET("/3") res() {
    return new Response();
  }
  @GET("/4") none() {}
  @GET("/5") async pnone() {}
  @GET("/6") contact() {
    return new Contact();
  }
  @GET("/7") un() {
    return either ? new Contact() : either ? new Response() : undefined;
  }
  @GET("/8") nev(): never {
    throw new Error("x");
  }
  @GET("/9") async pnev(): Promise<never> {
    throw new Error("x");
  }
  @GET("/10") obj(): object {
    return {};
  }
  @GET("/11") emp(): object | string {
    return {};
  }
  @GET("/12") like(): PromiseLike<number> {
    return Promise.resolve(1);
  }
  @GET("/13") nested(): { ok: true } | { ok: false; error: Error } {
    return { ok: true };
  }

  @GET("/15") rec(): Record<string, any> {
    return {};
  }
  @GET("/16") recu(): Record<string, unknown> {
    return {};
  }
  @GET("/17") gen(): any[] | null {
    return [];
  }
}
// A factory for any entity: T and E are open here.
export const crud = <T, E extends { id: number }>(
  repo: Token<{
    all(): T[];
    one(): T;
    maybe(): Promise<T | undefined>;
    e(): E | null;
    e2(): E;
  }>,
  h: () => T,
  v: any,
) =>
  defineController("/d", {
    deps: { repo },
    routes: (route) => ({
      all: route.GET("/", {}, (_, { repo }) => repo.all()),
      one: route.GET("/1", {}, (_, { repo }) => repo.one()),
      maybe: route.GET("/2", {}, async (_, { repo }) => repo.maybe()),
      maybe2: route.GET("/2", {}, (_, { repo }) => repo.maybe()),
      e: route.GET("/3", {}, (_, { repo }) => repo.e()),
      e2: route.GET("/3", {}, (_, { repo }) => repo.e2()),
      e3: route.GET("/3/:id", {}, async ({ params }, { repo }) => {
        params.id.length;
        return repo.e2();
      }),
      h: route.GET("/4", {}, h),
      any: route.GET("/5", {}, () => v),
      none: route.GET("/5", {}, () => {}),
      nev: route.GET("/6", {}, () => {
        throw new Error("x");
      }),
      unk: route.GET("/6", {}, () => v as unknown),
      res: route.GET("/6", {}, () => (either ? new Response() : [1, "x"])),
      contact: route.GET("/6", {}, async () => new Contact()),
    }),
  });

describe("a returned error", () => {
  it("is refused, and every other result is let through", async () => {
    const app = createApp([createModule([Fine])]);
    const answer = await app.handler(new Request("http://localhost/x/6"));
    expect(await answer.json()).toEqual({ name: "a", message: "b" });
  });
});
