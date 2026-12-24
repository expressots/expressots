// A replay sends what was recorded: each request goes to a real HTTP server
// through the agent's middleware, is replayed, and the server compares what
// it parsed. Needs `node:sqlite` (Node >= 22.5); on older runtimes recording
// is off and these skip. `resend.spec.ts` covers the same rules without it.

import { describe, it, expect, afterEach, vi } from "vitest";
import express from "express";
import * as fs from "node:fs";
import {
  createServer,
  request as httpRequest,
  type RequestListener,
} from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { gzipSync } from "node:zlib";
import { StudioAgent } from "./agent.js";
import { replay } from "./recording/replay.js";
import type { RecordedExchange, RecordedRequest } from "./types/index.js";

const FORM = "application/x-www-form-urlencoded";
const JSON_TYPE = "application/json";

interface Seen {
  method: string;
  url: string;
  type: string | undefined;
  host: string | undefined;
  body: unknown;
  error?: string;
}

interface Replayed {
  success: boolean;
  error?: string;
  replay?: { statusCode: number; headers: Record<string, string> };
}

interface AgentInside {
  recorder: {
    initialize(): Promise<void>;
    isAvailable(): boolean;
    getRecentExchanges(limit: number): RecordedExchange[];
    close(): void;
  };
  replayRequest(
    id: string,
    socket: { emit(event: string, message: { data: Replayed }): void },
  ): Promise<void>;
}

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const folders = new WeakMap<StudioAgent, string>();

/** An agent that records, on the recordings of an earlier one if given. */
async function recordingAgent(
  earlier?: StudioAgent,
): Promise<StudioAgent | null> {
  let dir = earlier && folders.get(earlier);
  if (!dir) {
    const created = fs.mkdtempSync(path.join(os.tmpdir(), "studio-replay-"));
    // Runs after every agent on it has closed: Windows keeps an open file.
    cleanups.push(() => fs.rmSync(created, { recursive: true, force: true }));
    dir = created;
  }
  const agent = new StudioAgent({ port: 0, dbPath: path.join(dir, "s.db") });
  folders.set(agent, dir);
  const { recorder } = agent as unknown as AgentInside;
  await recorder.initialize();
  cleanups.push(() => recorder.close());
  return recorder.isAvailable() ? agent : null;
}

async function listen(listener: RequestListener): Promise<number> {
  const server = createServer(listener).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  cleanups.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return (server.address() as AddressInfo).port;
}

/** Send bytes as they are; `fetch` would correct them. */
function send(
  port: number,
  method: string,
  headers: Record<string, string>,
  body?: string | Buffer,
  url = "/x",
): Promise<void> {
  return new Promise((resolve, reject) => {
    const length =
      body === undefined || "transfer-encoding" in headers
        ? {}
        : { "content-length": String(Buffer.byteLength(body)) };
    const request = httpRequest(
      { port, method, path: url, headers: { ...headers, ...length } },
      (response) => response.resume().on("end", resolve),
    );
    request.on("error", reject);
    request.end(body);
  });
}

async function replayLast(agent: StudioAgent): Promise<Replayed> {
  const inside = agent as unknown as AgentInside;
  // The exchange is complete one tick after the response has ended.
  await new Promise((resolve) => setTimeout(resolve, 20));
  const [exchange] = inside.recorder.getRecentExchanges(1);
  let answer: Replayed | undefined;
  await inside.replayRequest(exchange.id, {
    emit: (_event, message) => (answer = message.data),
  });
  return answer!;
}

type Parser = "extended" | "simple" | "none";

