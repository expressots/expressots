// A body schema is never given raw bytes: what it was called with, for each
// kind of body, over every way a request arrives. As the other specs here, it
// runs with legacy and with standard decorators.

import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import { z } from "zod";
import {
  POST,
  controller,
  createApp,
  createModule,
  type App,
  type StandardSchema,
} from "./index";

/** What the schemas were called with, in order. */
const seen: Array<unknown> = [];

/** A schema that records what it is called with, and answers as `schema`. */
function recorded<T extends StandardSchema>(schema: T): T {
  const standard = schema["~standard"];
  return {
    "~standard": {
      ...standard,
      validate: (value: unknown) => {
        seen.push(value);
        return standard.validate(value);
      },
    },
  } as T;
}

const strict = z.strictObject({ name: z.string() });

@controller("/bodies")
class Bodies {
  @POST("/strict", { body: recorded(strict) })
  strict({ body }: { body: unknown }): unknown {
    return { got: body };
  }

  @POST("/optional", { body: recorded(strict.optional()) })
  optional({ body }: { body: unknown }): unknown {
    return { got: body ?? "nothing" };
  }

  @POST("/text", { body: recorded(z.string()) })
  text({ body }: { body: unknown }): unknown {
    return { got: body };
  }

  @POST("/raw")
  raw({ body }: { body: unknown }): unknown {
    return {
      bytes: body instanceof Uint8Array,
      got: Array.from(body as Uint8Array),
    };
  }
}

const makeApp = (): App =>
  createApp([createModule([Bodies], { name: "Bodies" })], {
    environment: "production",
  });

type Send = (path: string, init: RequestInit) => Promise<Response>;
const servers: Array<Server> = [];
const overHttp = (lightweight: boolean): Send => {
  let base: Promise<string> | undefined;
  return async (path, init) => {
    base ??= serve(makeApp(), {
      port: 0,
      hostname: "127.0.0.1",
      lightweight,
    }).then((server) => {
      servers.push(server);
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    return fetch((await base) + path, init);
  };
};
const app = makeApp();
const inProcess: Send = async (path, init) =>
  app.handler(new Request(`http://localhost${path}`, init));

beforeEach(() => {
  seen.length = 0;
});
afterAll(async () => {
  await Promise.all(
    servers.map((server) => new Promise((done) => server.close(done))),
  );
});

const bytes = new Uint8Array([1, 2, 3]);
/** A POST of `bytes`; `fetch` sets no content type for them. */
const post = (type?: string): RequestInit => ({
  method: "POST",
  body: bytes,
  headers: type === undefined ? {} : { "content-type": type },
});

describe.each<[string, Send]>([
  ["a standard Request", inProcess],
  ["serve() with light requests", overHttp(true)],
  ["serve() with full requests", overHttp(false)],
])("over %s", (_, send) => {
  describe.each([[undefined], ["image/png"], ["application/octet-stream"]])(
    "a body of content type %s",
    (type) => {
      it.each(["/bodies/strict", "/bodies/optional"])(
        "is refused by %s, whose schema is not given the bytes",
        async (path) => {
          const response = await send(path, post(type));
          expect(response.status).toBe(400);
          expect(await response.json()).toMatchObject({
            errors: [{ in: "body", field: "" }],
          });
          expect(seen).toEqual([null]);
        },
      );

      it("reaches a route without a schema as bytes", async () => {
        const response = await send("/bodies/raw", post(type));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ bytes: true, got: [1, 2, 3] });
      });
    },
  );

  it("gives the schema undefined where there is no body", async () => {
    const optional = await send("/bodies/optional", { method: "POST" });
    expect(optional.status).toBe(200);
    expect(await optional.json()).toEqual({ got: "nothing" });
    const required = await send("/bodies/strict", { method: "POST" });
    expect(required.status).toBe(400);
    expect(seen).toEqual([undefined, undefined]);
  });

  const multipart = new FormData();
  multipart.set("name", "Ada");
  it.each<[string, RequestInit]>([
    [
      "JSON",
      {
        body: JSON.stringify({ name: "Ada" }),
        headers: { "content-type": "application/json" },
      },
    ],
    ["a form", { body: new URLSearchParams({ name: "Ada" }) }],
    ["multipart", { body: multipart }],
  ])("checks %s as before", async (_name, init) => {
    const response = await send("/bodies/strict", { method: "POST", ...init });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ got: { name: "Ada" } });
    expect(seen).toEqual([{ name: "Ada" }]);
  });

  it("checks text as before", async () => {
    const response = await send("/bodies/text", {
      method: "POST",
      body: "hello",
      headers: { "content-type": "text/plain" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ got: "hello" });
    expect(seen).toEqual(["hello"]);
  });
});
