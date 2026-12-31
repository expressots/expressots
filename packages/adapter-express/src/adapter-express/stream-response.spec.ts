// @StreamResponse() does not send what a handler returns as a stream: an async
// iterator was answered with 200 and `{}`. It is refused, with the fix, unless a
// formatter of the application gets it.

import "reflect-metadata";
import {
  type ContentNegotiationOptions,
  CreateModule,
  type IContentFormatter,
  Logger,
  XmlFormatter,
} from "@expressots/core";
import type { Response } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { AppExpress } from "./application-express";
import { StreamResponse } from "./express-utils/content-negotiation-decorators";
import { controller, Get, response } from "./express-utils/decorators";

async function* rows() {
  yield "a\n";
  yield "b\n";
}

/** A page of results, as API clients give it: data that can be iterated too. */
class Page {
  data = [1, 2];
  async *[Symbol.asyncIterator]() {
    yield* this.data;
  }
}

@controller("/stream")
class StreamController {
  @StreamResponse() @Get("/iterator") iterator() {
    return rows();
  }
  @StreamResponse() @Get("/own") own() {
    return { [Symbol.asyncIterator]: () => rows() };
  }
  @StreamResponse() @Get("/node") node() {
    return Readable.from(rows());
  }
  @StreamResponse() @Get("/written") async written(@response() res: Response) {
    await pipeline(Readable.from(rows()), res.type("text/plain"));
  }
  @StreamResponse() @Get("/list") list() {
    return [1, 2];
  }
  @StreamResponse() @Get("/page") page() {
    return new Page();
  }
  @StreamResponse() @Get("/null") nothing(): null {
    return null;
  }
}

/** Formatters of an application: their `format()` can wait, so they can read a stream. */
class LinesFormatter implements IContentFormatter {
  canFormat = (type: string) => type === "text/x-lines";
  getContentType = () => "text/x-lines";
  getSupportedTypes = () => ["text/x-lines"];
  async format(data: unknown): Promise<string> {
    let text = "";
    for await (const line of data as AsyncIterable<string>) text += line;
    return text;
  }
}
class OwnXmlFormatter extends XmlFormatter {
  override format(data: unknown): string {
    return new LinesFormatter().format(data) as unknown as string;
  }
}

let negotiation: ContentNegotiationOptions | undefined;

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([StreamController])]);
  globalConfiguration(): void {
    void this.modules;
  }
  async configureServices(): Promise<void> {
    if (negotiation) this.Middleware.addContentNegotiation(negotiation);
  }
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

let app: App;
let server: Server;
let logged: jest.SpyInstance;

const start = async (options?: ContentNegotiationOptions) => {
  negotiation = options;
  logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
  jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  app = new App();
  server = createServer(await app.getRequestListener());
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
};
const stop = async () => {
  await new Promise((done) => server.close(done));
  await app.stop();
  jest.restoreAllMocks();
};
const get = async (path: string, accept = "*/*") => {
  const { port } = server.address() as AddressInfo;
  const answer = await fetch(`http://127.0.0.1:${port}/stream/${path}`, { headers: { accept } });
  return { status: answer.status, text: await answer.text() };
};

describe("a route with @StreamResponse()", () => {
  beforeAll(() => start());
  afterAll(stop);

  it.each(["iterator", "own", "node"])("refuses a returned %s, and names the fix", async (path) => {
    logged.mockClear();
    const { status, text } = await get(path);
    expect(status).toBe(500);
    expect(JSON.parse(text)).toMatchObject({
      errorCode: "EXP2002",
      detail: expect.stringContaining(`StreamController.${path} has @StreamResponse()`),
    });
    expect(JSON.stringify(logged.mock.calls.map((call) => String(call[2])))).toContain(
      "await pipeline(Readable.from(rows)",
    );
  });

  it("sends what the handler writes, as the fix says", async () => {
    expect(await get("written")).toEqual({ status: 200, text: "a\nb\n" });
  });

  it("sends any other value as before", async () => {
    expect(await get("list")).toEqual({ status: 200, text: "[1,2]" });
    expect(await get("page")).toEqual({ status: 200, text: '{"data":[1,2]}' });
    expect((await get("null")).status).toBe(404);
  });
});

describe("a route with @StreamResponse() and content negotiation", () => {
  beforeAll(() => start({ customFormatters: [LinesFormatter, OwnXmlFormatter] }));
  afterAll(stop);

  it.each(["iterator", "own", "node"])(
    "gives a returned %s to a formatter of the application",
    async (path) => {
      const lines = { status: 200, text: "a\nb\n" };
      expect(await get(path, "text/x-lines")).toEqual(lines);
      // One that extends a formatter of the framework is the application's too.
      expect(await get(path, "application/xml")).toEqual(lines);
    },
  );

  it.each(["application/json", "text/csv", "application/yaml", "text/plain"])(
    "refuses it where the framework's own formatter would write %s",
    async (accept) => {
      const { status, text } = await get("iterator", accept);
      expect(status).toBe(500);
      expect(JSON.parse(text)).toMatchObject({ errorCode: "EXP2002" });
    },
  );

  it("sends any other value as before", async () => {
    expect(await get("page", "application/json")).toEqual({ status: 200, text: '{"data":[1,2]}' });
  });
});

describe("a route with @StreamResponse() and strict content negotiation", () => {
  beforeAll(() => start({ customFormatters: [LinesFormatter], strictMode: true }));
  afterAll(stop);

  it("answers 406 to a type that nothing writes, and refuses for the framework's own", async () => {
    expect((await get("iterator", "image/png")).status).toBe(406);
    expect((await get("iterator", "application/xml")).status).toBe(500);
  });
});
