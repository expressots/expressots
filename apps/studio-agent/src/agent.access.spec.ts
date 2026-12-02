// Network-level tests for who may connect to the agent's Socket.IO server.
//
// They start the real server on an ephemeral port and speak the Engine.IO
// long-polling protocol over plain HTTP, so the origin gate, the token gate
// and the bind address are exercised end to end without a client library.

import { describe, it, expect, afterEach, vi } from "vitest";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import { StudioAgent } from "./agent.js";
import type { AgentConfig } from "./types/index.js";

interface AgentInternals {
  startWebSocketServer(): Promise<void>;
  shutdownWebSocketServer(): Promise<void>;
  httpServer: http.Server;
}

const running: AgentInternals[] = [];

/** Start only the agent's socket server, on an ephemeral port. */
async function startAgent(
  config: Partial<AgentConfig> = {},
): Promise<AddressInfo> {
  const agent = new StudioAgent({ port: 0, enableRecording: false, ...config });
  const internals = agent as unknown as AgentInternals;
  await internals.startWebSocketServer();
  running.push(internals);
  return internals.httpServer.address() as AddressInfo;
}

afterEach(async () => {
  for (const agent of running.splice(0)) {
    await agent.shutdownWebSocketServer();
  }
  vi.restoreAllMocks();
});

interface Reply {
  status: number;
  body: string;
}

/** One HTTP request to the agent on loopback, with full control of headers. */
function request(
  port: number,
  path: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: options.method ?? "GET",
        headers: options.headers,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf-8");
        res.on("data", (chunk: string) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

const POLL = "/socket.io/?EIO=4&transport=polling";

/**
 * Open an Engine.IO session and try to join the default namespace,
 * optionally presenting a token. Resolves with the server's answer to the
 * join: a `40…` packet when accepted, `44…` when a middleware refused it.
 */
async function joinNamespace(port: number, token?: string): Promise<string> {
  const open = await request(port, POLL);
  const sid = (JSON.parse(open.body.slice(1)) as { sid: string }).sid;
  const session = `${POLL}&sid=${sid}`;

  const connect = token === undefined ? "40" : `40${JSON.stringify({ token })}`;
  await request(port, session, {
    method: "POST",
    headers: { "content-type": "text/plain;charset=UTF-8" },
    body: connect,
  });

  const answer = await request(port, session);
  return answer.body;
}

describe("StudioAgent socket access", () => {
  it("binds to loopback by default", async () => {
    const address = await startAgent();

    expect(address.address).toBe("127.0.0.1");
  });

  it("binds to the configured host", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const address = await startAgent({ host: "0.0.0.0" });

    expect(address.address).toBe("0.0.0.0");
  });

  it("accepts a handshake from a loopback browser origin", async () => {
    const { port } = await startAgent();

    const reply = await request(port, POLL, {
      headers: { origin: "http://localhost:3333" },
    });

    expect(reply.status).toBe(200);
    expect(reply.body).toMatch(/^0\{"sid":/);
  });

  it("accepts a handshake from a client that sends no origin", async () => {
    const { port } = await startAgent();

    const reply = await request(port, POLL);

    expect(reply.status).toBe(200);
  });

  it("refuses a handshake from a foreign browser origin", async () => {
    const { port } = await startAgent();

    const reply = await request(port, POLL, {
      headers: { origin: "https://evil.example" },
    });

    expect(reply.status).toBe(403);
    expect(reply.body).not.toContain("sid");
  });

  it("refuses a cross-site browser request that omits its origin", async () => {
    const { port } = await startAgent();

    const reply = await request(port, POLL, {
      headers: { "sec-fetch-site": "cross-site" },
    });

    expect(reply.status).toBe(403);
  });

  it("accepts an origin that was explicitly allowed", async () => {
    const { port } = await startAgent({
      allowedOrigins: ["https://studio.example"],
    });

    const reply = await request(port, POLL, {
      headers: { origin: "https://studio.example" },
    });

    expect(reply.status).toBe(200);
  });

  it("lets a client join without a token on loopback when none is set", async () => {
    const { port } = await startAgent();

    expect(await joinNamespace(port)).toMatch(/^40\{"sid":/);
  });

  it("requires the configured token to join", async () => {
    const { port } = await startAgent({ authToken: "s3cret" });

    expect(await joinNamespace(port)).toMatch(/^44/);
    expect(await joinNamespace(port, "wrong")).toMatch(/^44/);
    expect(await joinNamespace(port, "s3cret")).toMatch(/^40\{"sid":/);
  });

  it("generates and announces a token when bound beyond loopback without one", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const { port } = await startAgent({ host: "0.0.0.0" });

    const announced = warn.mock.calls.map((call) => String(call[0])).join("\n");
    const token = /generated for this run: (\S+)/.exec(announced)?.[1];
    expect(token).toBeDefined();
    expect(await joinNamespace(port)).toMatch(/^44/);
    expect(await joinNamespace(port, token)).toMatch(/^40\{"sid":/);
  });
});
