// The content type of an answer sent through the Cloudflare and the AWS
// Lambda adapter: the one the handler set, or the default for what it sends.

import { AppError, Logger, Middleware } from "@expressots/core";
import type { ErrorRequestHandler, Response as ExpressResponse } from "express";
import { micro, type MicroApp } from "../micro";
import {
  awsLambdaAdapter,
  type LambdaAdapterConfig,
  type LambdaContext,
} from "./aws-lambda.adapter";
import { cloudflareAdapter } from "./cloudflare.adapter";

interface Answer {
  status: number;
  type: string | Array<string> | null | undefined;
  /** The bytes the client gets. */
  bytes: Buffer;
  /** Lambda only: whether the body went out as base64. */
  base64?: boolean;
}
type Send = (app: MicroApp, path?: string) => Promise<Answer>;

async function throughCloudflare(app: MicroApp, path = "/"): Promise<Answer> {
  const context = { waitUntil: () => undefined, passThroughOnException: () => undefined };
  const request = new Request(`https://worker.example${path}`);
  const answer = await cloudflareAdapter(app).fetch(request, {}, context);
  return {
    status: answer.status,
    type: answer.headers.get("content-type"),
    bytes: Buffer.from(await answer.arrayBuffer()),
  };
}

async function throughLambda(
  app: MicroApp,
  path = "/",
  config?: LambdaAdapterConfig,
): Promise<Answer> {
  const context = { awsRequestId: "1", functionName: "fn" } as LambdaContext;
  const answer = await awsLambdaAdapter(app, config)({ httpMethod: "GET", path }, context);
  return {
    status: answer.statusCode,
    type: answer.headers["content-type"] ?? answer.multiValueHeaders?.["content-type"],
    bytes: Buffer.from(answer.body, answer.isBase64Encoded ? "base64" : "utf8"),
    base64: answer.isBase64Encoded,
  };
}

/** An application with one route. */
function appWith(handler: (res: ExpressResponse) => unknown): MicroApp {
  const app = micro({ showBanner: false, studio: { enabled: false } });
  app.get("/", (_req, res) => handler(res) as void);
  return app;
}

/** Bytes that are no UTF-8 text. */
const BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xfe]);

