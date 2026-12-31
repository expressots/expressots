// What the agent answers to the messages of a Studio client, read over a real
// connection to an agent that runs in a process of its own: the application.

import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { countField, guarded } from "./client-messages.js";
import { removeFolder } from "./remove-folder.fixture.mjs";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

// Exchanges are recorded with `node:sqlite` (Node >= 22.13).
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

  /**
   * Read until a message matches, of those after the first `from`; fails
   * when the agent is gone.
   */
  async until(
    matches: (message: Message) => boolean,
    from = 0,
  ): Promise<Message> {
    for (;;) {
      const found = this.messages.slice(from).find(matches);
      if (found) return found;
      from = this.messages.length;
      const response = await fetch(this.session);
      const text = await response.text();
      // Asking again would get the same answer for ever.
      if (!response.ok) throw new Error(`The connection is closed: ${text}`);
      for (const packet of text.split("\x1e")) {
        if (packet === "2") await this.post("3");
        if (!packet.startsWith("42")) continue;
        const [, message] = JSON.parse(packet.slice(2)) as [string, Message];
        this.messages.push(message);
      }
    }
  }

  /**
   * Send a message, wait for its answer, and get all answers to it: what is
   * of this type, or an `error` that names the event. The agent also sends
   * messages by itself at any time, such as a log line or a new security
   * report, and those are no answers.
   */
  async ask(
    type: string,
    event: string,
    ...payload: Array<unknown>
  ): Promise<Message[]> {
    const answers = (message: Message): boolean =>
      message.type === "error"
        ? (message.data as { event: unknown }).event === event
        : message.type === type;
    const from = this.messages.length;
    await this.send(event, ...payload);
    await this.until(answers, from);
    // A second answer would have arrived too.
    await this.ping();
    return this.messages.slice(from).filter(answers);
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
  /** Of the agent, for a further client. */
  port: number;
  /** Where it works. */
  directory: string;
  client: Client;
  events: Array<string>;
  registeredOtherwise: Array<string>;
  /** What it has written to its output so far. */
  output: () => string;
}

/** What a test has done so far, for the message of one that fails. */
class Progress {
  at = "";
  output = (): string => "";
  private readonly done: Array<string> = [];
  private since = Date.now();

  step(next: string): void {
    const now = Date.now();
    if (this.at) this.done.push(`${this.at} ${now - this.since} ms`);
    this.at = next;
    this.since = now;
  }

  failure(cause: unknown): Error {
    const { message } = cause as Error;
    const before = this.done.join(", ") || "nothing";
    return new Error(
      `Failed at ${this.at}: ${message}\nDone before: ${before}\n${this.output()}`,
      { cause },
    );
  }
}

/**
 * More than four fifths of what a start would load. These packages trace
 * requests, and the application serves none.
 */
const STAND_INS: Record<string, string> = {
  "@opentelemetry/sdk-node":
    "export class NodeSDK { start() {} async shutdown() {} }",
  "@opentelemetry/auto-instrumentations-node":
    "export const getNodeAutoInstrumentations = () => [];",
  "@opentelemetry/resources":
    "export const resourceFromAttributes = (attributes) => ({ attributes });",
  "@opentelemetry/core": `
    export const RPCType = { HTTP: "http" };
    export const getRPCMetadata = () => undefined;
    export const setRPCMetadata = (context) => context;
    export const suppressTracing = (context) => context;`,
};

const compiledTo = fs.mkdtempSync(path.join(os.tmpdir(), "studio-agent-"));
afterAll(() => removeFolder(compiledTo));

// The one that vite brings, which it does not export.
const compiler = createRequire(createRequire(import.meta.url).resolve("vite"))(
  "esbuild",
);

/**
 * Compile the agent and all it uses to one file, for every application here.
 */
