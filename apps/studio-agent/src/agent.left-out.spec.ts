// A body that is not recorded leaves its reason with the exchange, and a
// replay says so. Needs `node:sqlite` (Node >= 22.5); on older runtimes
// recording is off and these skip.

import { afterEach, describe, expect, it } from "vitest";
import express from "express";
import * as fs from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { StudioAgent } from "./agent.js";
import { RequestRecorder } from "./recording/request-recorder.js";
import type { RecordedExchange } from "./types/index.js";

interface AgentInside {
  recorder: RequestRecorder;
  replayRequest(id: string, socket: unknown): Promise<void>;
}

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function database(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-left-out-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "studio.db");
}

async function recordingAgent(): Promise<StudioAgent | null> {
  const agent = new StudioAgent({ port: 0, dbPath: database() });
  const { recorder } = agent as unknown as AgentInside;
  await recorder.initialize();
  cleanups.push(() => recorder.close());
  return recorder.isAvailable() ? agent : null;
}

/** The newest exchange, once its response is stored. */
async function last(agent: StudioAgent): Promise<RecordedExchange> {
  const { recorder } = agent as unknown as AgentInside;
  for (let i = 0; i < 100; i++) {
    const [exchange] = recorder.getRecentExchanges(1);
    if (exchange?.response.statusCode) {
      // Both ways to read it give the same.
      expect(recorder.getExchange(exchange.id)).toEqual(exchange);
      return exchange;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("nothing was recorded");
}

const JSON_TYPE = { "content-type": "application/json" };
const BINARY = { "content-type": "application/octet-stream" };
const CHUNKED = { "transfer-encoding": "chunked" };
const large = `"${"a".repeat(1024 * 1024)}"`;
const broken = (): ReadableStream =>
  new ReadableStream({ pull: (stream) => stream.error(new Error("gone")) });

describe("a body that wrapFetch() does not record", () => {
  it.for<[string, RequestInit & { duplex?: "half" }, string | undefined]>([
    ["binary", { headers: BINARY, body: "\0" }, "type"],
    ["of a type not named", { body: Buffer.from("\0") }, undefined],
    [
      "of a type not named, with its length",
      { headers: { "content-length": "1" }, body: Buffer.from("\0") },
      "type",
    ],
    [
      "packed",
      {
        headers: { ...JSON_TYPE, "content-encoding": "gzip" },
        body: gzipSync("{}"),
      },
      "packed",
    ],
    ["over 1 MiB", { headers: JSON_TYPE, body: large }, "size"],
    [
      "over 1 MiB by its length",
      { headers: { ...JSON_TYPE, "content-length": "1048577" }, body: large },
      "size",
    ],
    [
      "broken off",
      { headers: JSON_TYPE, body: broken(), duplex: "half" },
      "failed",
    ],
    ["recorded", { headers: JSON_TYPE, body: "{}" }, undefined],
    ["absent", {}, undefined],
    ["absent under a type", { headers: BINARY }, undefined],
  ])("%s, in a request", async ([, init, reason], ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const handler = agent.wrapFetch(async () => new Response("ok"));
    await handler(new Request("http://app.test/", { method: "POST", ...init }));

    const { request, response } = await last(agent);
    expect(request.bodyLeftOut).toBe(reason);
    if (reason) expect(request.body).toBeUndefined();
    expect(response).not.toHaveProperty("bodyLeftOut");
  });

  it.for<[string, () => Response, string | undefined]>([
    ["binary", () => new Response("\0", { headers: BINARY }), "type"],
    [
      "a stream of events",
      () =>
        new Response("data: 1\n\n", {
          headers: { "content-type": "text/event-stream; charset=utf-8" },
        }),
      "stream",
    ],
    ["over 1 MiB", () => new Response(large, { headers: JSON_TYPE }), "size"],
    ["recorded", () => new Response("{}", { headers: JSON_TYPE }), undefined],
    ["absent", () => new Response(null, { status: 204 }), undefined],
  ])("%s, in a response", async ([, answer, reason], ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    await agent.wrapFetch(async () => answer())(new Request("http://app.test"));

    const { response } = await last(agent);
    expect(response.bodyLeftOut).toBe(reason);
    if (reason) expect(response.body).toBeUndefined();
  });
});

/** The first bytes of an image, which are no text. */
const PNG = Buffer.from("89504e470d0a1a0a", "hex");

/** An Express application that records, and what it was asked for. */
async function application(agent: StudioAgent) {
  const app = express();
  const asked: string[] = [];
  app.use(agent.createMiddleware() as unknown as express.RequestHandler);
  app.use((request, _response, next) => {
    asked.push(request.url);
    next();
  });
  app.use(
    express.json(),
    express.urlencoded(),
    express.raw({ type: "image/png" }),
  );
  app.use("/stream", (_request, response) => {
    Readable.from(["a", "b"]).pipe(response);
  });
  app.use("/packed", (_request, response) => {
    response.setHeader("content-encoding", "gzip");
    Readable.from([gzipSync("a")]).pipe(response);
  });
  app.use("/empty", (_request, response) => {
    response.writeHead(302, { location: "/" });
    response.end();
  });
  app.use("/pieces", (_request, response) => {
    response.write('{"a":');
    response.end("1}");
  });
  app.use("/failed-write", (_request, response) => {
    response.write({ a: 1 });
  });
  app.use("/binary-pieces", (_request, response) => {
    response.write(PNG.subarray(0, 4));
    response.end(PNG.subarray(4));
  });
  app.use("/binary", (_request, response) => {
    response.type("png").send(PNG);
  });
  app.use("/packed-whole", (_request, response) => {
    response.setHeader("content-encoding", "gzip");
    response.end(gzipSync("a"));
  });
  app.use("/latin1", (_request, response) => {
    response.end("\xff\xfe", "latin1");
  });
  app.use("/base64", (_request, response) => {
    response.end("aGk=", "base64");
  });
  app.use("/bytes", (_request, response) => {
    response.end(new Uint8Array([104, 105]));
  });
  app.use("/callback", (_request, response) => {
    response.end(() => undefined);
  });
  app.use("/twice", (_request, response) => {
    response.end("a");
    response.end();
  });
  app.use("/text", (_request, response) => void response.send("grüße"));
  app.use("/long", (_request, response) => {
    response.json({ a: "ü".repeat(2000) });
  });
  app.use("/no-content", (_request, response) => {
    response.status(204).send();
  });
  // Written by the package `send`, as `res.sendFile()` is.
  app.use("/file", express.static(fileURLToPath(import.meta.url)));
  app.use((_request, response) => void response.json({ ok: true }));
  const server = createServer(app).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  cleanups.push(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  const send = (
    url: string,
    method = "GET",
    headers: Record<string, string> = {},
    body?: string,
  ): Promise<void> =>
    new Promise((resolve, reject) => {
      httpRequest({ port, path: url, method, headers }, (response) =>
        response.resume().on("end", resolve),
      )
        .on("error", reject)
        .end(body);
    });
  return { asked, send };
}

describe("a body that the Express middleware does not record", () => {
  it.for<[string, Record<string, string>, string | undefined, string?]>([
    ["read as raw bytes", { "content-type": "image/png" }, "raw", "\0"],
    ["that no parser read", { "content-type": "text/plain" }, "unread", "a"],
    ["recorded", JSON_TYPE, undefined, "{}"],
    ["absent", {}, undefined],
    ["absent under a type", JSON_TYPE, undefined],
    ["chunked, that no parser read", CHUNKED, "unread", "a"],
    ["chunked and empty", CHUNKED, undefined],
    [
      "chunked and empty, read as a form",
      { ...CHUNKED, "content-type": "application/x-www-form-urlencoded" },
      undefined,
    ],
    [
      "chunked and empty, read as raw bytes",
      { ...CHUNKED, "content-type": "image/png" },
      undefined,
    ],
  ])("%s, in a request", async ([, headers, reason, body], ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    await (await application(agent)).send("/", "POST", headers, body);

    const { request, response } = await last(agent);
    expect(request.bodyLeftOut).toBe(reason);
    if (reason) expect(request.body).toBeUndefined();
    expect(response).not.toHaveProperty("bodyLeftOut");
  });

  it.for<[string, string, string | undefined]>([
    ["/stream", "GET", "stream"],
    ["/stream", "HEAD", undefined],
    ["/packed", "GET", "packed"],
    ["/empty", "GET", undefined],
    ["/", "GET", undefined],
  ])("in the response of %s to %s", async ([url, method, reason], ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    await (await application(agent)).send(url, method);
    expect((await last(agent)).response.bodyLeftOut).toBe(reason);
  });

  it.for<[string, string, string]>([
    ["/pieces", "GET", "stream"],
    ["/binary-pieces", "GET", "stream"],
    ["/file", "GET", "stream"],
    ["/binary", "GET", "type"],
    ["/latin1", "GET", "type"],
    ["/packed-whole", "GET", "packed"],
  ])("left out of %s to %s: %s", async ([url, method, reason], ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    await (await application(agent)).send(url, method);

    const { response } = await last(agent);
    expect(response.bodyLeftOut).toBe(reason);
    expect(response.body).toBeUndefined();
  });

  it.for<[string, string, unknown]>([
    ["/", "GET", { ok: true }],
    ["/long", "GET", { a: "ü".repeat(2000) }],
    ["/text", "GET", "grüße"],
    ["/base64", "GET", "hi"],
    ["/bytes", "GET", "hi"],
    ["/twice", "GET", "a"],
    ["/callback", "GET", undefined],
    ["/no-content", "GET", undefined],
    ["/empty", "GET", undefined],
    ["/pieces", "HEAD", undefined],
    ["/binary", "HEAD", undefined],
    ["/file", "HEAD", undefined],
  ])("recorded of %s to %s", async ([url, method, body], ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    await (await application(agent)).send(url, method);

    const { response } = await last(agent);
    expect(response.body).toEqual(body);
    expect(response).not.toHaveProperty("bodyLeftOut");
  });

  it("is not the whole answer after a write that threw", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    await (await application(agent)).send("/failed-write");

    const { response } = await last(agent);
    expect(response.statusCode).toBe(500);
    expect(response.body).toContain("<title>Error</title>");
    expect(response).not.toHaveProperty("bodyLeftOut");
  });

  it("is named by a replay, which sends nothing", async (ctx) => {
    const agent = await recordingAgent();
    if (!agent) return ctx.skip();
    const { asked, send } = await application(agent);
    await send("/upload", "POST", { "content-type": "image/png" }, "\0");
    const { id } = await last(agent);

    let answer: unknown;
    await (agent as unknown as AgentInside).replayRequest(id, {
      emit: (_event: string, message: { data: unknown }) =>
        (answer = message.data),
    });
    expect(answer).toMatchObject({
      success: false,
      error:
        "The body was not recorded: the application read it as raw bytes. Send the request from its client instead.",
    });
    expect(asked).toEqual(["/upload"]);
  });
});

describe("a database of an earlier version", () => {
  it("opens with all its exchanges, and takes new ones", async (ctx) => {
    const file = database();
    const first = new RequestRecorder(file);
    await first.initialize();
    cleanups.push(() => first.close());
    if (!first.isAvailable()) return ctx.skip();
    const add = (recorder: RequestRecorder, url: string): string => {
      const { id } = recorder.recordRequest("POST", url, url, {}, {}, { a: 1 });
      recorder.recordResponse(id, 200, "OK", {}, { b: 1 }, 1);
      return id;
    };
    const old = add(first, "/old");
    const { db } = first as unknown as { db: { exec(sql: string): void } };
    db.exec("ALTER TABLE requests DROP COLUMN body_left_out");
    db.exec("ALTER TABLE responses DROP COLUMN body_left_out");
    first.close();

    const second = new RequestRecorder(file);
    await second.initialize();
    cleanups.push(() => second.close());
    const exchange = second.getExchange(old);
    expect(exchange).toMatchObject({
      request: { url: "/old", body: { a: 1 } },
      response: { statusCode: 200, body: { b: 1 } },
    });
    expect(exchange?.request).not.toHaveProperty("bodyLeftOut");
    expect(exchange?.response).not.toHaveProperty("bodyLeftOut");

    second.updateRequestLeftOut(add(second, "/new"), "raw");
    const urls = second.getRecentExchanges(5).map(({ request }) => request);
    expect(urls.map(({ url }) => url).sort()).toEqual(["/new", "/old"]);
    expect(urls.find(({ url }) => url === "/new")?.bodyLeftOut).toBe("raw");
  });
});
