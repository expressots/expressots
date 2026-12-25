// The content type of a string the framework sends for the application: what
// a handler has set is what the client receives, on Express 5.2.1 and 5.3.0.
//
// Real applications are started and sent requests over HTTP.

import "reflect-metadata";
import { createTestApp, CreateModule, Logger, type TestAppResult } from "@expressots/core";
import express, { type Response } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { AppExpress } from "./application-express";
import { controller, Get, param, response } from "./express-utils/decorators";
import { HttpContent } from "./express-utils/content/httpContent";
import { HttpResponseMessage } from "./express-utils/httpResponseMessage";
import { createMicroAPI } from "./micro-api/application-express-micro";
import { createProxy } from "./micro-api/gateway/service-proxy";
import { micro } from "./micro-api/micro";

const TEXT = "<b>text</b>";
const HTML = "text/html; charset=utf-8";

/** What a handler sets, and what the client receives with a string. */
const CASES: Record<string, { set?: string | Array<string>; sent: string }> = {
  list: { set: ["text/plain"], sent: "text/plain; charset=utf-8" },
  "list-with-charset": { set: ["text/csv; charset=utf-8"], sent: "text/csv; charset=utf-8" },
  "list-of-two": { set: ["text/plain", "text/csv"], sent: "text/plain; charset=utf-8" },
  "empty-list": { set: [], sent: HTML },
  empty: { set: "", sent: HTML },
  normal: { set: "text/plain", sent: "text/plain; charset=utf-8" },
  none: { sent: HTML },
};
const NAMES = Object.keys(CASES);

function setType(res: Response, name: string): void {
  const { set } = CASES[name];
  if (set !== undefined) res.setHeader("Content-Type", set);
}

class TextContent extends HttpContent {
  async readAsync(): Promise<string> {
    return TEXT;
  }
}

@controller("/types")
class TypesController {
  @Get("/string/:name") string(@param("name") name: string, @response() res: Response): string {
    setType(res, name);
    return TEXT;
  }
  @Get("/later/:name") async later(
    @param("name") name: string,
    @response() res: Response,
  ): Promise<string> {
    setType(res, name);
    return TEXT;
  }
  @Get("/message/:name") message(
    @param("name") name: string,
    @response() res: Response,
  ): HttpResponseMessage {
    setType(res, name);
    const message = new HttpResponseMessage(200);
    message.content = new TextContent();
    return message;
  }
  @Get("/buffer") buffer(@response() res: Response): Buffer {
    res.setHeader("Content-Type", ["image/png"]);
    return Buffer.from("png");
  }
}

class App extends AppExpress {
  constructor() {
    super();
    this.configContainer([CreateModule([TypesController])]);
  }
  globalConfiguration(): void {}
  async configureServices(): Promise<void> {}
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

const url = (server: Server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const listen = (server: Server) => new Promise<void>((done) => server.listen(0, () => done()));

async function get(address: string): Promise<{ type: string | null; text: string }> {
  const answer = await fetch(address);
  expect(answer.status).toBe(200);
  return { type: answer.headers.get("content-type"), text: await answer.text() };
}

let app: TestAppResult;
const servers: Array<Server> = [];
/** Where each kind of application answers `/<name of the case>`. */
const bases: Record<string, string> = {};

beforeAll(async () => {
  jest.spyOn(Logger.prototype, "info").mockImplementation(() => {});

  app = await createTestApp(App, { autoCleanup: false });
  for (const kind of ["string", "later", "message"]) {
    bases[kind] = `${app.baseUrl}/types/${kind}`;
  }

  const microApp = micro({ showBanner: false });
  microApp.get("/:name", (req, res) => {
    setType(res, req.params.name as string);
    return TEXT;
  });
  await microApp.listen(0);
  servers.push(microApp.getHttpServer()!);
  bases.micro = url(microApp.getHttpServer()!);

  const api = createMicroAPI();
  const built = api.build();
  built.Route.get("/:name", (req, res) => {
    setType(res, req.params.name as string);
    return TEXT;
  });
  await built.listen(0);
  servers.push(api.getHttpServer());
  bases.microApi = url(api.getHttpServer());

  // The service behind the proxy writes its headers as they are.
  const service = createServer((req, res) => {
    setType(res as Response, req.url!.slice(1));
    res.end(TEXT);
  });
  await listen(service);
  const gateway = createServer(express().use(createProxy({ target: url(service) }).handler()));
  await listen(gateway);
  servers.push(service, gateway);
  bases.proxy = url(gateway);
});

afterAll(async () => {
  await app.cleanup();
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
  jest.restoreAllMocks();
});

describe.each([
  ["string", "a string"],
  ["later", "a promise of a string"],
  ["message", "a response message"],
  ["micro", "a string, in micro()"],
  ["microApi", "a string, in createMicroAPI()"],
])("a handler that returns %s (%s)", (kind) => {
  it.each(NAMES)("content type: %s", async (name) => {
    expect(await get(`${bases[kind]}/${name}`)).toEqual({ type: CASES[name].sent, text: TEXT });
  });
});

// A list with several types is one header line each, which a client joins.
it.each(["list", "list-with-charset", "empty", "normal", "none"])(
  "the proxy passes on the content type of the service: %s",
  async (name) => {
    expect(await get(`${bases.proxy}/${name}`)).toEqual({ type: CASES[name].sent, text: TEXT });
  },
);

it("leaves the type of a buffer as it was set", async () => {
  expect((await get(`${app.baseUrl}/types/buffer`)).type).toBe("image/png");
});
