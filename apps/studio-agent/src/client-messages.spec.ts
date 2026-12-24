// What the agent answers to the messages of a Studio client, read over a real
// connection to an agent that runs in a process of its own: the application.

import { afterEach, describe, expect, it, vi } from "vitest";
import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { countField, guarded } from "./client-messages.js";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

// Exchanges are recorded with `node:sqlite` (Node >= 22.5).
const hasSqlite = await import("node:sqlite").then(
  () => true,
  () => false,
);

interface Message {
  type: string;
  data: unknown;
}

/** A Studio client over long polling, without a client library. */
class Client {
  /** Every message received so far. */
  readonly messages: Array<Message> = [];

  private constructor(
    private readonly session: string,
    private pings = 0,
  ) {}

  static async connect(port: number): Promise<Client> {
    const url = `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`;
    const open = await (await fetch(url)).text();
    const { sid } = JSON.parse(open.slice(1)) as { sid: string };
    const client = new Client(`${url}&sid=${sid}`);
    await client.post("40");
    return client;
  }

  private async post(body: string): Promise<void> {
    await fetch(this.session, { method: "POST", body });
  }

  send(event: string, ...payload: Array<unknown>): Promise<void> {
    return this.sendEach(event, [payload]);
  }

  /** Send a message for each payload, all in one request. */
  sendEach(event: string, payloads: Array<Array<unknown>>): Promise<void> {
    return this.post(
      payloads
        .map((payload) => `42${JSON.stringify([event, ...payload])}`)
        .join("\x1e"),
    );
  }

  /** Read until a message matches; fails when the agent is gone. */
  async until(matches: (message: Message) => boolean): Promise<Message> {
    for (let from = 0; ;) {
      const found = this.messages.slice(from).find(matches);
      if (found) return found;
      from = this.messages.length;
      const packets = (await (await fetch(this.session)).text()).split("\x1e");
      for (const packet of packets) {
        if (packet === "2") await this.post("3");
        if (!packet.startsWith("42")) continue;
        const [, message] = JSON.parse(packet.slice(2)) as [string, Message];
        this.messages.push(message);
      }
    }
  }

  /** Send a message, and get what was answered until `ping_studio` was. */
  async ask(event: string, ...payload: Array<unknown>): Promise<Message[]> {
    const from = this.messages.length;
    await this.send(event, ...payload);
    await this.ping();
    return this.messages.slice(from, -1);
  }

  async ping(): Promise<void> {
    const sentAt = ++this.pings;
    await this.send("ping_studio", { sentAt });
    await this.until(
      ({ type, data }) =>
        type === "pong_studio" &&
        (data as { sentAt: unknown }).sentAt === sentAt,
    );
  }
}

interface Application {
  process: ChildProcess;
  client: Client;
  events: Array<string>;
  registeredOtherwise: Array<string>;
  /** What it has written to its output so far. */
  output: () => string;
}

async function startApplication(mode?: "failing"): Promise<Application> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "studio-messages-"));
  const fixture = fileURLToPath(
    new URL("./client-messages.fixture.mjs", import.meta.url),
  );
  const args = [fixture, directory, ...(mode ? [mode] : [])];
  const child = spawn(process.execPath, args, {
    cwd: path.dirname(path.dirname(fixture)),
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    env: { ...process.env, EXPRESSOTS_STUDIO_FS_WATCH: "false" },
  });
  let output = "";
  child.stdout?.on("data", (chunk) => (output += chunk));
  child.stderr?.on("data", (chunk) => (output += chunk));
  const exited = new Promise<never>((_resolve, reject) =>
    child.once("exit", (code) =>
      reject(new Error(`The application ended with ${code}:\n${output}`)),
    ),
  );
  exited.catch(() => undefined);
  cleanups.push(async () => {
    if (child.exitCode === null) {
      child.kill();
      await exited.catch(() => undefined);
    }
    // Windows can hold on to the files of a process that has just ended.
    await fs.promises.rm(directory, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  });
  const told = <T>(): Promise<T> =>
    Promise.race([
      new Promise<T>((resolve) =>
        child.once("message", (message) => resolve(message as T)),
      ),
      exited,
    ]);

  const { port } = await told<{ port: number }>();
  const registered =
    told<Pick<Application, "events" | "registeredOtherwise">>();
  const client = await Client.connect(port);
  // What a new client is sent has arrived.
  await client.ping();
  return {
    process: child,
    client,
    ...(await registered),
    output: () => output,
  };
}

/** Every field that a handler reads. */
const FIELDS = [
  ...["limit", "offset", "id", "query", "method", "exchangeId", "url"],
  ...["headers", "body", "apiVersion", "spec", "specPath", "enabled"],
  ...["sentAt", "table", "relPath", "runner", "targetKind", "targetId"],
  ...["allowMajor"],
];