beforeEach(() => {
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe.each<[string, Send]>([
  ["cloudflareAdapter()", throughCloudflare],
  ["awsLambdaAdapter()", throughLambda],
])("%s", (_name, send) => {
  /** The type an answer has, given what the handler set and what it sends. */
  const typeOf = async (set: string | Array<string> | undefined, value: unknown) => {
    const answer = await send(
      appWith((res) => {
        if (set !== undefined) res.setHeader("Content-Type", set);
        res.send(value);
      }),
    );
    expect(answer.status).toBe(200);
    // On Lambda, text and JSON stay text whatever type is set.
    if (send === throughLambda) expect(answer.base64).toBe(false);
    expect(answer.bytes.toString()).toBe(typeof value === "string" ? value : JSON.stringify(value));
    return answer.type;
  };

  it.each<[string, string | Array<string> | undefined, string]>([
    ["no type", undefined, "text/html"],
    ["text/plain", "text/plain", "text/plain"],
    ["image/svg+xml", "image/svg+xml", "image/svg+xml"],
    ["application/octet-stream", "application/octet-stream", "application/octet-stream"],
    ["a list", ["text/plain", "text/html"], "text/plain"],
    ["a list of one", ["text/plain"], "text/plain"],
    ["an empty type", "", "text/html"],
    ["an empty list", [], "text/html"],
    ["a list that begins with an empty type", ["", "text/plain"], "text/html"],
  ])("a string after %s", async (_set, set, expected) => {
    expect(await typeOf(set, "<b>1</b>")).toBe(expected);
  });

  it.each<[string, string | Array<string> | undefined, string]>([
    ["no type", undefined, "application/json"],
    ["application/problem+json", "application/problem+json", "application/problem+json"],
    ["application/vnd.api+json", "application/vnd.api+json", "application/vnd.api+json"],
    [
      "a JSON type with parameters",
      "application/problem+json; charset=utf-8",
      "application/problem+json; charset=utf-8",
    ],
    ["image/png", "image/png", "application/json"],
    ["text/html", "text/html", "application/json"],
    ["text/plain with parameters", "text/plain; charset=utf-8", "application/json"],
    ["application/json-seq", "application/json-seq", "application/json"],
    ["a list", ["application/vnd.api+json", "text/html"], "application/vnd.api+json"],
    ["a list that begins with another type", ["text/html", "application/json"], "application/json"],
    ["an empty type", "", "application/json"],
    ["an empty list", [], "application/json"],
  ])("JSON after %s", async (_set, set, expected) => {
    // send() of an object, json(), and a value the handler returns.
    expect(await typeOf(set, { id: 1 })).toBe(expected);
    for (const write of [(res: ExpressResponse) => void res.json({ id: 1 }), () => ({ id: 1 })]) {
      const answer = await send(
        appWith((res) => {
          if (set !== undefined) res.setHeader("Content-Type", set);
          return write(res);
        }),
      );
      expect(answer).toEqual({
        status: 200,
        type: expected,
        bytes: Buffer.from('{"id":1}'),
        ...(send === throughLambda && { base64: false }),
      });
    }
  });

  it("keeps a type set with res.type() for a returned value", async () => {
    const app = appWith((res) => {
      res.type("text/plain");
      return "<b>1</b>";
    });
    expect((await send(app)).type).toBe("text/plain; charset=utf-8");
  });

  it.each<[string, string | undefined, string]>([
    ["no type", undefined, "application/octet-stream"],
    ["an empty type", "", "application/octet-stream"],
    ["image/png", "image/png", "image/png"],
  ])("a Buffer after %s arrives byte for byte", async (_set, set, expected) => {
    const answer = await send(
      appWith((res) => {
        if (set !== undefined) res.setHeader("Content-Type", set);
        res.send(BYTES);
      }),
    );
    expect(answer.type).toBe(expected);
    expect(answer.bytes).toEqual(BYTES);
  });

  describe.each([
    ["an AppError", () => new AppError("Already there", 409), 409, "Already there"],
    ["an Error", () => new Error("no"), 500, "An unexpected error occurred."],
  ])("%s after text/html", (_error, create, status, error) => {
    const failing = () =>
      appWith((res) => {
        res.setHeader("Content-Type", "text/html");
        throw create();
      });

    it("is JSON with the default error handler", async () => {
      const middleware = new Middleware();
      middleware.setErrorHandler({});
      const app = failing().setErrorHandler(middleware.getErrorHandler() as ErrorRequestHandler);

      const answer = await send(app);
      expect(answer).toMatchObject({ status, type: "application/json; charset=utf-8" });
      expect(JSON.parse(answer.bytes.toString())).toEqual({ code: status, error });
    });

    it("is a problem document with problemJson", async () => {
      const answer = await send(failing().setErrorHandler({ problemJson: true }));
      expect(answer).toMatchObject({ status, type: "application/problem+json" });
      expect(JSON.parse(answer.bytes.toString())).toMatchObject({ status });
    });
  });

  it("answers a route that does not exist with JSON after text/html", async () => {
    const app = micro({ showBanner: false, studio: { enabled: false } });
    app.use((_req, res, next) => {
      res.setHeader("Content-Type", "text/html");
      next();
    });
    expect(await send(app, "/missing")).toMatchObject({
      status: 404,
      type: "application/json; charset=utf-8",
    });
  });
});

describe("the body of awsLambdaAdapter()", () => {
  const sending = (value: unknown, type?: string) =>
    appWith((res) => {
      if (type) res.setHeader("Content-Type", type);
      res.send(value);
    });

  it.each([
    ["text", Buffer.from("h\u00e9llo \u{1f600}"), false],
    ["text that begins with a byte order mark", Buffer.from("\ufeffhello"), false],
    ["bytes that are not UTF-8", BYTES, true],
    ["nothing", Buffer.alloc(0), false],
  ])("for a Buffer of %s without a type arrives as it is", async (_what, value, base64) => {
    // The bytes decide, whatever binaryContentTypes says.
    for (const binaryContentTypes of [undefined, [], ["application/octet-stream"]]) {
      expect(await throughLambda(sending(value), "/", { binaryContentTypes })).toEqual({
        status: 200,
        type: "application/octet-stream",
        bytes: value,
        base64,
      });
    }
  });

  it("is base64 for text in a Buffer when the handler sets application/octet-stream", async () => {
    const text = Buffer.from("text");
    expect(await throughLambda(sending(text, "application/octet-stream"))).toMatchObject({
      base64: true,
      bytes: text,
    });
  });

  it.each<[string, unknown, string | undefined, Array<string>, boolean]>([
    ["a string", "text", undefined, ["text/html"], true],
    ["a string", "text", "text/plain", ["text/html"], true],
    ["a string", "text", "text/plain", ["text/plain"], false],
    ["a string", "text", "application/json", ["application/json"], false],
    ["JSON", { id: 1 }, undefined, ["application/json"], true],
    ["JSON", { id: 1 }, "application/problem+json", ["application/json"], true],
    ["JSON", { id: 1 }, "application/problem+json", ["application/problem+json"], false],
    ["JSON", { id: 1 }, "text/html", ["text/html"], false],
  ])("for %s (%j, type %s) with %j listed", async (_what, value, type, list, base64) => {
    // A string counts as text/html here and JSON as application/json.
    expect(
      await throughLambda(sending(value, type), "/", { binaryContentTypes: list }),
    ).toMatchObject({
      status: 200,
      bytes: Buffer.from(typeof value === "string" ? value : JSON.stringify(value)),
      base64,
    });
  });

  it("follows the type that is set when the handler writes with end() or write()", async () => {
    const writing = (type: string, write: (res: ExpressResponse) => void) =>
      appWith((res) => {
        res.setHeader("Content-Type", type);
        write(res);
      });
    const inTwoParts = (res: ExpressResponse) => {
      res.write("<svg");
      res.end("/>");
    };
    for (const write of [(res: ExpressResponse) => void res.end("<svg/>"), inTwoParts]) {
      for (const [type, base64] of [
        ["image/svg+xml", true],
        ["text/plain", false],
      ] as const) {
        expect(await throughLambda(writing(type, write))).toEqual({
          status: 200,
          type,
          bytes: Buffer.from("<svg/>"),
          base64,
        });
      }
    }
  });

  it("follows binaryContentTypes for a Buffer with a type", async () => {
    const config = { binaryContentTypes: ["application/pdf"] };
    const text = Buffer.from("text");

    const typed = sending(text, "application/octet-stream");
    expect(await throughLambda(typed, "/", config)).toMatchObject({
      base64: false,
      bytes: text,
    });
    expect(await throughLambda(sending(BYTES, "application/pdf"), "/", config)).toMatchObject({
      base64: true,
      bytes: BYTES,
    });
  });
});
