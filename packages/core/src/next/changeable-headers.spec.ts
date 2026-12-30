// What next() gives a middleware or an interceptor has headers that can be
// changed, also where the platform made them read-only. As the other specs
// here, it runs twice: with legacy and with standard decorators.

import type { Middleware } from "@expressots/micro";
import {
  GET,
  controller,
  createApp,
  createModule,
  type Interceptor,
} from "./index";

const LOGIN = "https://app.example.com/login";
const away = (): Response => Response.redirect(LOGIN, 303);

const stamp: Middleware = async (_request, _ctx, next) => {
  const response = await next();
  response.headers.append("x-seen", "middleware");
  return response;
};

/** Marks a Response, and leaves every other value as it is. */
const mark = (name: string): Interceptor => ({
  name,
  async intercept(_context, next) {
    const result = await next();
    if (result instanceof Response) result.headers.append("x-seen", name);
    return result;
  },
});
const redirects: Interceptor = { intercept: away };

let made: Response | undefined;
const box = { headers: new Map([["_", 1]]) };
let given: Array<unknown> = [];
const keeps: Interceptor = {
  async intercept(_context, next) {
    const result = await next();
    given.push(result);
    return result;
  },
};

@controller("/")
class Pages {
  @GET("/plain") plain(): Response {
    return away();
  }
  @GET("/own", { middleware: [stamp] }) own(): Response {
    return away();
  }
  @GET("/one", { interceptors: [mark("one")] }) one(): Response {
    return away();
  }
  @GET("/two", { interceptors: [mark("outer"), mark("inner")] })
  async two(): Promise<Response> {
    return away();
  }
  @GET("/answered", { interceptors: [mark("outer"), redirects] })
  answered(): string {
    return "not reached";
  }
  @GET("/fetched", { interceptors: [mark("one")] })
  fetched(): Promise<Response> {
    return fetch("data:text/x-note,hello");
  }
  @GET("/made", { interceptors: [keeps] }) made(): Response {
    return (made = new Response("made"));
  }
  @GET("/value", { interceptors: [keeps] }) value(): unknown {
    return box;
  }
}

const call = (path: string, middleware: Array<Middleware> = []) =>
  createApp([createModule([Pages])], { middleware }).handler(
    new Request(`https://api.test${path}`),
  );

describe("the headers of what next() gives in a v5 application", () => {
  beforeEach(() => (given = []));

  it.each([
    ["the application's middleware", "/plain", [stamp], "middleware"],
    ["a route's middleware", "/own", [], "middleware"],
    ["an interceptor", "/one", [], "one"],
    ["each interceptor", "/two", [], "inner, outer"],
    ["one around an interceptor that answers", "/answered", [], "outer"],
    ["an interceptor and a middleware", "/one", [stamp], "one, middleware"],
  ])("can be changed by %s", async (_name, path, middleware, seen) => {
    const response = await call(path, middleware);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(LOGIN);
    expect(response.headers.get("x-seen")).toBe(seen);
  });

  it("can be changed on an answer passed on from fetch()", async () => {
    const response = await call("/fetched", [stamp]);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/x-note");
    expect(response.headers.get("x-seen")).toBe("one, middleware");
    expect(await response.text()).toBe("hello");
  });

  it("are no reason to copy a response that allows it, or to touch a value", async () => {
    expect(await (await call("/made")).text()).toBe("made");
    expect((await call("/value")).status).toBe(200);
    expect(given[0]).toBe(made);
    expect(given[1]).toBe(box);
    expect(box.headers.size).toBe(1);
  });
});
