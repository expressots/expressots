// Network-level tests for who may connect to the agent's Socket.IO server.
//
// They start the real server on an ephemeral port and speak the Engine.IO
// long-polling protocol over plain HTTP, so the names, the origins, the token
// and the bind address are exercised end to end without a client library. The
// tests with a real Socket.IO client are in `apps/studio/src/agent.spec.ts`.

import { describe, it, expect, afterEach, vi } from "vitest";
import * as http from "node:http";
import * as net from "node:net";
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

/** The first line of the answer to these bytes, and what follows its head. */
function raw(port: number, ...lines: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1", () =>
      socket.write([...lines, "", ""].join("\r\n")),
    );
    let answer = "";
    const done = (): void => {
      socket.destroy();
      resolve(answer);
    };
    socket.setEncoding("latin1");
    socket.on("data", (chunk: string) => {
      answer += chunk;
      // An accepted WebSocket stays open.
      if (answer.startsWith("HTTP/1.1 101")) done();
    });
    socket.on("end", done);
    socket.on("error", reject);
  });
}

function upgrade(port: number, path: string, ...headers: string[]) {
  return raw(
    port,
    `GET ${path} HTTP/1.1`,
    "Connection: Upgrade",
    "Upgrade: websocket",
    "Sec-WebSocket-Version: 13",
    "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
    ...headers,
  );
}

async function openSession(port: number): Promise<string> {
  const open = await request(port, POLL);
  return (JSON.parse(open.body.slice(1)) as { sid: string }).sid;
}

const WS = "/socket.io/?EIO=4&transport=websocket";

describe("the name the agent is called by", () => {
  /** Every kind of request the agent's server gets, with these headers. */
  async function statuses(
    port: number,
    headers: Record<string, string>,
  ): Promise<Record<string, number>> {
    const sid = await openSession(port);
    const lines = Object.entries(headers).map(([k, v]) => `${k}: ${v}`);
    const socketStatus = async (path: string): Promise<number> =>
      Number((await upgrade(port, path, ...lines)).split(" ")[1]);
    const post = { method: "POST", headers, body: "40" };
    const preflight = {
      method: "OPTIONS",
      headers: { "access-control-request-method": "POST", ...headers },
    };
    return {
      handshake: (await request(port, POLL, { headers })).status,
      post: (await request(port, `${POLL}&sid=${sid}`, post)).status,
      poll: (await request(port, `${POLL}&sid=${sid}`, { headers })).status,
      preflight: (await request(port, POLL, preflight)).status,
      health: (await request(port, "/health", { headers })).status,
      unknown: (await request(port, "/elsewhere", { headers })).status,
      upgradeOfSession: await socketStatus(`${WS}&sid=${sid}`),
      upgrade: await socketStatus(WS),
    };
  }

  const answered = {
    handshake: 200,
    post: 200,
    poll: 200,
    preflight: 204,
    health: 200,
    unknown: 404,
    upgradeOfSession: 101,
    upgrade: 101,
  };
  const refused = Object.fromEntries(
    Object.keys(answered).map((kind) => [kind, 403]),
  );

  it.each(["localhost", "127.0.0.1:3334", "[::1]:3334", "LocalHost.:80"])(
    "answers every kind of request for %s",
    async (Host) => {
      const { port } = await startAgent();

      expect(await statuses(port, { Host })).toEqual(answered);
    },
  );

  it("answers no kind of request for a name it does not know", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { port } = await startAgent();

    expect(await statuses(port, { Host: "other.example:3334" })).toEqual(
      refused,
    );
    expect(await upgrade(port, "/elsewhere", "Host: other.example")).toMatch(
      /^HTTP\/1\.1 403 /,
    );
  });

  it("looks at the origin of every kind of request, with a token too", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const headers = {
      Host: "localhost:3334",
      Origin: "https://other.example",
    };
    for (const authToken of [undefined, "s3cret"]) {
      const { port } = await startAgent({ authToken });
      expect(await statuses(port, headers)).toEqual(refused);
    }
  });

  it("answers for the name of an allowed origin, on any port", async () => {
    const { port } = await startAgent({
      allowedOrigins: ["http://studio.test:3333"],
    });

    expect(
      await statuses(port, {
        Host: "studio.test:3334",
        Origin: "http://studio.test:3333",
      }),
    ).toEqual(answered);
  });

  it("answers for any name when a token decides", async () => {
    const { port } = await startAgent({ authToken: "s3cret" });

    expect(await statuses(port, { Host: "host.docker.internal:3334" })).toEqual(
      answered,
    );
  });

  it("does not read the name from a header of a proxy", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { port } = await startAgent();
    const headers = {
      host: "other.example",
      "x-forwarded-host": "localhost",
      forwarded: "host=localhost",
    };

    expect((await request(port, POLL, { headers })).status).toBe(403);
  });

  it("does not answer a request without a name", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { port } = await startAgent();

    const answer = await raw(port, "GET /health HTTP/1.0");

    expect(answer).toMatch(/^HTTP\/1\.1 403 /);
    expect(answer).toContain("The Host header is missing");
  });

  it("says how to allow a name, and logs that once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { port } = await startAgent();
    const headers = { host: "studio.test:3334" };

    const reply = await request(port, POLL, { headers });
    await request(port, "/health", { headers });
    const answer = await upgrade(port, WS, "Host: studio.test:3334");

    expect(reply.body).toContain('"studio.test"');
    expect(reply.body).toContain("EXPRESSOTS_STUDIO_ALLOWED_ORIGINS");
    expect(answer).toContain("EXPRESSOTS_STUDIO_ALLOWED_ORIGINS");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toBe(`[studio-agent] ${reply.body.trim()}`);
  });

  it("logs a name on one line, cut, and a limited number of names", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { port } = await startAgent();

    await raw(
      port,
      "GET /health HTTP/1.1",
      "Connection: close",
      `Host: a\x9b31m\x85\t${"b".repeat(5000)}`,
    );
    for (let i = 0; i < 60; i++) {
      await request(port, "/health", { headers: { host: `n${i}.test` } });
    }

    const lines = warn.mock.calls.map((call) => String(call[0]));
    expect(lines).toHaveLength(20);
    expect(lines[0]).toContain('"a??31m???bbb');
    for (const line of lines) {
      expect(line).toMatch(/^[\x20-\x7e]{1,500}$/);
    }
  });

  it("refuses a request it cannot decide about, and stays up", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {
      throw new Error("no terminal");
    });
    const { port } = await startAgent();
    const { access } = running[0] as unknown as {
      access: { allowedOrigins: unknown };
    };

    const headers = { host: "other.example" };
    expect((await request(port, "/health", { headers })).status).toBe(403);
    access.allowedOrigins = null;
    expect((await request(port, "/health", { headers })).status).toBe(403);
    expect(await upgrade(port, WS, "Host: other.example")).toMatch(
      /^HTTP\/1\.1 403 /,
    );
  });
});
