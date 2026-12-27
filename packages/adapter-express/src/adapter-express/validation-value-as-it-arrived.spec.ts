// Beside a parameter that names a schema, over HTTP: a value is checked by the
// rules of its class, and the handler gets it as it arrived. A parameter alone
// is converted to its class.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  type TestAppResult,
  type ValidationConfig,
} from "@expressots/core";
import { Exclude, Expose, Transform, Type } from "class-transformer";
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MinLength,
  ValidateNested,
} from "class-validator";
import { z } from "zod";
import { AppExpress } from "./application-express";
import { body, controller, Post, query } from "./express-utils/decorators";
import { validatedParam } from "./express-utils/validation-decorators";

class PageDto {
  @Expose() @IsInt() @Max(100) limit!: number;
}
class LineDto {
  @IsString() @MinLength(2) sku!: string;
}
class BookLineDto extends LineDto {
  @IsInt() pages!: number;
}
class OrderDto {
  @IsString() @MinLength(3) @Transform(({ value }) => String(value).trim()) name!: string;
  @IsOptional() @IsInt() @Exclude() discount?: number;
  @IsOptional() @IsString() @Expose({ name: "customer_name" }) customer?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineDto, {
    discriminator: { property: "kind", subTypes: [{ value: BookLineDto, name: "book" }] },
  })
  lines?: Array<LineDto>;
  @Exclude() note?: string;
}
class PatchDto {
  @IsOptional() @MinLength(2, { groups: ["admin"] }) role?: string;
}
class NoteDto {
  @IsOptional() @MinLength(2) note?: string;
}
const Id = z.string().min(1);

@controller("/beside")
class BesideController {
  @Post("/query/:id") byQuery(@validatedParam("id", Id) _id: string, @query() got: PageDto) {
    return { got };
  }
  @Post("/body/:id") byBody(@validatedParam("id", Id) _id: string, @body() got: OrderDto) {
    return { got, converted: got instanceof OrderDto };
  }
  @Post("/patch/:id") patch(@validatedParam("id", Id) _id: string, @body() got: PatchDto) {
    return { got };
  }
  @Post("/bare/:id") bare(@validatedParam("id", Id) id: string, got: PageDto) {
    return { id, got: typeof got };
  }
  @Post("/note/:id") note(@validatedParam("id", Id) _id: string, @body() got?: NoteDto) {
    return { got: got ?? "nothing" };
  }
}

@controller("/alone")
class AloneController {
  @Post("/query") byQuery(@query() got: PageDto) {
    return { got };
  }
  @Post("/body") byBody(@body() got: OrderDto) {
    return { got, converted: got instanceof OrderDto };
  }
}

let app: TestAppResult;
afterEach(() => app.cleanup());

async function start(validation: ValidationConfig = {}): Promise<void> {
  class ArrivedApp extends AppExpress {
    private readonly modules = this.configContainer([
      CreateModule([BesideController, AloneController]),
    ]);
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      this.Middleware.parse();
      this.Middleware.addValidation({ smartDetection: false, ...validation });
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  app = await createTestApp(ArrivedApp, { autoCleanup: false });
}

async function send(path: string, payload?: unknown) {
  const response = await fetch(app.baseUrl + path, {
    method: "POST",
    headers: payload === undefined ? {} : { "content-type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}
const status = async (path: string, payload?: unknown) => (await send(path, payload)).status;

const order = {
  name: "  Ada  ",
  discount: 5,
  customer_name: "Grace",
  lines: [{ kind: "book", sku: "b1", pages: 10, extra: true }],
  note: "by hand",
  more: { left: ["as", "is"] },
};

describe("beside a parameter that names a schema", () => {
  it("checks a query value as the declared type and hands over the text", async () => {
    await start();
    expect((await send("/beside/query/7?limit=10&sort=up")).json).toEqual({
      got: { limit: "10", sort: "up" },
    });
    expect(await status("/beside/query/7?limit=1000")).toBe(400);
    expect(await status("/beside/query/7?limit=ten")).toBe(400);
    expect(await status("/beside/query/7")).toBe(400);
  });

  it.each<[string, ValidationConfig]>([
    ["no options", {}],
    ["stripUnknown", { defaultOptions: { stripUnknown: true } }],
    ["abortEarly", { defaultOptions: { abortEarly: true } }],
    ["partial", { defaultOptions: { partial: true } }],
  ])("hands over the whole body as it arrived, with %s", async (_name, validation) => {
    await start(validation);
    expect((await send("/beside/body/7", order)).json).toEqual({ got: order, converted: false });
  });

  it.each<[string, object]>([
    ["a value", { name: "Al" }],
    ["a value once it is transformed", { name: "  Al  " }],
    ["a field with @Exclude()", { discount: "much" }],
    ["a field under the name of @Expose()", { customer_name: ["Grace"] }],
    ["an object where the class says text", { city: { name: "Rome" } }],
    ["an entry of a list", { lines: [{ sku: "b" }] }],
    ["the class that a discriminator names", { lines: [{ kind: "book", sku: "b1" }] }],
  ])("refuses what breaks a rule: %s", async (_name, change) => {
    await start({ defaultOptions: { stripUnknown: true } });
    expect(await status("/beside/body/7", { ...order, ...change })).toBe(400);
  });

  it("applies the rules of the group in defaultOptions", async () => {
    await start({ defaultOptions: { group: "admin" } });
    expect(await status("/beside/patch/7", { role: "a" })).toBe(400);
    expect((await send("/beside/patch/7", { role: "ab", more: 1 })).json).toEqual({
      got: { role: "ab", more: 1 },
    });
    expect((await send("/beside/note/7", { note: "a" })).json).toEqual({ got: { note: "a" } });
  });

  it("does not look at a parameter without a decorator", async () => {
    await start();
    expect((await send("/beside/bare/7")).json).toMatchObject({ id: "7" });
  });

  it("checks a body that was not sent as an empty one", async () => {
    await start();
    expect(await status("/beside/body/7")).toBe(400);
    expect((await send("/beside/note/7")).json).toEqual({ got: "nothing" });
  });
});

describe("alone", () => {
  it("hands over what class-transformer makes of the value", async () => {
    await start();
    expect((await send("/alone/query?limit=10&sort=up")).json).toEqual({
      got: { limit: 10, sort: "up" },
    });
    const { json } = await send("/alone/body", order);
    expect(json).toMatchObject({ got: { name: "Ada", customer: "Grace" }, converted: true });
    expect(json.got).not.toHaveProperty("note");
    expect(json.got).not.toHaveProperty("discount");
  });

  it("leaves out unknown fields with stripUnknown", async () => {
    await start({ defaultOptions: { stripUnknown: true } });
    expect((await send("/alone/query?limit=10&sort=up")).json).toEqual({ got: { limit: 10 } });
  });
});
