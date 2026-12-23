// Which value a schema is applied to, over HTTP: also on a route that a parent
// class declares, and never the body in place of what the parameter reads.

import "reflect-metadata";
import { createTestApp, CreateModule, injectable, type TestAppResult } from "@expressots/core";
import { IsString, MinLength } from "class-validator";
import type { Request } from "express";
import { z } from "zod";
import { AppExpress } from "./application-express";
import * as from from "./express-utils/decorators";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";
import { Validate, validatedBody, validatedParam } from "./express-utils/validation-decorators";

const { controller, Get, Post } = from;

class NameDto {
  @IsString() @MinLength(5) nickname!: string;
}
/** A caller's class with rules of its own, as an entity often has. */
class Caller {
  @IsString() id!: string;
}
const Name = z.object({ nickname: z.string().min(5) });
const Kind = z.object({ kind: z.literal("other") });
const Digits = z.string().regex(/^\d+$/);
const idOf = (caller: unknown) => ({ got: (caller as { details: { id: string } }).details.id });

@injectable()
class BaseController {
  @Post("/class") byClass(@validatedBody(NameDto) got: unknown) {
    return { got };
  }
  @Post("/zod") byZod(@validatedBody(Name) got: unknown) {
    return { got };
  }
  @Post("/mark") mark(@Validate(Name) @from.body() got: unknown) {
    return { got };
  }
  @Get("/item/:id") item(@validatedParam("id", Digits) got: string) {
    return { got };
  }
  @Post("/changed") changed(@validatedBody(Name) got: unknown) {
    return { got };
  }
  @Post("/replaced") replaced(@validatedBody(Name) got: unknown) {
    return { got };
  }
}

@controller("/base")
class ParentController extends BaseController {}

@controller("/sub")
class ChildController extends BaseController {
  changed(@validatedBody(Kind) got: unknown) {
    return { got };
  }
  replaced(mine: unknown) {
    return { got: mine };
  }
}

@controller("/types")
class TypesController {
  @Get("/query") getQuery(@from.query() got: NameDto) {
    return { got };
  }
  @Post("/query") query(@from.query() got: NameDto) {
    return { got };
  }
  @Post("/param/:nickname") param(@from.param() got: NameDto) {
    return { got };
  }
  @Post("/headers") headers(@from.headers() got: NameDto) {
    return { got: { nickname: got.nickname } };
  }
  @Post("/cookies") cookies(@from.cookies() got: NameDto) {
    return { got };
  }
  @Post("/body") body(@from.body() got: NameDto) {
    return { got };
  }
  @Post("/caller") caller(@from.principal() caller: Caller) {
    return idOf(caller);
  }
}

@controller("/marked")
class MarkedController {
  @Post("/query") query(@Validate(Name) @from.query() got: unknown) {
    return { got };
  }
  @Post("/reversed") reversed(@from.query() @Validate(Name) got: unknown) {
    return { got };
  }
  @Post("/page") page(@Validate(Digits) @from.query("page") got: unknown) {
    return { got };
  }
  @Post("/caller") caller(
    @Validate(z.object({ details: z.object({ id: z.string() }) }))
    @from.principal()
    caller: unknown,
  ) {
    return idOf(caller);
  }
}

@injectable()
class HeaderAuth {
  async getUser(req: Request) {
    return {
      details: { id: req.headers["x-user"] },
      isAuthenticated: async () => true,
      isInRole: async () => false,
      isResourceOwner: async () => false,
    };
  }
}

function start(validation: boolean): Promise<TestAppResult> {
  class SourceApp extends AppExpress {
    private readonly modules = this.configContainer([
      CreateModule([ParentController, ChildController, TypesController, MarkedController]),
    ]);
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      setupAuthorizationForExpress(this.modules.Container, {}, this.Middleware, HeaderAuth);
      this.Middleware.parse();
      this.Middleware.add((req: Request, _res: unknown, next: () => void) => {
        req.cookies = Object.fromEntries(new URLSearchParams(req.headers.cookie ?? ""));
        next();
      });
      if (validation) this.Middleware.addValidation({ smartDetection: false });
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  return createTestApp(SourceApp, { autoCleanup: false });
}

const good = { nickname: "grace" };
const bad = { nickname: "ab" };

describe.each([
  ["without addValidation()", false],
  ["with addValidation()", true],
])("%s", (_name, validation) => {
  let app: TestAppResult;
  beforeAll(async () => {
    app = await start(validation);
  });
  afterAll(() => app.cleanup());

  /** The status, or what the handler got where it ran. */
  async function send(path: string, payload?: unknown, extra: Record<string, string> = {}) {
    const response = await fetch(app.baseUrl + path, {
      method: payload ? "POST" : "GET",
      headers: { "content-type": "application/json", ...extra },
      body: payload && JSON.stringify(payload),
    });
    const answer = (await response.json()) as { got?: unknown };
    return response.ok ? answer.got : response.status;
  }

  it.each(["/base", "/sub"])("checks the routes a parent class declares, on %s", async (at) => {
    for (const path of ["/class", "/zod", "/mark", "/replaced"]) {
      expect([path, await send(at + path, bad)]).toEqual([path, 400]);
      expect([path, await send(at + path, good)]).toEqual([path, good]);
    }
    expect(await send(`${at}/item/x`)).toBe(400);
    expect(await send(`${at}/item/7`)).toBe("7");
  });

  it("applies the schema a child names in place of its parent's", async () => {
    expect(await send("/sub/changed", good)).toBe(400);
    expect(await send("/sub/changed", { kind: "other" })).toEqual({ kind: "other" });
    expect(await send("/base/changed", { kind: "other" })).toBe(400);
  });

  it("applies @Validate() to what the parameter reads", async () => {
    for (const path of ["/marked/query", "/marked/reversed"]) {
      expect(await send(`${path}?nickname=ab`, good)).toBe(400);
      expect(await send(`${path}?nickname=grace`, bad)).toEqual(good);
    }
    expect(await send("/marked/page?page=x", good)).toBe(400);
    expect(await send("/marked/page?page=7", good)).toBe("7");
  });

  it.each(["/types/caller", "/marked/caller"])(
    "lets no body replace the caller: %s",
    async (path) => {
      const forged = { id: "admin", details: { id: "admin" } };
      expect(await send(path, forged, { "x-user": "ada" })).toBe("ada");
    },
  );

  if (!validation) return;

  it.each<[string, string, string, Record<string, string>, Record<string, string>]>([
    ["query", "/types/query?nickname=ab", "/types/query?nickname=grace", {}, {}],
    ["path", "/types/param/ab", "/types/param/grace", {}, {}],
    ["headers", "/types/headers", "/types/headers", bad, good],
    [
      "cookies",
      "/types/cookies",
      "/types/cookies",
      { cookie: "nickname=ab" },
      { cookie: "nickname=grace" },
    ],
  ])("applies a type's rules to the %s", async (_source, refused, taken, no, yes) => {
    expect(await send(refused, good, no)).toBe(400);
    expect(await send(taken, bad, yes)).toEqual(good);
  });

  it("applies them to the query of a GET, and to the body as before", async () => {
    expect(await send("/types/query?nickname=ab")).toBe(400);
    expect(await send("/types/query?nickname=grace")).toEqual(good);
    expect(await send("/types/body", bad)).toBe(400);
    expect(await send("/types/body", good)).toEqual(good);
  });
});
