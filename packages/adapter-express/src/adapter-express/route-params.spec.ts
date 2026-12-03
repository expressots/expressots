// A path parameter reaches its handler in the type its own method declares.
//
// `@param("id") id: number` asks for a number. The declared type is read
// from what the compiler emits, so this is tested where it happens: a real
// application, compiled as an application is, started in its own process.
//
// It used to go wrong for every route but the last one a controller
// declares: each route's conversion was added to all the routes declared
// before it as well, so their parameters were converted once more per
// later route, with that route's types.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import { AppExpress, controller, Get, param, query, request } from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";

const seen = (value: unknown) => ({ type: typeof value, value });

@controller("/items")
class ItemController {
  // Declared first: every route below used to add its conversion to this one.
  @Get("/by-name/:name")
  byName(@param("name") name: string) {
    return seen(name);
  }

  @Get("/by-id/:id")
  byId(@param("id") id: number) {
    return seen(id);
  }

  @Get("/flag/:on")
  flag(@param("on") on: boolean) {
    return seen(on);
  }

  // The path parameter is not the method's first parameter.
  @Get("/second/:id")
  second(@query("q") q: string, @param("id") id: number) {
    return seen(id);
  }

  // Declared in the other order than they appear in the path.
  @Get("/pair/:a/:b")
  pair(@param("b") b: number, @param("a") a: string) {
    return { a: seen(a), b: seen(b) };
  }

  // What the request itself holds after the conversion.
  @Get("/raw/:id")
  raw(@param("id") id: number, @request() req: { params: Record<string, unknown> }) {
    return seen(req.params.id);
  }

  // No parameter at all.
  @Get("/plain")
  plain() {
    return { ok: true };
  }
}

class App extends AppExpress {
  private readonly container = this.configContainer([CreateModule([ItemController])]);
  globalConfiguration() {}
  async configureServices() {}
  async postServerInitialization() {}
  async serverShutdown() {}
}

export async function run() {
  const server = await bootstrap(App);
  const address = (await server.getHttpServer()).address();
  const baseUrl = "http://127.0.0.1:" + (address as { port: number }).port;
  const get = async (path: string) => (await fetch(baseUrl + path)).json();
  const routes = Reflect.getOwnMetadata("inversify-express-utils:controller-method", ItemController) as
    Array<{ key: string; middleware: Array<unknown> }>;
  return {
    byName: await get("/items/by-name/abc"),
    byNameDigits: await get("/items/by-name/42"),
    byId: await get("/items/by-id/42"),
    flagTrue: await get("/items/flag/true"),
    flagOther: await get("/items/flag/nope"),
    second: await get("/items/second/7?q=x"),
    pair: await get("/items/pair/left/9"),
    raw: await get("/items/raw/5"),
    // The same route twice: a conversion applies once.
    byIdAgain: await get("/items/by-id/42"),
    layers: Object.fromEntries(routes.map((route) => [route.key, route.middleware.length])),
  };
}
`;

const files = {
  "app.cjs": compileApplication(application, ts.ModuleKind.CommonJS),
  "main.cjs": `const fs = require("node:fs");
require("./app.cjs").run().then(
  (results) => {
    fs.writeFileSync("results.json", JSON.stringify(results));
    process.exit(0);
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
);`,
};

let run: ApplicationResult;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let results: Record<string, any>;

beforeAll(() => {
  run = runApplication({
    files,
    command: ["main.cjs"],
    env: { PORT: "0", NO_COLOR: "1", NODE_ENV: "production" },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  results = run.results as Record<string, any>;
}, 120_000);

it("starts and answers every request", () => {
  expect(run.status).toBe(0);
  expect(results).toBeDefined();
});

describe("a path parameter reaches its handler in the type the method declares", () => {
  it("a string stays the string that was sent", () => {
    expect(results.byName).toEqual({ type: "string", value: "abc" });
    // Digits are still a string when the method asks for a string.
    expect(results.byNameDigits).toEqual({ type: "string", value: "42" });
  });

  it("a number is a number", () => {
    expect(results.byId).toEqual({ type: "number", value: 42 });
    expect(results.byIdAgain).toEqual({ type: "number", value: 42 });
  });

  it("a boolean is true for 'true' and false for anything else", () => {
    expect(results.flagTrue).toEqual({ type: "boolean", value: true });
    expect(results.flagOther).toEqual({ type: "boolean", value: false });
  });

  it("is matched by its name, not by its position among the method's parameters", () => {
    expect(results.second).toEqual({ type: "number", value: 7 });
    expect(results.pair).toEqual({
      a: { type: "string", value: "left" },
      b: { type: "number", value: 9 },
    });
  });

  it("is converted on the request too, for a handler that reads it there", () => {
    expect(results.raw).toEqual({ type: "number", value: 5 });
  });
});

describe("a route carries its own conversion and no other route's", () => {
  it("has none when no parameter needs converting", () => {
    expect(results.layers.byName).toBe(0);
    expect(results.layers.plain).toBe(0);
  });

  it("has exactly one when a parameter does, wherever the route is declared", () => {
    expect(results.layers.byId).toBe(1);
    expect(results.layers.flag).toBe(1);
    expect(results.layers.second).toBe(1);
    expect(results.layers.pair).toBe(1);
    expect(results.layers.raw).toBe(1);
  });
});
