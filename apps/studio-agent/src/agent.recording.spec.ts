// What the agent's Express middleware writes to the recorder.
//
// Drives the real middleware with a minimal request/response pair and
// reads the result back from the recorder. Needs `node:sqlite`
// (Node >= 22.5); on older runtimes recording is disabled and these skip.

import { describe, it, expect, afterEach } from "vitest";
import * as fs from "node:fs";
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
