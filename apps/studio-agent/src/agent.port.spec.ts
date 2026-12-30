// What the agent does when its port is taken, usually by the agent of another
// application.

import { describe, it, expect, afterEach, vi } from "vitest";
import * as fs from "node:fs";
import { createServer, Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { inspect } from "node:util";
import { StudioAgent } from "./agent.js";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

async function takenPort(): Promise<{ server: Server; port: number }> {
  const server = createServer((_req, res) => res.end());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  return { server, port: (server.address() as AddressInfo).port };
}

function agentOn(port: number): StudioAgent {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-port-"));
  const agent = new StudioAgent({ port, dbPath: path.join(dir, "studio.db") });
  cleanups.push(async () => {
    await agent.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return agent;
}

const health = async (port: number): Promise<unknown> =>
  (await fetch(`http://127.0.0.1:${port}/health`)).json();

/** How many requests the agent has recorded after one more. */
async function recordedAfterOne(agent: StudioAgent): Promise<number> {
  const handler = agent.wrapFetch(async () => new Response("ok"));
  const response = await handler(new Request("http://app.test/"));
  expect(await response.text()).toBe("ok");
  await new Promise((resolve) => setTimeout(resolve, 50));
  return agent.getMetrics().requestCount;
}

describe("StudioAgent whose port is taken", () => {
  it("does not make the application wait for it", async () => {
    const { port } = await takenPort();
    const agent = agentOn(port);
    // From the first try on: the scan before it is part of every start.
    let tried = 0;
    const listen = vi.spyOn(Server.prototype, "listen");
    listen.mockImplementation(function (this: Server, ...args: unknown[]) {
      tried ||= Date.now();
      listen.mockRestore();
      return (this.listen as (...a: unknown[]) => Server)(...args);
    });

    await expect(agent.start()).rejects.toMatchObject({ code: "EADDRINUSE" });

    expect(tried).toBeGreaterThan(0);
    expect(Date.now() - tried).toBeLessThan(2000);
  }, 20_000);

  it("gives up with one line that names the port and the setting", async () => {
    const { server, port } = await takenPort();
    const agent = agentOn(port);

    const error = await agent.start().then(
      () => undefined,
      (reason: unknown) => reason,
    );

    expect(error).toMatchObject({ code: "EADDRINUSE" });
    // The host prints the error as it is.
    const printed = inspect(error);
    expect(printed).not.toContain("\n");
    expect(printed).toContain(`Port ${port} on 127.0.0.1 is taken`);
    expect(printed).toContain("EXPRESSOTS_STUDIO_PORT");

    // The application answers, and nothing is recorded for nobody.
    expect(await recordedAfterOne(agent)).toBe(0);

    // Once the port is free the same agent can start.
    await new Promise((resolve) => server.close(resolve));
    await agent.start();
    expect(await health(port)).toMatchObject({ status: "ok" });
    if (process.versions.sqlite) {
      expect(await recordedAfterOne(agent)).toBe(1);
    }
  }, 20_000);
});
