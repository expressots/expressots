// The database of recorded requests is locked by another program: the
// application answers as always, and Studio says what is locked and what helps.
// Needs `node:sqlite` (Node >= 22.13).

import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import * as fs from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { StudioAgent } from "./agent.js";
import type { AppMetrics, RecordedExchange } from "./types/index.js";

interface Database {
  exec(sql: string): void;
  close(): void;
}
interface Internals {
  recorder: {
    initialize(): Promise<void>;
    getRecentExchanges(): RecordedExchange[];
  };
  broadcast(type: string, data: unknown): void;
  getMetrics(): AppMetrics;
}

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

function databaseFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-locked-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "studio.db");
}

/** Lock the file as a second program would, until the returned function runs. */
function lock(file: string): () => void {
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as {
    DatabaseSync: new (file: string) => Database;
  };
  const db = new DatabaseSync(file);
  db.exec("BEGIN EXCLUSIVE");
  let locked = true;
  const release = (): void => {
    if (locked) db.close();
    locked = false;
  };
  cleanups.push(release);
  return release;
}

/** An agent whose recorder is open, and what it logs and sends to Studio. */
async function recording(file: string): Promise<{
  agent: StudioAgent;
  internals: Internals;
  said: () => string[];
  sent: ReturnType<typeof vi.fn>;
}> {
  const lines: string[] = [];
  for (const level of ["warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    });
  }
  const agent = new StudioAgent({ port: 0, dbPath: file });
  const internals = agent as unknown as Internals;
  await internals.recorder.initialize();
  cleanups.push(() =>
    (internals.recorder as unknown as { close(): void }).close(),
  );
  const sent = vi.fn();
  internals.broadcast = sent;
  return { agent, internals, said: () => lines, sent };
}

async function served(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  cleanups.push(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const settled = (): Promise<void> => new Promise((r) => setTimeout(r, 50));
const post = { method: "POST", body: '{"a":1}' };
const json = { ...post, headers: { "content-type": "application/json" } };

describe.runIf(process.versions.sqlite)("a locked database", () => {
  const hosts = {
    express: async (agent: StudioAgent) => {
      const app = express();
      app.use(agent.createMiddleware() as unknown as express.RequestHandler);
      app.use(express.json());
      app.post("/", (req, res) => void res.json(req.body));
      const address = await served(app);
      return () => fetch(address, json);
    },
    fetch: async (agent: StudioAgent) => {
      const handler = agent.wrapFetch(async (request) =>
        Response.json(await request.json()),
      );
      return () => handler(new Request("http://app.test/", json));
    },
  };

  it.each(Object.entries(hosts))(
    "is not noticed by an application on %s",
    async (_name, host) => {
      const file = databaseFile();
      const { agent, internals, said, sent } = await recording(file);
      const ask = await host(agent);
      const unlock = lock(file);

      for (let i = 0; i < 3; i++) {
        const response = await ask();
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ a: 1 });
        await settled();
      }

      // Counted all the same, and said once.
      expect(internals.getMetrics().requestCount).toBe(3);
      expect(said()).toHaveLength(1);
      expect(said()[0]).toContain(file);
      expect(said()[0]).toContain("locked by another program");
      expect(said()[0]).toContain("EXPRESSOTS_STUDIO_DB");
      const problems = () =>
        sent.mock.calls.filter(([type]) => type === "error");
      expect(problems()).toEqual([
        [
          "error",
          {
            event: "recording",
            success: false,
            error: expect.stringContaining("EXPRESSOTS_STUDIO_DB"),
          },
        ],
      ]);
      // Studio lists no request that it could not open.
      expect(sent.mock.calls.map(([type]) => type)).not.toContain("request");

      // Free again: recorded again, whole, and Studio takes the text away.
      unlock();
      expect((await ask()).status).toBe(200);
      await settled();
      const exchanges = internals.recorder.getRecentExchanges();
      expect(exchanges).toHaveLength(1);
      expect(exchanges[0]).toMatchObject({
        request: { body: { a: 1 } },
        response: { statusCode: 200, body: { a: 1 } },
      });
      expect(sent).toHaveBeenCalledWith("recording_state", { enabled: true });
      expect(problems()).toHaveLength(1);
    },
  );

  it("does not lose the count of a request when it is locked before the answer", async () => {
    const file = databaseFile();
    const { agent, internals, said } = await recording(file);
    const handler = agent.wrapFetch(async () => {
      lock(file);
      return new Response("ok");
    });

    const response = await handler(new Request("http://app.test/"));
    expect(await response.text()).toBe("ok");
    await settled();

    expect(internals.getMetrics().requestCount).toBe(1);
    expect(said()).toHaveLength(1);
  });

  it("turns recording off at the start, with one line that says what helps", async () => {
    const file = databaseFile();
    // New, so that the agent has to write to it. An old one it can open.
    lock(file);
    const { said } = await recording(databaseFile());

    const agent = new StudioAgent({ port: 0, dbPath: file });
    await agent.start();
    cleanups.push(() => agent.stop());

    const about = said().filter((line) => line.includes("record"));
    expect(about).toHaveLength(1);
    expect(about[0]).toContain("request recording is off");
    expect(about[0]).toContain(file);
    expect(about[0]).toContain("EXPRESSOTS_STUDIO_DB");
  }, 20_000);
});