async function compileAgent(progress: Progress): Promise<string> {
  const outfile = path.join(compiledTo, "agent.mjs");
  const began = Date.now();
  progress.step("starting the compiler");
  // Its process runs when it answers.
  await compiler.transform("");
  const startMs = Date.now() - began;
  progress.step("compiling the agent");
  const { metafile } = await compiler.build({
    metafile: true,
    stdin: {
      contents: `
        export { StudioAgent } from "./agent.ts";
        export { SecurityEngine } from "./security/index.ts";
        export { CoverageEngine } from "./coverage/index.ts";`,
      resolveDir: path.dirname(fileURLToPath(import.meta.url)),
    },
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    // For the packages in it that are CommonJS.
    banner: {
      js: `import { createRequire } from "node:module";
           const require = createRequire(import.meta.url);`,
    },
    plugins: [
      {
        name: "stand-ins",
        setup(build: any): void {
          const namespace = "stand-in";
          build.onResolve(
            { filter: /^@opentelemetry\// },
            ({ path }: { path: string }) =>
              Object.hasOwn(STAND_INS, path) ? { path, namespace } : undefined,
          );
          build.onLoad(
            { filter: /./, namespace },
            ({ path }: { path: string }) => ({ contents: STAND_INS[path] }),
          );
        },
      },
    ],
  });
  const read = Object.values<{ bytes: number }>(metafile.inputs);
  const kilobytes = read.reduce((sum, { bytes }) => sum + bytes, 0) / 1024;
  console.log(
    `The compiler started in ${startMs} ms and compiled the agent in ` +
      `${Date.now() - began - startMs} ms: ${read.length} files, ${Math.round(kilobytes)} KB`,
  );
  return outfile;
}

// While this file loads, as the specs do that import the agent: a test's time
// is for its messages. A Windows machine that was busy with the tests of the
// other packages took over 50 s for this, which is half a second elsewhere.
const compilation = new Progress();
const agentFile = await within(300_000, compileAgent(compilation))
  // Its process, also when it does not answer.
  .finally(() => compiler.stop())
  .catch(async (error: unknown) => {
    // No hook runs when a file cannot be loaded.
    await removeFolder(compiledTo);
    throw compilation.failure(error);
  });

async function startApplication(
  mode?: "failing" | "paused",
  progress = new Progress(),
  nodeFlags: Array<string> = [],
): Promise<Application> {
  progress.step("starting the application");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "studio-messages-"));
  const fixture = fileURLToPath(
    new URL("./client-messages.fixture.mjs", import.meta.url),
  );
  const args = [...nodeFlags, fixture, agentFile, ...(mode ? [mode] : [])];
  const child = spawn(process.execPath, args, {
    cwd: directory,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    env: { ...process.env, EXPRESSOTS_STUDIO_FS_WATCH: "false" },
  });
  let output = "";
  progress.output = () => output;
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
    await removeFolder(directory);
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
  progress.step("connecting to the application");
  const client = await Client.connect(port);
  // What a new client is sent has arrived.
  await client.ping();
  return {
    process: child,
    port,
    directory,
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

/** Fails when the work takes longer, and leaves the work to itself. */
function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Not done in ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

describe("the messages of a Studio client", () => {
  for (const mode of [undefined, "failing"] as const) {
    it(`answers after any message${mode ? ", when all it asks fails" : ""}`, async () => {
      const progress = new Progress();
      const askEverything = async (): Promise<void> => {
        const app = await startApplication(mode, progress);
        const events = app.events.filter((event) => event !== "disconnect");
        expect(events.length).toBeGreaterThanOrEqual(30);

        for (const event of events) {
          progress.step(`"${event}"`);
          await app.client.sendEach(event, PAYLOADS);
          await app.client.ping();
        }

        // Somebody else can still connect.
        expect(app.process.exitCode).toBeNull();
      };

      // Less than the limit of the test, which cannot say where it was.
      await within(50_000, askEverything()).catch((error: unknown) => {
        throw progress.failure(error);
      });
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

    expect(await client.ask("replay_result", "replay")).toEqual([
      expect.objectContaining({
        type: "replay_result",
        data: {
          success: false,
          error: '"exchangeId" has to be text that is not empty.',
        },
      }),
    ]);
    expect(await client.ask("exchange", "get_exchange", { id: 5 })).toEqual(
      error("get_exchange", '"id" has to be text that is not empty.'),
    );
    expect(await client.ask("exchanges", "search_exchanges", null)).toEqual(
      error("search_exchanges", '"query" has to be text.'),
    );
    expect(
      await client.ask("api_response", "api_request", {
        id: "a",
        url: "/",
        method: 5,
      }),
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

  it("gives the API client a redirect as the answer", async () => {
    const { client } = await startApplication();
    const visited: string[] = [];
    const target = http.createServer((req, res) => {
      visited.push(`${req.method} ${req.url}`);
      res.writeHead(307, { location: "/next", "x-from": "app" });
      res.end("moved");
    });
    await new Promise<void>((resolve) =>
      target.listen(0, "127.0.0.1", resolve),
    );
    cleanups.push(() => target.close());
    const { port } = target.address() as AddressInfo;

    const [answer] = await client.ask("api_response", "api_request", {
      id: "a",
      method: "POST",
      url: `http://127.0.0.1:${port}/first`,
      body: "x",
    });

    expect(answer.data).toMatchObject({
      success: true,
      status: 307,
      statusText: "Temporary Redirect",
      headers: { location: "/next", "x-from": "app" },
      body: "moved",
    });
    expect(visited).toEqual(["POST /first"]);
  }, 30_000);

  it("compares with a specification inside the project folder only", async () => {
    const { client } = await startApplication();
    const drift = async (payload: object): Promise<unknown> => {
      const [answer] = await client.ask(
        "openapi_drift",
        "get_openapi_drift",
        payload,
      );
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
        const [answer] = await client.ask("exchanges", event, ...payload);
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

  // A new client is told the state first; after that only its changes.
  const isRecording = async (client: Client): Promise<unknown> => {
    const [answer] = await client.ask("runtime", "get_runtime");
    return (answer.data as { recordingEnabled: unknown }).recordingEnabled;
  };

  // On a Node with `node:sqlite`, this flag takes it away.
  it("refuses to record without node:sqlite, and says what helps", async () => {
    const { client, port, output } = await startApplication(
      undefined,
      undefined,
      hasSqlite ? ["--no-experimental-sqlite"] : [],
    );
    const other = await Client.connect(port);
    await other.ping();
    expect(output()).toMatch(/recording is off\..*Node\.js 24 or later/);

    for (const enabled of [true, false, true]) {
      const answers = await client.ask("recording_state", "set_recording", {
        enabled,
      });
      expect(answers).toEqual([
        enabled
          ? expect.objectContaining({
              type: "error",
              data: {
                event: "set_recording",
                success: false,
                error: expect.stringMatching(
                  /\(v\d+\..*start the application with Node\.js 24 or later, or with 22\.13/,
                ),
              },
            })
          : expect.objectContaining({ data: { enabled: false } }),
      ]);
      expect(await isRecording(client)).toBe(false);
    }
    // Nobody was told that it is on.
    await other.ping();
    for (const { type, data } of other.messages) {
      if (type === "recording_state") expect(data).toEqual({ enabled: false });
    }
  }, 30_000);

  it.runIf(hasSqlite)(
    "opens the database when recording starts later, and says when it cannot",
    async () => {
      const { client, directory, output } = await startApplication("paused");
      const database = path.join(directory, "studio.db");
      expect(fs.existsSync(database)).toBe(false);

      fs.mkdirSync(database);
      const [refused] = await client.ask("recording_state", "set_recording", {
        enabled: true,
      });
      expect(refused).toMatchObject({
        type: "error",
        data: { error: expect.stringContaining("could not open") },
      });
      expect(output()).toContain("cannot open the database");
      expect(await isRecording(client)).toBe(false);

      fs.rmdirSync(database);
      // Each before the answer to the one before it: the last one counts.
      await client.sendEach("set_recording", [
        [{ enabled: true }],
        [{ enabled: false }],
      ]);
      await client.ping();
      expect(await isRecording(client)).toBe(false);

      await client.sendEach("set_recording", [
        [{ enabled: true }],
        [{ enabled: true }],
      ]);
      await client.ping();
      expect(await isRecording(client)).toBe(true);
      expect(fs.statSync(database).isFile()).toBe(true);
    },
    30_000,
  );

  it.runIf(hasSqlite)(
    "turns recording on and off for `true` and `false` only",
    async () => {
      const { client } = await startApplication();
      const unreadable = {
        type: "error",
        data: {
          event: "set_recording",
          success: false,
          error: '"enabled" has to be true or false.',
        },
      };

      for (const enabled of [true, false, true]) {
        const answers = await client.ask("recording_state", "set_recording", {
          enabled,
        });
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
          expect(
            await client.ask("recording_state", "set_recording", ...payload),
          ).toEqual([expect.objectContaining(unreadable)]);
        }
        expect(await isRecording(client)).toBe(enabled);
      }
    },
    30_000,
  );

  it.runIf(hasSqlite)(
    "says that the database is locked, also to a client that comes later",
    async () => {
      const { client, directory, port } = await startApplication();
      const { DatabaseSync } = createRequire(import.meta.url)(
        "node:sqlite",
      ) as {
        DatabaseSync: new (file: string) => {
          exec(sql: string): void;
          close(): void;
        };
      };
      const other = new DatabaseSync(path.join(directory, "studio.db"));
      cleanups.push(() => other.close());
      other.exec("BEGIN EXCLUSIVE");

      const locked = (event: string): unknown => ({
        event,
        success: false,
        error: expect.stringMatching(
          /studio\.db\) is locked by another program.*EXPRESSOTS_STUDIO_DB/,
        ),
      });
      const [refused] = await client.ask("cleared", "clear_recordings");
      expect(refused).toMatchObject({
        type: "error",
        data: locked("clear_recordings"),
      });
      const later = await Client.connect(port);
      const told = await later.until(({ type }) => type === "error");
      expect(told.data).toEqual(locked("recording"));

      other.exec("ROLLBACK");
      const [cleared] = await client.ask("cleared", "clear_recordings");
      expect(cleared.type).toBe("cleared");
      // Told that recording goes on.
      await later.until(
        ({ type }) => type === "recording_state",
        later.messages.indexOf(told),
      );
    },
    30_000,
  );

  it("answers every client that asks for a scan at the same time", async () => {
    const { client, port } = await startApplication();
    const other = await Client.connect(port);
    for (const each of [client, other]) await each.ping();
    const seen = [client, other].map((each) => each.messages.length);

    const rescans = Array.from({ length: 18 }, () => []);
    await Promise.all(
      [client, other].map((each) => each.sendEach("rescan", rescans)),
    );
    for (const [i, each] of [client, other].entries()) {
      await each.until(({ type }) => type === "structure", seen[i]);
      expect(await each.ask("routes", "rescan")).not.toHaveLength(0);
    }
  }, 30_000);

  it("tells every client that waits when a scan fails", async () => {
    const { client, port, directory } = await startApplication();
    const other = await Client.connect(port);
    await other.ping();
    const askBoth = (type: string): Promise<Message[][]> =>
      Promise.all([client, other].map((each) => each.ask(type, "rescan")));

    const scanFails = path.join(directory, "scan-fails");
    fs.writeFileSync(scanFails, "");
    for (const answers of await askBoth("error")) {
      expect(answers).toEqual([
        expect.objectContaining({
          type: "error",
          data: {
            event: "rescan",
            success: false,
            error:
              "The scan of the project failed, so the routes are those of the last scan. The log of the application says why.",
          },
        }),
      ]);
    }

    fs.rmSync(scanFails);
    for (const answers of await askBoth("routes")) {
      expect(new Set(answers.map(({ type }) => type))).toEqual(
        new Set(["routes"]),
      );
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
      expect(await client.ask(type, event, payload)).toMatchObject([
        { type, data: { ...(data as object), ...failed(event) } },
      ]);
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
