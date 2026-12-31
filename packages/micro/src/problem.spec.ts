import { micro } from "./micro";
import { HttpError, problemFromError } from "./problem";

/** What a client of another service throws: its status is that server's answer. */
const upstream = (status: number, more: object = {}): Error =>
  Object.assign(new Error("GET http://orders.internal/7 answered an error"), {
    status,
    details: { host: "orders.internal" },
    errorCode: "UPSTREAM",
    validationErrors: [{ property: "id" }],
    ...more,
  });

/** v4's `AppError`, as core has it: known by its name, since core cannot be imported here. */
class AppError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
class NotFoundError extends AppError {
  constructor(message: string) {
    super(message, 404);
  }
}
class QuotaError extends HttpError {
  constructor() {
    super(429, "No request is left this month", { errorCode: "QUOTA", details: { left: 0 } });
  }
}

let errors: jest.SpyInstance;
beforeEach(() => (errors = jest.spyOn(console, "error").mockImplementation()));
afterEach(() => jest.restoreAllMocks());

const answer = (error: unknown, environment = "production"): Promise<Response> =>
  micro({ environment })
    .get("/boom", () => {
      throw error;
    })
    .handler(new Request("https://api.test/boom"));

describe("the text of an error with a 4xx status", () => {
  it.each([
    ["status", upstream(404)],
    ["statusCode", upstream(undefined as never, { statusCode: 404 })],
    ["expose: false", upstream(404, { expose: false })],
    ["an expose that is not true", upstream(404, { expose: "yes" })],
  ])("stays in the log in production, and the status is kept: %s", async (_, error) => {
    const response = await answer(error);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      type: "https://doc.expresso-ts.com/docs/errors/not-found",
      title: "Not Found",
      status: 404,
      detail: "An unexpected error occurred.",
      instance: "/boom",
      errorCode: "EXP2002",
    });
    expect(errors).toHaveBeenCalledTimes(1);
    expect(JSON.parse(errors.mock.calls[0][0])).toMatchObject({
      level: "error",
      message: "Unhandled error in GET /boom",
      method: "GET",
      path: "/boom",
      error: { message: error.message },
    });
  });

  it.each([
    [400, "https://doc.expresso-ts.com/docs/errors/bad-request"],
    [409, "https://doc.expresso-ts.com/docs/errors/conflict"],
    [422, "https://doc.expresso-ts.com/docs/errors/validation-failed"],
    [429, "about:blank"],
    [500, "https://doc.expresso-ts.com/docs/errors/internal-server-error"],
    [503, "about:blank"],
  ])("is withheld under the type of its status, and logged: %i", async (status, type) => {
    expect(await (await answer(upstream(status))).json()).toMatchObject({
      type,
      status,
      detail: "An unexpected error occurred.",
      errorCode: "EXP2002",
    });
    expect(errors).toHaveBeenCalledTimes(1);
  });

  it("is shown outside production, without the details, and logged there too", async () => {
    const error = upstream(404);
    const response = await answer(error, "development");
    expect(response.status).toBe(404);
    const problem = await response.json();
    expect(problem).toMatchObject({ detail: error.message, errorCode: "EXP2002" });
    expect(problem).not.toHaveProperty("details");
    expect(errors.mock.calls).toEqual([["[expressots] Unhandled error in GET /boom", error]]);
  });

  it("is sent with expose: true, as http-errors sets it, and not logged", async () => {
    const response = await answer(upstream(422, { expose: true }));
    expect(await response.json()).toMatchObject({
      type: "https://doc.expresso-ts.com/docs/errors/validation-failed",
      status: 422,
      detail: "GET http://orders.internal/7 answered an error",
      errorCode: "UPSTREAM",
      details: { host: "orders.internal" },
      validationErrors: [{ property: "id" }],
    });
    expect(errors).not.toHaveBeenCalled();
  });

  it.each<[string, Error, object]>([
    ["an HttpError", new HttpError(404, "No order 7"), { status: 404, detail: "No order 7" }],
    [
      "a class made from HttpError",
      new QuotaError(),
      {
        status: 429,
        detail: "No request is left this month",
        errorCode: "QUOTA",
        details: { left: 0 },
      },
    ],
    [
      "core's AppError",
      new AppError("Taken", 409, { name: "ada" }),
      { status: 409, detail: "Taken", details: { name: "ada" } },
    ],
    [
      "a class made from core's AppError",
      new NotFoundError("No user 7"),
      { status: 404, detail: "No user 7" },
    ],
  ])("is sent and not logged for %s", async (_, error, expected) => {
    expect(await (await answer(error)).json()).toMatchObject(expected);
    expect(errors).not.toHaveBeenCalled();
  });

  it("keeps the code of the framework's own errors, and is logged", async () => {
    const error = Object.assign(new Error("wiring"), { code: "EXP1001", status: 400 });
    expect(problemFromError(error)).toMatchObject({ status: 400, errorCode: "EXP1001" });
    await answer(error);
    expect(errors).toHaveBeenCalledTimes(1);
  });
});

describe("a handler that reads the request's body again", () => {
  const form = () => new Request("http://shop.test/", { method: "POST", body: "a=1" });

  it("is told of the handler's body", async () => {
    const app = micro({ environment: "development" }).post("/", async (request, ctx) => {
      await ctx.body();
      return request.formData();
    });
    const response = await app.handler(form());
    expect(response.status).toBe(500);
    expect((await response.json()).detail).toMatch(/^Body .*: use the handler's body$/);
  });

  it("leaves the error of another body as it is", async () => {
    const app = micro({ environment: "development" }).post("/", async () => {
      const upstream = new Response("a=1");
      await upstream.text();
      return upstream.text();
    });
    const { detail } = await (await app.handler(form())).json();
    expect(detail).toMatch(/^Body /);
    expect(detail).not.toContain("handler");
  });

  it.each([false, true])("leaves what has no text as it is, body read: %s", async (read) => {
    const symbol = Symbol("thrown");
    const bare = Object.assign(Object.create(null), { status: 404, message: "No such cart" });
    const frozen = Object.freeze(new TypeError("Body frozen"));
    const answers = [];
    for (const thrown of [bare, symbol, frozen]) {
      const app = micro({ environment: "development" }).post("/", async (_, ctx) => {
        if (read) await ctx.body();
        throw thrown;
      });
      const response = await app.handler(form());
      answers.push([response.status, (await response.json()).detail]);
    }
    const logged = errors.mock.calls.map((call) =>
      call.find((one: unknown) => typeof one !== "string"),
    );
    expect(answers).toEqual([
      [404, "No such cart"],
      [500, "An unexpected error occurred."],
      [500, "Body frozen"],
    ]);
    // Each is logged itself, not an error about it.
    expect(logged).toHaveLength(3);
    [bare, symbol, frozen].forEach((thrown, i) => expect(logged[i]).toBe(thrown));
  });
});
