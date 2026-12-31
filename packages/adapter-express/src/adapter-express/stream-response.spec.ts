// @StreamResponse() does not send what a handler returns as a stream: an async
// iterator was answered with 200 and `{}`. It is refused, with the fix.

import "reflect-metadata";
import { CreateModule, Logger } from "@expressots/core";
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

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([StreamController])]);
  globalConfiguration(): void {
    void this.modules;
  }
  async configureServices(): Promise<void> {}
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

describe("a route with @StreamResponse()", () => {
  let app: App;
  let server: Server;
  let logged: jest.SpyInstance;

  beforeAll(async () => {
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
    app = new App();
    server = createServer(await app.getRequestListener());
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  });
  afterAll(async () => {
    await new Promise((done) => server.close(done));
    await app.stop();
    jest.restoreAllMocks();
  });

  const get = async (path: string) => {
    const { port } = server.address() as AddressInfo;
    const answer = await fetch(`http://127.0.0.1:${port}/stream/${path}`);
    return { status: answer.status, text: await answer.text() };
  };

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
