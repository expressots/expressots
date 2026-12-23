// `@validatedBody()` and its siblings with no schema, over HTTP.
//
// Such a decorator checks nothing unless the parameter's type can be read
// and has rules. Real applications are started, each in its own process,
// to check three things: that every handler whose value is not validated
// is named at the start with the fix that fits, that a handler that does
// validate is not, and that no request is accepted or refused differently
// for it. The answers below are those of the code before the warning.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import {
  AppExpress, body, controller, Get, Post, validatedBody, validatedHeaders, validatedParam, validatedQuery,
} from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";
import { IsString, MinLength } from "class-validator";
import { z } from "zod";

class CreateUserDto {
  @IsString() @MinLength(5) nickname!: string;
}
class PlainDto {
  nickname!: string;
}
interface Loose {
  nickname: string;
}
const Id = z.string().regex(/^\\d+$/);

@controller("/users")
class UserController {
  @Post("/typed") typed(@validatedBody() dto: CreateUserDto) { return { dto }; }
  @Post("/options") options(@validatedBody({ group: "create" }) dto: CreateUserDto) { return { dto }; }
  @Post("/plain") plain(@validatedBody() dto: PlainDto) { return { dto }; }
  @Post("/loose") loose(@validatedBody() dto: Loose) { return { dto }; }
  @Get("/one/:id") one(@validatedParam("id") id: string) { return { id }; }
  @Get("/two") two(@validatedQuery() query: Loose, @validatedHeaders() headers: Loose) { return { query }; }
  @Post("/part") part(@validatedBody("user") user: Loose) { return { user }; }
  @Post("/beside/:id") beside(@validatedParam("id", Id) id: string, @validatedBody() dto: CreateUserDto) {
    return { id, dto };
  }
  @Get("/page") page(@validatedQuery() page: CreateUserDto) {
    return { page };
  }
  // These two say what they check, or do not say that they check.
  @Post("/named") named(@validatedBody(CreateUserDto) dto: CreateUserDto) { return { dto }; }
  @Post("/body") body(@body() dto: CreateUserDto) { return { dto }; }
}

// As a build without decorator metadata (tsx, esbuild) leaves it.
@controller("/untyped")
class UntypedController {
  @Post("/") create(@validatedBody() dto: CreateUserDto) { return { dto }; }
}
Reflect.deleteMetadata("design:paramtypes", UntypedController.prototype, "create");

// Inherits its route, and with it the decorator that names no schema.
@controller("/inherited")
class InheritedController extends UntypedController {}

