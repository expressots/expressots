// The names of cookies, from the request of a fetch-native application to
// what a Studio client is sent. Needs `node:sqlite` (Node >= 22.5); on older
// runtimes recording is disabled and these skip.

import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import type { AddressInfo, Server } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { REDACTED } from "./access/redaction.js";
import { StudioAgent } from "./agent.js";
import type { RecordedExchange } from "./types/index.js";

interface AgentInternals {
  recorder: {
    initialize(): Promise<void>;
    isAvailable(): boolean;
    close(): void;
  };
  httpServer: Server;
  startWebSocketServer(): Promise<void>;
  shutdownWebSocketServer(): Promise<void>;
}

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** The exchanges a Studio client gets when it asks for them. */
async function askForExchanges(port: number): Promise<RecordedExchange[]> {
  const url = `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`;
  const open = await (await fetch(url)).text();
  const { sid } = JSON.parse(open.slice(1)) as { sid: string };
  const session = `${url}&sid=${sid}`;
  await fetch(session, { method: "POST", body: "40" });
  await fetch(session, { method: "POST", body: '42["get_exchanges",{}]' });
  for (;;) {
    const response = await fetch(session);
    const text = await response.text();
    if (!response.ok) throw new Error(`The connection is closed: ${text}`);
    for (const packet of text.split("\x1e")) {
      if (!packet.startsWith("42")) continue;
      const [, message] = JSON.parse(packet.slice(2)) as [
        string,
        { type: string; data: RecordedExchange[] },
      ];
      if (message.type === "exchanges" && message.data.length > 0) {
        return message.data;
      }
    }
  }
}

/** Name and value of each cookie that Studio shows for this header. */
async function shownCookies(
  cookie: string,
  redactSecrets: boolean,
): Promise<Array<[string, string]> | null> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-agent-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  const agent = new StudioAgent({
    port: 0,
    dbPath: path.join(dir, "studio.db"),
    enableRecording: true,
    redactSecrets,
  });
  const internals = agent as unknown as AgentInternals;
  await internals.recorder.initialize();
  cleanups.push(() => internals.recorder.close());
  if (!internals.recorder.isAvailable()) return null;
  await internals.startWebSocketServer();
  cleanups.push(() => internals.shutdownWebSocketServer());

  const handler = agent.wrapFetch(async () => new Response("ok"));
  await handler(new Request("http://app.test/", { headers: { cookie } }));

  const { port } = internals.httpServer.address() as AddressInfo;
  const [exchange] = await askForExchanges(port);
  return Object.entries(exchange.request.cookies ?? {});
}

describe("the cookies of a recorded request", () => {
  it.for<[string, string, Array<[string, string]>]>([
    ["a no-break space before a name", "\u00a0sid=1", [["\u00a0sid", "1"]]],
    ["a no-break space after a name", "sid\u00a0=1", [["sid\u00a0", "1"]]],
    [
      "names that differ in such a space",
      "a=1; \u00a0a=2; a\u00a0=3",
      [
        ["a", "1"],
        ["\u00a0a", "2"],
        ["a\u00a0", "3"],
      ],
    ],
    [
      "a separator without its space",
      "a=1;b=2; c=3",
      [
        ["a", "1"],
        ["b", "2"],
        ["c", "3"],
      ],
    ],
    ["the first value of a name", "a=1; a=2", [["a", "1"]]],
    ["no pair without a name", "=1; flag; a=2", [["a", "2"]]],
    [
      "a decoded value",
      "a=x%20y; b=%zz",
      [
        ["a", "x y"],
        ["b", "%zz"],
      ],
    ],
    [
      "names that every object has",
      "__proto__=1; constructor=2; toString=3; __proto__=4",
      [
        ["__proto__", "1"],
        ["constructor", "2"],
        ["toString", "3"],
      ],
    ],
  ])("show %s", async ([, header, expected], ctx) => {
    const plain = await shownCookies(header, false);
    if (!plain) return ctx.skip();
    expect(plain).toEqual(expected);

    expect(await shownCookies(header, true)).toEqual(
      expected.map(([name]) => [name, REDACTED]),
    );
  });
});
