// The content type of what a handler returns and the framework sends: the
// type the handler has set is what the client receives, for every kind of
// value, on Express 5.2.1 and 5.3.0.
//
// Real applications are started and sent requests over HTTP.

import "reflect-metadata";
import { createTestApp, CreateModule, Logger, type TestAppResult } from "@expressots/core";
import express, { type Request, type Response } from "express";
import { createServer, get as request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { AppExpress } from "./application-express";
import { controller, Get, Render, request as req, response } from "./express-utils/decorators";
import { HttpContent } from "./express-utils/content/httpContent";
import { HttpResponseMessage } from "./express-utils/httpResponseMessage";
import { createMicroAPI } from "./micro-api/application-express-micro";
import { createProxy } from "./micro-api/gateway/service-proxy";
import { micro } from "./micro-api/micro";

const HTML = "text/html; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";
const BINARY = "application/octet-stream";

/** What a handler sets, and the type the client receives, without charset. */
const SET: Record<string, { set?: string | Array<string>; sent?: string }> = {
  list: { set: ["text/plain"], sent: "text/plain" },
  listOfJson: { set: ["application/json"], sent: "application/json" },
  listOfProblem: { set: ["application/problem+json"], sent: "application/problem+json" },
  listWithCharset: { set: ["text/csv; charset=utf-8"], sent: "text/csv" },
  listOfTwo: { set: ["text/plain", "text/csv"], sent: "text/plain" },
  normal: { set: "text/plain", sent: "text/plain" },
  // Without a type, Express sets its default for the value.
  emptyList: { set: [] },
  listOfEmpty: { set: [""] },
  empty: { set: "" },
  none: {},
};

/** What a handler returns. */
const VALUES: Record<string, unknown> = {
  string: "<b>text</b>",
  object: { a: "<b>" },
  array: ["<b>"],
  number: 5,
  boolean: false,
  null: null,
  buffer: Buffer.from("bytes"),
  bytes: new Uint8Array([98, 121]),
};

function answer(request: Request, response: Response): unknown {
  const { set } = SET[request.params.set as string];
  if (set !== undefined) response.setHeader("Content-Type", set);
  return VALUES[request.params.value as string];
}

class Content extends HttpContent {
  constructor(private readonly value: unknown) {
    super();
  }
  async readAsync(): Promise<string> {
    return this.value as string;
  }
}

@controller("/")
class ValuesController {
  @Get("/returned/:value/:set") returned(@req() req: Request, @response() res: Response): unknown {
    return answer(req, res);
  }
  @Get("/promised/:value/:set") async promised(
    @req() req: Request,
    @response() res: Response,
  ): Promise<unknown> {
    return answer(req, res);
  }
  @Get("/message/:value/:set") message(
    @req() req: Request,
    @response() res: Response,
  ): HttpResponseMessage {
    const message = new HttpResponseMessage(200);
    message.content = new Content(answer(req, res));
    return message;
  }
  /** This file is the template, and the engine gives a fixed text for it. */
  @Get("/view/:value/:set")
  @Render("returned-value-type.spec.ts")
  view(@req() req: Request, @response() res: Response): object {
    res.app.set("views", __dirname);
    res.app.engine("ts", (_path, _data, done) => done(null, VALUES.string as string));
    answer(req, res);
    return {};
  }
}

class App extends AppExpress {
  constructor() {
    super();
    this.configContainer([CreateModule([ValuesController])]);
  }
  globalConfiguration(): void {}
  async configureServices(): Promise<void> {}
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

const url = (server: Server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const listen = (server: Server) => new Promise<void>((done) => server.listen(0, () => done()));

/** The body, and every content type line that was sent. */
const get = (address: string) =>
  new Promise<{ types: Array<string>; body: string }>((resolve, reject) => {
    request(address, { agent: false }, (response) => {
      let body = "";
      response.setEncoding("utf8").on("data", (piece: string) => (body += piece));
      response.on("end", () =>
        resolve({ types: response.headersDistinct["content-type"] ?? [], body }),
      );
    }).on("error", reject);
  });

let app: TestAppResult;
const servers: Array<Server> = [];
/** Where each way to answer is found, before `/<value>/<set>`. */
const bases: Record<string, string> = {};

beforeAll(async () => {
  jest.spyOn(Logger.prototype, "info").mockImplementation(() => {});

  app = await createTestApp(App, { autoCleanup: false });
  for (const way of ["returned", "promised", "message", "view"]) {
    bases[way] = `${app.baseUrl}/${way}`;
  }

  const microApp = micro({ showBanner: false });
  microApp.get("/:value/:set", answer);
  await microApp.listen(0);
  servers.push(microApp.getHttpServer()!);
  bases.micro = url(microApp.getHttpServer()!);

  const api = createMicroAPI();
  const built = api.build();
  built.Route.get("/:value/:set", answer);
  await built.listen(0);
  servers.push(api.getHttpServer());
  bases.microApi = url(api.getHttpServer());

  // The service behind the proxy writes its headers as they are.
  const service = createServer((req, res) => {
    const { set } = SET[req.url!.split("/")[2]];
    if (set !== undefined) res.setHeader("Content-Type", set);
    res.end(VALUES.string);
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

const JSON_VALUES = ["object", "array", "number", "boolean"];
/** Each way to answer, a value, and Express's default type for the value. */
const ROWS: Array<[way: string, value: string, byDefault: string]> = [
  ...["returned", "promised", "message"].flatMap((way) => [
    [way, "string", HTML] as [string, string, string],
    ...JSON_VALUES.map((value) => [way, value, JSON_TYPE] as [string, string, string]),
    [way, "buffer", BINARY] as [string, string, string],
    [way, "bytes", BINARY] as [string, string, string],
  ]),
  // These two send all but a string as JSON, a buffer too.
  ...["micro", "microApi"].flatMap((way) => [
    [way, "string", HTML] as [string, string, string],
    ...[...JSON_VALUES, "null", "buffer"].map(
      (value) => [way, value, JSON_TYPE] as [string, string, string],
    ),
  ]),
  ["view", "string", HTML],
];

it.each(ROWS)("%s: %s keeps its type, and is %s without one", async (way, value, byDefault) => {
  const isBinary = byDefault === BINARY;
  const expected: Record<string, Array<string>> = {};
  const received: Record<string, Array<string>> = {};
  for (const [name, { set, sent }] of Object.entries(SET)) {
    const asSet = Array.isArray(set) ? set[0] : set;
    expected[name] = [!sent ? byDefault : isBinary ? asSet! : `${sent}; charset=utf-8`];
    const { types, body } = await get(`${bases[way]}/${value}/${name}`);
    received[name] = types;
    const returned = VALUES[value];
    const isText = typeof returned === "string";
    expect(body).toBe(
      isText
        ? returned
        : isBinary
          ? Buffer.from(returned as Buffer).toString()
          : JSON.stringify(returned),
    );
  }
  expect(received).toEqual(expected);
});

it("a message without content has the type that was set, or none", async () => {
  const types: Record<string, string | undefined> = {};
  for (const name of Object.keys(SET)) {
    const answer = await get(`${bases.message}/null/${name}`);
    expect(answer.body).toBe("");
    // Express 5.2.1 adds a charset here, and 5.3.0 does not.
    types[name] = answer.types.join().split(";")[0];
  }
  expect(types).toEqual(
    Object.fromEntries(Object.entries(SET).map(([name, { sent }]) => [name, sent ?? ""])),
  );
});

// A list of two is one header line each, which the proxy receives joined, and
// a list without a type is no header.
it("the proxy passes on the content type of the service", async () => {
  for (const [name, { sent }] of Object.entries(SET)) {
    if (name === "listOfTwo") continue;
    expect([name, (await get(`${bases.proxy}/string/${name}`)).types]).toEqual([
      name,
      [sent ? `${sent}; charset=utf-8` : HTML],
    ]);
  }
});