/** An application that parses, and keeps what it saw of each request. */
async function application(agent: StudioAgent, parser: Parser = "extended") {
  const seen: Seen[] = [];
  const app = express();
  app.use(agent.createMiddleware() as unknown as express.RequestHandler);
  if (parser !== "none") {
    app.use(
      express.json({ strict: false }),
      express.urlencoded({ extended: parser === "extended" }),
      express.text({ type: ["text/*", "application/xml"] }),
    );
  }
  const saw = (request: express.Request, error?: string): void => {
    seen.push({
      method: request.method,
      url: request.originalUrl,
      type: request.headers["content-type"],
      host: request.headers.host,
      body: request.body as unknown,
      ...(error && { error }),
    });
  };
  app.get("/old", (request, response) => {
    saw(request);
    response.redirect("/x");
  });
  app.use((request, response) => {
    saw(request);
    response.json({ ok: true });
  });
  const failed: express.ErrorRequestHandler = (error, request, response, _) => {
    saw(request, String((error as { type?: string }).type));
    response.status(400).end();
  };
  app.use(failed);
  return { seen, port: await listen(app) };
}

const long = "x".repeat(300);

describe("a replayed request", () => {
  it.for<[string, string, Record<string, string>, (string | Buffer)?]>([
    ["a form", "POST", { "content-type": FORM }, "a=1&b=x+y%26z&c=%C3%A9&d="],
    ["repeated names", "POST", { "content-type": FORM }, "a=1&a=2&a=3"],
    [
      "nested names",
      "POST",
      { "content-type": FORM },
      "a[b]=1&a[c][d]=2&list[]=1&two[]=1&two[]=2&rows[0][k]=v&rows[1][k]=w",
    ],
    ["text", "POST", { "content-type": "text/plain" }, 'say "hi"\n1.0'],
    ["text that is JSON", "POST", { "content-type": "text/plain" }, '{"a": 1}'],
    ["XML", "POST", { "content-type": "application/xml" }, "<a b='1'>é</a>"],
    ["0", "POST", { "content-type": JSON_TYPE }, "0"],
    ["false", "POST", { "content-type": JSON_TYPE }, "false"],
    ['""', "POST", { "content-type": JSON_TYPE }, '""'],
    ["null", "POST", { "content-type": JSON_TYPE }, "null"],
    ["{}", "POST", { "content-type": JSON_TYPE }, "{}"],
    ["[]", "POST", { "content-type": JSON_TYPE }, "[]"],
    ["a JSON string", "POST", { "content-type": JSON_TYPE }, '"[1"'],
    ["a JSON object", "PUT", { "content-type": JSON_TYPE }, '{"a":{"b":[1]}}'],
    ["no body", "POST", {}],
    ["no body under a JSON type", "POST", { "content-type": JSON_TYPE }],
    ["GET with a body", "GET", { "content-type": JSON_TYPE }, '{"q":1}'],
    ["HEAD with a body", "HEAD", { "content-type": FORM }, "a=1"],
    [
      "a packed body",
      "POST",
      { "content-type": JSON_TYPE, "content-encoding": "gzip" },
      gzipSync(`{"a":"${long}"}`),
    ],
    [
      "a body in pieces",
      "POST",
      { "content-type": FORM, "transfer-encoding": "chunked" },
      "a=1&b=2",
    ],
    [
      "another charset",
      "POST",
      { "content-type": "text/plain; charset=latin1" },
      Buffer.from("caf\u00e9", "latin1"),
    ],
    ["the name of a mapped host", "POST", { host: "shop.example:8443" }],
  ])("is parsed the same: %s", async ([, method, headers, body], ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { seen, port } = await application(agent);
    agent.updateRuntimeInfo({ appPort: port });

    await send(port, method, headers, body, "/x?p=1&q[]=2");
    const answer = await replayLast(agent);

    expect(answer).toMatchObject({ success: true });
    expect(seen).toHaveLength(2);
    expect(seen[0].error).toBeUndefined();
    const { type: firstType, ...first } = seen[0];
    const { type: secondType, ...second } = seen[1];
    expect(second).toEqual(first);
    // Written again in UTF-8, and says so.
    expect(secondType).toBe(firstType?.replace("latin1", "utf-8"));
  });

  it("is parsed the same by `querystring`, which has no nested names", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { seen, port } = await application(agent, "simple");
    agent.updateRuntimeInfo({ appPort: port });

    await send(port, "POST", { "content-type": FORM }, "a=1&a=2&u[n]=3&l[]=4");
    await replayLast(agent);

    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(seen[0]);
  });

  it("holds `[REDACTED]` for a blanked field, in a form as in JSON", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { seen, port } = await application(agent);
    agent.updateRuntimeInfo({ appPort: port });

    const headers = { authorization: "Bearer abc" };
    for (const [type, body] of [
      [FORM, "user=ada&password=abc"],
      [JSON_TYPE, '{"user":"ada","password":"abc"}'],
    ]) {
      seen.length = 0;
      await send(port, "POST", { ...headers, "content-type": type }, body);
      await replayLast(agent);
      expect(seen.map(({ body }) => body)).toEqual([
        { user: "ada", password: "abc" },
        { user: "ada", password: "[REDACTED]" },
      ]);
    }
  });

  it("is not sent when it was a multipart form, and says why", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { seen, port } = await application(agent);
    agent.updateRuntimeInfo({ appPort: port });

    await send(
      port,
      "POST",
      { "content-type": "multipart/form-data; boundary=x" },
      '--x\r\ncontent-disposition: form-data; name="a"\r\n\r\n1\r\n--x--\r\n',
    );

    expect(await replayLast(agent)).toEqual({
      success: false,
      error:
        "The files of a multipart/form-data request are not recorded, so it cannot be sent again as it was: send it from its form or client.",
    });
    expect(seen).toHaveLength(1);
  });

  it("goes to the port that requests come in on", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { seen, port } = await application(agent);
    const elsewhere: unknown[] = [];
    const other = await listen((request, response) => {
      elsewhere.push(request.url);
      response.end();
    });

    await send(port, "POST", { host: `localhost:${other}` });
    expect(await replayLast(agent)).toMatchObject({ success: true });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(seen[0]);
    expect(elsewhere).toEqual([]);
  });

  it("goes to the port of the server that Bun hands over", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { seen, port } = await application(agent);
    const server = { port, requestIP: () => null };
    const handler = agent.wrapFetch(
      async (_request: Request, _server: unknown) => new Response("ok"),
    );

    await handler(new Request("http://localhost:1/bun"), server);
    expect(await replayLast(agent)).toMatchObject({ success: true });
    expect(seen.map(({ url }) => url)).toEqual(["/bun"]);
  });

  it("goes to `PORT`, or is refused, while no other port is known", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { seen, port } = await application(agent);
    const handler = agent.wrapFetch(async () => new Response("ok"));
    await handler(
      new Request("http://localhost/deno", {
        headers: { host: `localhost:${port}` },
      }),
    );

    vi.stubEnv("PORT", undefined);
    cleanups.push(() => vi.unstubAllEnvs());
    const { success, error } = await replayLast(agent);
    expect(success).toBe(false);
    expect(error).toMatch(/port .* not known.*`appPort`.*PORT variable\.$/);
    expect(seen).toEqual([]);

    vi.stubEnv("PORT", String(port));
    expect(await replayLast(agent)).toMatchObject({ success: true });
    expect(seen.map(({ url }) => url)).toEqual(["/deno"]);
  });

  it("needs one request after a restart, and says so", async (ctx) => {
    const first = await recordingAgent();
    if (!first) return ctx.skip();
    vi.stubEnv("PORT", undefined);
    cleanups.push(() => vi.unstubAllEnvs());
    await send((await application(first)).port, "GET", {}, undefined, "/old");

    // The agent of the next run reads the same recordings.
    const agent = await recordingAgent(first);
    const { seen, port } = await application(agent!);
    expect(await replayLast(agent!)).toMatchObject({
      success: false,
      error: expect.stringMatching(
        /`appPort`.* PORT variable\. One request to the application is enough/,
      ) as string,
    });
    expect(seen).toEqual([]);

    await send(port, "GET", {}, undefined, "/first");
    expect(await replayLast(agent!)).toMatchObject({ success: true });
    expect(seen.map(({ url }) => url)).toEqual(["/first", "/first"]);
  });

  it("asks for the port alone when a request did not tell it", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    vi.stubEnv("PORT", undefined);
    cleanups.push(() => vi.unstubAllEnvs());
    const server = createServer(
      express().use(
        agent.createMiddleware() as unknown as express.RequestHandler,
        (_request, response) => void response.end(),
      ),
    );
    // As on a Unix socket, which has no port.
    server.on("connection", (socket) =>
      Object.defineProperty(socket, "localPort", { value: undefined }),
    );
    await new Promise<void>((resolve) => server.listen(0, resolve));
    cleanups.push(() => server.close());
    await send((server.address() as AddressInfo).port, "GET", {});

    const { error } = await replayLast(agent);
    expect(error).toMatch(/not known.*PORT variable\.$/);
  });

  it("is sent when its chunked body was empty", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { seen, port } = await application(agent);

    await send(port, "POST", { "transfer-encoding": "chunked" });
    expect(await replayLast(agent)).toMatchObject({ success: true });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(seen[0]);
  });

  it("does not follow a redirect, which is the answer", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { seen, port } = await application(agent);
    agent.updateRuntimeInfo({ appPort: port });

    await send(port, "GET", {}, undefined, "/old");
    const answer = await replayLast(agent);

    expect(answer.replay).toMatchObject({
      statusCode: 302,
      headers: { location: "/x" },
    });
    expect(seen.map(({ url }) => url)).toEqual(["/old", "/old"]);
  });

  it.for([
    [FORM, "a=1&a=2&b[c]=x+y"],
    [FORM, "123"],
    ["text/plain", "1.0"],
    [JSON_TYPE, "0"],
    [JSON_TYPE, '"hi"'],
    [JSON_TYPE, "{ not json"],
    [JSON_TYPE, ""],
  ])(
    "through wrapFetch() has the same text: %s %s",
    async ([type, body], ctx) => {
      const agent = await recordingAgent();
      if (!agent) return ctx.skip();
      const texts: Array<[string | null, string]> = [];
      const handler = agent.wrapFetch(async (request: Request) => {
        texts.push([request.headers.get("content-type"), await request.text()]);
        return new Response("ok");
      });
      const port = await listen(async (incoming, outgoing) => {
        const chunks: Buffer[] = [];
        for await (const chunk of incoming) chunks.push(chunk as Buffer);
        const response = await handler(
          new Request(`http://app.test${incoming.url}`, {
            method: incoming.method,
            headers: incoming.headers as Record<string, string>,
            body: Buffer.concat(chunks),
          }),
        );
        outgoing.end(await response.text());
      });
      agent.updateRuntimeInfo({ appPort: port });

      await send(port, "POST", { "content-type": type }, body);
      expect(await replayLast(agent)).toMatchObject({ success: true });
      expect(texts).toHaveLength(2);
      expect(texts[1]).toEqual(texts[0]);
    },
  );
});

describe("replay()", () => {
  const recorded = (request: Partial<RecordedRequest>): RecordedRequest =>
    ({ method: "GET", path: "/", headers: {}, ...request }) as RecordedRequest;

  it("sends path and query of an address to the application itself", async () => {
    const urls: Array<string | undefined> = [];
    const port = await listen((request, response) => {
      urls.push(request.url, request.headers.host);
      response.writeHead(200, { "content-encoding": "gzip" });
      response.end(gzipSync("packed"));
    });

    const answer = await replay(
      recorded({
        url: "http://shop.example/a?b=1&token=[REDACTED]",
        headers: { host: "shop.example" },
      }),
      port,
      AbortSignal.timeout(5000),
    );

    expect(urls).toEqual(["/a?b=1", "shop.example"]);
    expect(answer).toMatchObject({ status: 200, text: "packed" });
  });

  it.each([true, false])(
    "gives up on an answer that does not end (begun: %s)",
    async (begun) => {
      const port = await listen((_request, response) => {
        if (begun) response.write("data: 1\n\n");
      });

      await expect(
        replay(recorded({ url: "/events" }), port, AbortSignal.timeout(100)),
      ).rejects.toMatchObject({ name: "AbortError" });
    },
  );
});