const allFields = (value: unknown): Record<string, unknown> =>
  Object.fromEntries(FIELDS.map((name) => [name, value]));

/** The arguments of a message, each in a message of its own. */
const PAYLOADS: Array<Array<unknown>> = [
  [],
  [null],
  [7],
  ["text"],
  [[]],
  [{}],
  ...[null, true, -1, 1.5, 1e300, "text", [], {}, { toString: 1 }].map(
    (value) => [allFields(value)],
  ),
  // Past the first check of the handlers that make several.
  [{ url: "/", method: 5 }],
  [{ url: "/", method: "POST", headers: { a: { toString: 1 } }, body: {} }],
  [{ targetKind: "finding", targetId: 5 }],
];

describe("the messages of a Studio client", () => {
  for (const mode of [undefined, "failing"] as const) {
    it(`answers after any message${mode ? ", when all it asks fails" : ""}`, async () => {
      const app = await startApplication(mode);
      const events = app.events.filter((event) => event !== "disconnect");
      expect(events.length).toBeGreaterThanOrEqual(30);

      for (const event of events) {
        await app.client.sendEach(event, PAYLOADS);
        await app.client.ping().catch((error: unknown) => {
          throw new Error(`No answer after "${event}":\n${app.output()}`, {
            cause: error,
          });
        });
      }

      // Somebody else can still connect.
      expect(app.process.exitCode).toBeNull();
    }, 60_000);
  }

  it("registers every handler through onClientMessage", async () => {
    const app = await startApplication();

    expect(app.events).toContain("disconnect");
    expect(app.registeredOtherwise).toEqual([]);
  }, 30_000);

  it("says what is wrong with a message it cannot read", async () => {
    const { client, output } = await startApplication();
    const error = (event: string, text: string): Message[] => [
      expect.objectContaining({
        type: "error",
        data: { event, success: false, error: text },
      }),
    ];

    expect(await client.ask("replay")).toEqual([
      expect.objectContaining({
        type: "replay_result",
        data: {
          success: false,
          error: '"exchangeId" has to be text that is not empty.',
        },
      }),
    ]);
    expect(await client.ask("get_exchange", { id: 5 })).toEqual(
      error("get_exchange", '"id" has to be text that is not empty.'),
    );
    expect(await client.ask("search_exchanges", null)).toEqual(
      error("search_exchanges", '"query" has to be text.'),
    );
    expect(
      await client.ask("api_request", { id: "a", url: "/", method: 5 }),
    ).toEqual([
      expect.objectContaining({
        type: "api_response",
        data: {
          id: "a",
          success: false,
          error: '"method" has to be text that is not empty.',
        },
      }),
    ]);
    expect(output()).not.toContain("Error answering");
  }, 30_000);

  it("compares with a specification inside the project folder only", async () => {
    const { client } = await startApplication();
    const drift = async (payload: object): Promise<unknown> => {
      const [answer] = await client.ask("get_openapi_drift", payload);
      expect(answer.type).toBe("openapi_drift");
      return answer.data;
    };
    const failed = (error: string): unknown => ({ success: false, error });

    // The application's folder holds the recordings, and no specification.
    expect(await drift({})).toEqual(failed('"openapi.json" cannot be read.'));
    expect(await drift({ specPath: "studio.db" })).toEqual(
      failed(`"studio.db" ${hasSqlite ? "is not JSON" : "cannot be read"}.`),
    );
    expect(await drift({ specPath: "../openapi.json" })).toEqual(
      failed(
        '"../openapi.json" is outside the project folder. Only a file inside it is read.',
      ),
    );
    for (const specPath of [5, null, "", {}]) {
      expect(await drift({ specPath })).toEqual(
        failed('"specPath" has to be text that is not empty.'),
      );
    }
    expect(await drift({ spec: { paths: {} } })).toMatchObject({
      findings: [],
    });
  }, 30_000);

  it.runIf(hasSqlite)(
    "lists exchanges with the defaults for a limit it cannot use",
    async () => {
      const { client } = await startApplication();
      const paths = async (
        event: string,
        ...payload: Array<unknown>
      ): Promise<Array<string>> => {
        const [answer] = await client.ask(event, ...payload);
        expect(answer.type).toBe("exchanges");
        return (answer.data as Array<{ request: { path: string } }>).map(
          ({ request }) => request.path,
        );
      };
      const all = ["/third", "/second", "/first"];

      expect(await paths("get_exchanges")).toEqual(all);
      expect(await paths("get_exchanges", null)).toEqual(all);
      for (const value of [-1, 1.5, "1", null, {}, 1e300]) {
        expect(
          await paths("get_exchanges", { limit: value, offset: value }),
        ).toEqual(all);
        expect(
          await paths("search_exchanges", { query: "", limit: value }),
        ).toEqual(all);
      }
      expect(await paths("get_exchanges", { limit: 1, offset: 1 })).toEqual([
        "/second",
      ]);
      expect(
        await paths("search_exchanges", { query: "ir", method: "GET" }),
      ).toEqual(["/third", "/first"]);
    },
    30_000,
  );

  it("turns recording on and off for `true` and `false` only", async () => {
    const { client } = await startApplication();
    const state = async (): Promise<unknown> => {
      // A new client is told the state first; after that only its changes.
      const [answer] = await client.ask("get_runtime");
      return (answer.data as { recordingEnabled: unknown }).recordingEnabled;
    };
    const unreadable = {
      type: "error",
      data: {
        event: "set_recording",
        success: false,
        error: '"enabled" has to be true or false.',
      },
    };

    for (const enabled of [true, false, true]) {
      const answers = await client.ask("set_recording", { enabled });
      expect(answers[0]).toMatchObject({
        type: "recording_state",
        data: { enabled },
      });
      const wrong = [
        [],
        [null],
        [{}],
        ...[0, 1, "", "false", null, []].map((value) => [{ enabled: value }]),
      ];
      for (const payload of wrong) {
        expect(await client.ask("set_recording", ...payload)).toEqual([
          expect.objectContaining(unreadable),
        ]);
      }
      expect(await state()).toBe(enabled);
    }
  }, 30_000);

  it("answers and logs a handler that fails, without its error's text", async () => {
    const { client, output } = await startApplication("failing");
    const failed = (event: string): Record<string, unknown> => ({
      success: false,
      error: `The agent failed answering "${event}". Its log names the kind of error.`,
    });
    const answers: Array<[string, unknown, Message]> = [
      ["get_stats", {}, { type: "error", data: { event: "get_stats" } }],
      ["rescan", {}, { type: "error", data: { event: "rescan" } }],
      ["replay", { exchangeId: "a" }, { type: "replay_result", data: {} }],
      [
        "get_coverage_source",
        { relPath: "src/a.ts" },
        {
          type: "coverage_source",
          data: {
            relPath: "src/a.ts",
            content: null,
            uncoveredLines: [],
            partialBranchLines: [],
          },
        },
      ],
      [
        "run_coverage",
        {},
        { type: "coverage_run_result", data: { exitCode: null } },
      ],
      [
        "apply_security_fix",
        { targetKind: "finding", targetId: "a" },
        { type: "fix_result", data: { targetId: "a", exitCode: null } },
      ],
      [
        "request_security_scan",
        {},
        { type: "error", data: { event: "request_security_scan" } },
      ],
    ];

    for (const [event, payload, { type, data }] of answers) {
      const received = await client.ask(event, payload);
      // The line in the log is sent too, as any other.
      const [answer] = received.filter((message) => message.type !== "log");
      expect(answer).toMatchObject({
        type,
        data: { ...(data as object), ...failed(event) },
      });
      // What the process writes can arrive later than its answer.
      await vi.waitFor(() => {
        const lines = output().split("\n");
        expect(
          lines.filter((line) => line.includes(`Error answering "${event}"`)),
        ).toHaveLength(1);
      });
    }

    // A new client got what could be read, and the log says what could not.
    const types = client.messages.map((message) => message.type);
    expect(types).toContain("routes");
    expect(types).toContain("recording_state");
    await vi.waitFor(() => {
      expect(output()).toContain('Error sending "security" to a new client');
      expect(output()).toContain("Error scanning for security findings");
      expect(output()).toContain("Error reading the coverage report");
    });

    expect(output()).not.toContain("s3cret");
    expect(JSON.stringify(client.messages)).not.toContain("s3cret");
  }, 30_000);
});

describe("countField", () => {
  it("bounds a whole number, and has a default for the rest", () => {
    expect(countField(5, 100, 1000)).toBe(5);
    expect(countField(5000, 100, 1000)).toBe(1000);
    for (const value of [0, -1, 1.5, NaN, Infinity, 1e300, "5", null, {}]) {
      expect(countField(value, 100, 1000)).toBe(100);
    }
  });
});

describe("guarded", () => {
  it("never rejects, whatever was thrown", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await guarded("testing", () => Promise.reject(null));
    await guarded(
      "testing",
      () => {
        throw Object.assign(new TypeError("quoted"), { code: "ERR_ONE" });
      },
      () => {
        throw new Error("no client");
      },
    );

    expect(log.mock.calls.map(([line]) => line)).toEqual([
      expect.stringContaining("Error testing: a value that is no Error"),
      expect.stringContaining("Error testing: TypeError ERR_ONE"),
    ]);
  });
});
