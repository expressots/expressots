// A real Socket.IO client, as Studio uses it, against the real agent. The
// agent's own tests speak plain HTTP and see every status.

import http from "node:http";
import type { AddressInfo } from "node:net";
import { StudioAgent } from "@expressots/studio-agent";
import { io, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Studio } from "./studio.js";

type Transport = "polling" | "websocket";
type Config = ConstructorParameters<typeof StudioAgent>[0];

interface AgentInternals {
  startWebSocketServer(): Promise<void>;
  shutdownWebSocketServer(): Promise<void>;
  httpServer: http.Server;
}

const agents: AgentInternals[] = [];
const sockets: Socket[] = [];

/** Start only the server of an agent. Gives its port. */
async function startAgent(config: Config = {}): Promise<number> {
  const agent = new StudioAgent({
    port: 0,
    enableRecording: false,
    ...config,
  }) as unknown as AgentInternals;
  await agent.startWebSocketServer();
  agents.push(agent);
  return (agent.httpServer.address() as AddressInfo).port;
}

/** Every name is this machine, as if the hosts file said so. */
const everyNameIsHere = new http.Agent({
  lookup: (_name, options, done) =>
    options.all
      ? done(null, [{ address: "127.0.0.1", family: 4 }])
      : done(null, "127.0.0.1", 4),
});

/** What a client gets that calls the agent at `url`. */
async function connect(
  url: string,
  transport: Transport,
  { origin, token }: { origin?: string; token?: string } = {},
): Promise<string> {
  const socket = io(url, {
    transports: [transport],
    // Its type is the one of a browser build.
    agent: everyNameIsHere as unknown as string,
    extraHeaders: origin ? { origin } : {},
    auth: token ? { token } : {},
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  return new Promise((resolve) => {
    // The agent answers this one, so messages went both ways.
    socket.on("connect", () => socket.emit("set_recording", {}));
    socket.on("message", ({ type }: { type: string }) => {
      if (type === "error") resolve("answered");
    });
    socket.on("connect_error", (error) => resolve(error.message));
  });
}

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.disconnect();
  for (const agent of agents.splice(0)) await agent.shutdownWebSocketServer();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe.each<Transport>(["polling", "websocket"])(
  "a Socket.IO client over %s",
  (transport) => {
    it.each(["localhost", "127.0.0.1"])(
      "is answered when it calls the agent %s",
      async (name) => {
        const url = `http://${name}:${await startAgent()}`;
        const origin = `http://${name}:3333`;
        expect(await connect(url, transport, { origin })).toBe("answered");
      },
    );

    it("is answered for a page at [::1]", async () => {
      const url = `http://localhost:${await startAgent()}`;
      const origin = "http://[::1]:3333";
      expect(await connect(url, transport, { origin })).toBe("answered");
    });

    it("is not answered for a name that is not allowed", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const url = `http://studio.test:${await startAgent()}`;
      expect(await connect(url, transport)).toMatch(/error$/);
    });

    it("is answered for the name of an allowed origin", async () => {
      const origin = "http://studio.test:3333";
      const port = await startAgent({ allowedOrigins: [origin] });
      const url = `http://studio.test:${port}`;
      expect(await connect(url, transport, { origin })).toBe("answered");
    });

    it("needs the token when there is one, and may use any name", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const port = await startAgent({ host: "0.0.0.0", authToken: "s3cret" });
      const url = `http://host.docker.internal:${port}`;
      expect(await connect(url, transport, { token: "s3cret" })).toBe(
        "answered",
      );
      expect(await connect(url, transport)).toMatch(/token/i);
      expect(await connect(url, transport, { token: "other" })).toMatch(
        /token/i,
      );
    });

    it("connects again after the agent has started again", async () => {
      const port = await startAgent();
      const socket = io(`http://127.0.0.1:${port}`, {
        transports: [transport],
        reconnectionDelay: 20,
        forceNew: true,
      });
      sockets.push(socket);
      const connected = () =>
        new Promise<void>((resolve) => socket.once("connect", resolve));
      await connected();

      const again = connected();
      await agents.pop()?.shutdownWebSocketServer();
      await startAgent({ port });
      await again;
      expect(socket.connected).toBe(true);
    });
  },
);

// Its polling transport for Node cannot call an IPv6 address.
it("a Socket.IO client is answered on [::1] when the agent listens there", async () => {
  const url = `http://[::1]:${await startAgent({ host: "::1" })}`;
  expect(await connect(url, "websocket")).toBe("answered");
});

describe("Studio", () => {
  it.each([undefined, "s3cret"])(
    "finds the agent of an application, with the token %s",
    async (token) => {
      vi.stubEnv("EXPRESSOTS_STUDIO_TOKEN", token);
      const studio = new Studio({ agentPort: await startAgent() });
      const internals = studio as unknown as {
        connectToAgent(): Promise<void>;
        agentConnected: boolean;
      };
      await internals.connectToAgent();
      expect(internals.agentConnected).toBe(true);
    },
  );
});