class App extends AppExpress {
  private readonly modules = this.configContainer([
    CreateModule([UserController, UntypedController, InheritedController]),
  ]);
  globalConfiguration() {}
  async configureServices() {
    this.Middleware.parse();
    const options = JSON.parse(process.env.APP_VALIDATION ?? "null");
    if (options) this.Middleware.addValidation(options);
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

export async function run() {
  const server = await bootstrap(App);
  const { port } = (await server.getHttpServer()).address() as { port: number };
  // What the start printed ends here.
  console.log("=== requests ===");
  const send = async (path: string, payload?: unknown) => {
    const response = await fetch("http://127.0.0.1:" + port + path, {
      method: payload ? "POST" : "GET",
      headers: { "content-type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    await response.text();
    return response.status;
  };
  // Shorter than the rules of CreateUserDto allow.
  const short = { nickname: "ab" };
  return {
    typed: await send("/users/typed", short),
    options: await send("/users/options", short),
    plain: await send("/users/plain", short),
    loose: await send("/users/loose", short),
    one: await send("/users/one/x"),
    two: await send("/users/two?nickname=ab"),
    part: await send("/users/part", { user: short }),
    page: await send("/users/page?nickname=ab"),
    beside: await send("/users/beside/7", short),
    besideBadId: await send("/users/beside/x", short),
    named: await send("/users/named", short),
    body: await send("/users/body", short),
    untyped: await send("/untyped", short),
    inherited: await send("/inherited", short),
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

function start(validation: object | null, env: Record<string, string>): ApplicationResult {
  const run = runApplication({
    files,
    command: ["main.cjs"],
    installed: ["@expressots/core", "class-validator", "class-transformer", "zod"],
    env: { PORT: "0", NO_COLOR: "1", APP_VALIDATION: JSON.stringify(validation), ...env },
  });
  if (!run.results) throw new Error(`no results:\n${run.stdout}\n${run.stderr}`);
  return run;
}

/** The EXP3001 warnings of a run, as `[handler, "why | fix"]`, in print order. */
function warned(run: ApplicationResult): Array<[string, string]> {
  const pattern =
    /(\w+\.\w+) does not validate (.*): no schema is named\.\n\s+Why: (.*)\n\s+Fix: (.*)\n\s+Code: EXP3001/g;
  return [...(run.stdout + run.stderr).matchAll(pattern)].map(([, handler, what, why, fix]) => [
    handler,
    `${what} | ${why} | ${fix}`,
  ]);
}

/** What the application printed once it was serving requests. */
const whileServing = (run: ApplicationResult): string =>
  run.stdout.split("=== requests ===")[1] + run.stderr;

const development = { NODE_ENV: "development" };
const KINDS = "where YourSchema is a zod or yup schema, or a class with class-validator rules";

const unread = {
  typed: 201,
  options: 201,
  plain: 201,
  loose: 201,
  one: 200,
  two: 200,
  part: 201,
  page: 200,
  beside: 201,
  besideBadId: 400,
  named: 400,
  body: 201,
  untyped: 201,
  inherited: 201,
};
const read = { ...unread, typed: 400, options: 400, page: 400, body: 400 };

describe("without addValidation()", () => {
  const why =
    "nothing reads the type of the parameter: this.Middleware.addValidation() is not on, or it has autoDetection: false.";
  let run: ApplicationResult;

  beforeAll(() => {
    run = start(null, development);
  }, 60_000);

  it("accepts and refuses what it did", () => {
    expect(run.results).toEqual(unread);
  });

  it("names each handler once, with the fix that fits its parameter", () => {
    const fix = "name the schema in the decorator:";
    const found = warned(run);

    expect(found).toHaveLength(11);
    expect(Object.fromEntries(found)).toEqual({
      "UserController.typed": `@validatedBody() (parameter 1) | ${why} | ${fix} @validatedBody(CreateUserDto).`,
      "UserController.options": `@validatedBody({ group: … }) (parameter 1) | ${why} | ${fix} @validatedBody(CreateUserDto, { group: … }).`,
      "UserController.plain": `@validatedBody() (parameter 1) | ${why} | ${fix} @validatedBody(YourSchema), ${KINDS} (PlainDto has none).`,
      "UserController.loose": `@validatedBody() (parameter 1) | ${why} | ${fix} @validatedBody(YourSchema), ${KINDS}.`,
      "UserController.one": `@validatedParam("id") (parameter 1) | ${why} | ${fix} @validatedParam("id", YourSchema), where YourSchema is a zod or yup schema.`,
      "UserController.two": `@validatedQuery() (parameter 1) and @validatedHeaders() (parameter 2) | ${why} | ${fix} @validatedQuery(YourSchema) and @validatedHeaders(YourSchema), ${KINDS}.`,
      "UserController.part": `@validatedBody("user") (parameter 1) | ${why} | ${fix} @validatedBody("user", YourSchema), where YourSchema is a zod or yup schema.`,
      "UserController.page": `@validatedQuery() (parameter 1) | ${why} | ${fix} @validatedQuery(CreateUserDto).`,
      "UserController.beside": `@validatedBody() (parameter 2) | ${why} | ${fix} @validatedBody(CreateUserDto).`,
      "UntypedController.create": `@validatedBody() (parameter 1) | ${why} | ${fix} @validatedBody(YourSchema), ${KINDS}.`,
      "InheritedController.create": `@validatedBody() (parameter 1) | ${why} | ${fix} @validatedBody(YourSchema), ${KINDS}.`,
    });
  });

  it("says it at the start, and nothing more while it serves", () => {
    expect(whileServing(run)).not.toContain("EXP3001");
  });
});

describe("with addValidation()", () => {
  let run: ApplicationResult;

  beforeAll(() => {
    run = start({}, development);
  }, 60_000);

  it("accepts and refuses what it did", () => {
    expect(run.results).toEqual(read);
  });

  it("is quiet for the handlers it validates, and says why for the others", () => {
    const smart = " Smart detection looks only at fields whose names it knows.";
    const reasons = warned(run).map(([handler, text]) => [handler, text.split(" | ")[1]]);

    expect(Object.fromEntries(reasons)).toEqual({
      "UserController.plain": `its type, PlainDto, declares no class-validator rules.${smart}`,
      "UserController.loose": `its type is not a class at runtime, as an interface is not, so it has no rules.${smart}`,
      "UserController.one":
        "its type is not a class at runtime, as an interface is not, so it has no rules.",
      "UserController.two": expect.stringMatching(
        /^@validatedQuery\(\): .* @validatedHeaders\(\): /,
      ),
      "UserController.part": expect.stringContaining("its type is not a class at runtime"),
      "UserController.page": `the rules of a type, here CreateUserDto, are applied to the whole body and to nothing else.${smart}`,
      "UserController.beside":
        "another parameter of the handler names a schema, and then no type is read.",
      "UntypedController.create": expect.stringContaining("emitted no decorator metadata"),
      "InheritedController.create": expect.stringContaining("emitted no decorator metadata"),
    });
    expect(reasons).toHaveLength(9);
  });

  it("does not repeat it on the first request", () => {
    expect(whileServing(run)).not.toContain("EXP3001");
  });
});

it("warns as without addValidation() when autoDetection is off", () => {
  const run = start({ autoDetection: false, smartDetection: false }, development);

  expect(run.results).toEqual(unread);
  expect(warned(run)).toHaveLength(11);
}, 60_000);

it.each<[string, Record<string, string>]>([
  ["in production", { NODE_ENV: "production" }],
  ["with the warnings switched off", { ...development, EXPRESSOTS_DEV_WARNINGS: "off" }],
])(
  "serves the same and says nothing %s",
  (_name, env) => {
    const run = start(null, env);

    expect(run.results).toEqual(unread);
    expect(run.stdout + run.stderr).not.toContain("EXP3001");
  },
  60_000,
);
