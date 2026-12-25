// What the agent's Express middleware writes to the recorder.
//
// Drives the real middleware with a minimal request/response pair and
// reads the result back from the recorder. Needs `node:sqlite`
// (Node >= 22.5); on older runtimes recording is disabled and these skip.

import { describe, it, expect, afterEach } from "vitest";
import * as fs from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { StudioAgent } from "./agent.js";
import { REDACTED } from "./access/redaction.js";
import type { AgentConfig, RecordedExchange } from "./types/index.js";

interface RecorderLike {
  initialize(): Promise<void>;
  isAvailable(): boolean;
  getRecentExchanges(limit: number): RecordedExchange[];
  close(): void;
}

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** An agent recording into a throwaway database, or `null` without SQLite. */
async function recordingAgent(
  config: Partial<AgentConfig> = {},
): Promise<{ agent: StudioAgent; recorder: RecorderLike } | null> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-agent-"));
  const agent = new StudioAgent({
    port: 0,
    dbPath: path.join(dir, "studio.db"),
    enableRecording: true,
    ...config,
  });
  const recorder = (agent as unknown as { recorder: RecorderLike }).recorder;
  await recorder.initialize();
  cleanups.push(() => {
    recorder.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return recorder.isAvailable() ? { agent, recorder } : null;
}

/**
 * Run one POST /login through the middleware the way Express would: the
 * body parser and the handler run inside `next()`, after the agent's
 * middleware has already recorded the request.
 */
function simulateLogin(agent: StudioAgent): void {
  const finishListeners: Array<() => void> = [];
  const req = {
    method: "POST",
    path: "/login",
    url: "/login",
    headers: {
      authorization: "Bearer SECRET-TOKEN",
      "content-type": "application/json",
    } as Record<string, string>,
    query: {},
    body: undefined as unknown,
  };
  const res = {
    statusCode: 201,
    statusMessage: "Created",
    end: (..._args: unknown[]): unknown => undefined,
    on: (_event: "finish", listener: () => void): void => {
      finishListeners.push(listener);
    },
    getHeaders: () => ({
      "content-type": "application/json",
      "set-cookie": "sid=SECRET-SESSION; HttpOnly",
    }),
  };

  agent.createMiddleware()(req, res, () => {
    req.body = { user: "alice", password: "SECRET-PASSWORD" };
    res.end(JSON.stringify({ ok: true, access_token: "SECRET-JWT" }));
  });
  for (const listener of finishListeners) listener();
}

describe("StudioAgent request recording", () => {
  it("records the body the parser produced after the middleware ran", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();

    simulateLogin(setup.agent);

    const [exchange] = setup.recorder.getRecentExchanges(1);
    expect(exchange.request.body).toEqual({
      user: "alice",
      password: REDACTED,
    });
  });

  it("stores no credential from the request or the response", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();

    simulateLogin(setup.agent);

    const [exchange] = setup.recorder.getRecentExchanges(1);
    expect(exchange.request.headers.authorization).toBe(REDACTED);
    expect(exchange.response?.headers["set-cookie"]).toBe(REDACTED);
    expect(exchange.response?.body).toEqual({
      ok: true,
      access_token: REDACTED,
    });
    expect(JSON.stringify(exchange)).not.toContain("SECRET-");
  });

  it("records everything as sent when redaction is turned off", async (ctx) => {
    const setup = await recordingAgent({ redactSecrets: false });
    if (!setup) return ctx.skip();

    simulateLogin(setup.agent);

    const [exchange] = setup.recorder.getRecentExchanges(1);
    expect(exchange.request.headers.authorization).toBe("Bearer SECRET-TOKEN");
    expect(exchange.request.body).toEqual({
      user: "alice",
      password: "SECRET-PASSWORD",
    });
    expect(exchange.response?.body).toEqual({
      ok: true,
      access_token: "SECRET-JWT",
    });
  });
});

/** Run one GET through the middleware; the answer repeats its address. */
function simulateGet(agent: StudioAgent, url: string, host: string): void {
  const finishListeners: Array<() => void> = [];
  const [urlPath, search] = url.split("?");
  const res = {
    statusCode: 404,
    end: (..._args: unknown[]): unknown => undefined,
    on: (_event: "finish" | "close", listener: () => void): void => {
      finishListeners.push(listener);
    },
    getHeaders: () => ({ location: url }),
  };
  agent.createMiddleware()(
    {
      method: "GET",
      path: urlPath,
      url,
      headers: { host, referer: `http://${host}${url}` },
      query: Object.fromEntries(new URLSearchParams(search)),
      body: undefined,
    },
    res,
    () => res.end(JSON.stringify({ instance: url })),
  );
  for (const listener of finishListeners) listener();
}

describe("StudioAgent and the query of a request", () => {
  const url = "/reset?token=SECRET-a&page=2&password=";

  it("keeps its credentials nowhere: address, headers, answer, database", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();
    const sent: unknown[] = [];
    (setup.agent as unknown as { io: unknown }).io = {
      emit: (_event: string, message: unknown) => sent.push(message),
    };

    simulateGet(setup.agent, url, "app.test");

    const [exchange] = setup.recorder.getRecentExchanges(1);
    const blanked = `/reset?token=${REDACTED}&page=2&password=`;
    expect(exchange.request).toMatchObject({
      path: "/reset",
      url: blanked,
      query: { token: REDACTED, page: "2", password: "" },
      headers: { referer: `http://app.test${blanked}` },
    });
    expect(exchange.response).toMatchObject({
      headers: { location: blanked },
      body: { instance: blanked },
    });
    expect(sent.length).toBeGreaterThan(0);
    expect(JSON.stringify([sent, exchange])).not.toContain("SECRET-");
  });

  it("keeps the query as sent when redaction is turned off", async (ctx) => {
    const setup = await recordingAgent({ redactSecrets: false });
    if (!setup) return ctx.skip();

    simulateGet(setup.agent, url, "app.test");

    const [exchange] = setup.recorder.getRecentExchanges(1);
    expect(exchange.request).toMatchObject({
      url,
      query: { token: "SECRET-a" },
    });
  });

  it("leaves a blanked parameter out of a replay", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();
    const seen: Array<string | undefined> = [];
    const server = createServer((req, res) => {
      seen.push(req.url);
      res.end("{}");
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    cleanups.push(() => server.close());
    const { port } = server.address() as AddressInfo;
    setup.agent.updateRuntimeInfo({ appPort: port });
    simulateGet(setup.agent, url, `127.0.0.1:${port}`);
    const [{ id }] = setup.recorder.getRecentExchanges(1);

    await (
      setup.agent as unknown as {
        replayRequest(id: string, socket: unknown): Promise<void>;
      }
    ).replayRequest(id, { emit: () => undefined });

    expect(seen).toEqual(["/reset?page=2&password="]);
  });
});
