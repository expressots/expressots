// A request without a body to a route that validates it, and a parameter
// without a decorator beside one that names its schema, over HTTP.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  Logger,
  ValidateDTO,
  type TestAppResult,
} from "@expressots/core";
import { IsEmail, IsOptional, IsString } from "class-validator";
import { AppExpress } from "./application-express";
import { body, controller, param, Post } from "./express-utils/decorators";
import { validatedBody, validatedQuery } from "./express-utils/validation-decorators";

class UserDto {
  @IsEmail() mail!: string;
}
class OptionalDto {
  @IsOptional() @IsString() note?: string;
}
const nameOf = (value: unknown) => (value as object | undefined)?.constructor.name;

@controller("/")
class Routes {
  @Post("/named") named(@validatedBody(UserDto) dto: UserDto) {
    return { dto };
  }
  @Post("/typed") typed(@body() dto: UserDto) {
    return { dto };
  }
  @Post("/optional") optional(@validatedBody(OptionalDto) dto?: OptionalDto) {
    return { dto, is: nameOf(dto) };
  }
  @Post("/middleware", ValidateDTO(UserDto)) middleware() {
    return "handled";
  }
  @Post("/middleware-optional", ValidateDTO(OptionalDto)) middlewareOptional() {
    return "handled";
  }
  @Post("/beside") beside(@validatedBody(OptionalDto) dto: OptionalDto, other: UserDto) {
    return { dto, other: nameOf(other) };
  }
  @Post("/beside-query") besideQuery(
    @validatedQuery(OptionalDto) got: OptionalDto,
    other: UserDto,
  ) {
    return { got, other: nameOf(other) };
  }
  @Post("/beside-param/:id") besideParam(@param("id") id: string, dto: UserDto) {
    return { id, dto };
  }
  @Post("/alone") alone(dto: UserDto) {
    return { dto };
  }
}

class App extends AppExpress {
  readonly modules = this.configContainer([CreateModule([Routes])]);
  globalConfiguration(): void {}
  async configureServices(): Promise<void> {
    this.Middleware.parse();
    this.Middleware.addValidation({ smartDetection: false });
  }
}

let app: TestAppResult;
beforeAll(async () => {
  jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
  app = await createTestApp(App, { autoCleanup: false });
});
afterAll(async () => {
  await app.cleanup();
  jest.restoreAllMocks();
});

async function send(path: string, payload?: unknown) {
  const sent =
    payload === undefined
      ? {}
      : { body: JSON.stringify(payload), headers: { "content-type": "application/json" } };
  const response = await fetch(app.baseUrl + path, { method: "POST", ...sent });
  return { status: response.status, text: await response.text() };
}

it.each(["/named", "/typed", "/middleware", "/alone", "/beside-param/7"])(
  "%s names the field that a request without a body lacks",
  async (path) => {
    const { status, text } = await send(path);
    expect(status).toBe(400);
    expect(text).toContain("mail must be an email");
  },
);

it("takes a request without a body where every field is optional", async () => {
  const { status, text } = await send("/optional");
  expect([status, JSON.parse(text)]).toEqual([201, { dto: {}, is: "OptionalDto" }]);
  expect((await send("/middleware-optional")).status).toBe(201);
});

it("says that a list is no object", async () => {
  const { status, text } = await send("/named", []);
  expect(status).toBe(400);
  expect(text).toContain("must be an object, and a list was sent");
});

it("leaves a parameter without a decorator alone beside a named schema", async () => {
  const note = { note: "x" };
  expect(await send("/beside", note)).toEqual({
    status: 201,
    text: JSON.stringify({ dto: note, other: "IncomingMessage" }),
  });
  expect((await send("/beside-query?note=x", {})).status).toBe(201);
});

it("still takes it for the body where no schema is named", async () => {
  const dto = { mail: "a@b.co" };
  expect(JSON.parse((await send("/beside-param/7", dto)).text)).toEqual({ id: "7", dto });
  expect(JSON.parse((await send("/alone", dto)).text)).toEqual({ dto });
  expect((await send("/alone", { mail: "x" })).status).toBe(400);
});
