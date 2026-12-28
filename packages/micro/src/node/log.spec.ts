import { spawn } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";
import { within } from "../../../../scripts/test-support/child-process";
import { micro } from "../micro";
import { requestLog } from "../middleware";
import { serve } from "./index";

// The process's real output, as a log collector reads it: the lines a server
// writes from its start to SIGTERM. The processes run the built package, as
// those of shutdown.spec.ts do: compiling the source in each of them takes
// longer than a test may on a busy machine.
const LIB = JSON.stringify(join(__dirname, "../../lib/cjs"));
const WINDOWS = process.platform === "win32";

// Starting a process takes seconds on Windows and on a busy machine.
jest.setTimeout(20_000);

const REQUIRE = `
  const { micro } = require(${LIB});
  const { requestLog } = require(${LIB} + "/middleware");
  const { serve } = require(${LIB} + "/node");`;

// One left by a failed test would keep Jest from exiting.
const running: Array<() => void> = [];
afterEach(() => running.splice(0).forEach((kill) => kill()));

function run(script: string, env: Record<string, string> = {}) {
  const child = spawn(process.execPath, ["-e", REQUIRE + script], {
    env: { ...process.env, NODE_ENV: "production", ...env },
  });
  running.push(() => child.kill("SIGKILL"));
  // Two pipes: nothing tells which came first of a line in `out` and one in `err`.
  let out = "";
  let err = "";
  const heard: Array<() => void> = [];
  child.stdout.on("data", (chunk) => {
    out += String(chunk);
    heard.forEach((check) => check());
  });
  child.stderr.on("data", (chunk) => (err += String(chunk)));
  // Its limit is below the test's: a process that hangs is killed, and the test says what it wrote.
  const ended = within(
    child,
    15_000,
    new Promise<{ code: number | null; out: string; err: string }>((resolve) =>
      child.once("close", (code) => resolve({ code, out, err })),
    ),
  );
  return {
    child,
    printed: (text: string) =>
      new Promise<void>((resolve, reject) => {
        ended.catch(reject);
        const check = (): void => void (out.includes(text) && resolve());
        heard.push(check);
        check();
      }),
    ended,
    port: () => Number(/"port":(\d+)/.exec(out)?.[1]),
  };
}

const linesOf = (out: string): Array<Record<string, unknown>> =>
  out
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);

/** Send a request exactly as written, which fetch() would not. */
const raw = (port: number, target: string): Promise<string> =>
  new Promise((resolve, reject) => {
    let answer = "";
    const socket = connect(port, "127.0.0.1", () =>
      socket.write(
        Buffer.from(`GET ${target} HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n`, "latin1"),
      ),
    );
    socket.on("data", (chunk) => (answer += String(chunk)));
    socket.on("close", () => resolve(answer));
    socket.on("error", reject);
  });

describe("serve() in production", () => {
  (WINDOWS ? it.skip : it)(
    "writes one line of JSON for each thing it logs, from start to SIGTERM",
    async () => {
      const app = run(`
      const app = micro().use(requestLog())
        .get("/ok", () => "ok").get("/boom", () => { throw new Error("two\\nlines"); })
        .get("/bad", () => new Response(new ReadableStream({ pull(c) { c.error(new Error("cut")); } })))
        .get("/late", (_, ctx) => { ctx.waitUntil(Promise.reject(new Error("late"))); return "ok"; });
      serve(app, { port: 0, hostname: "127.0.0.1" });`);
      await app.printed('"port"');
      const base = `http://127.0.0.1:${app.port()}`;
      await fetch(`${base}/ok?token=s3cret`);
      await fetch(`${base}/none`);
      await fetch(`${base}/boom`);
      await fetch(`${base}/late`);
      await fetch(`${base}/bad?token=s3cret`).catch(() => undefined);
      // Node refuses the bytes themselves, and the log keeps the encoded ones encoded.
      expect(await raw(app.port(), "/x\x9b31m\x85?token=s3cret")).toContain("400 Bad Request");
      await raw(app.port(), '/x%0A%1B[2J{"level":"info"}?token=s3cret');
      await raw(app.port(), `/${"a".repeat(8000)}`);
      app.child.kill("SIGTERM");
      const { code, out, err } = await app.ended;
      expect(code).toBe(0);
      expect(out + err).not.toContain("s3cret");
      // eslint-disable-next-line no-control-regex -- what must not be there
      expect(out + err).not.toMatch(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/);
      const lines = linesOf(out);
      expect(lines[0]).toMatchObject({
        level: "info",
        message: `Listening on http://127.0.0.1:${app.port()}`,
        address: "127.0.0.1",
        port: app.port(),
        routes: 4,
        environment: "production",
      });
      const messagesOf = (printed: string): Array<string> =>
        linesOf(printed).map(({ message }) => String(message).slice(0, 40));
      expect(messagesOf(err)).toEqual(
        expect.arrayContaining([
          "Unhandled error in GET /boom",
          "A waitUntil() promise failed",
          "Could not answer GET /bad",
        ]),
      );
      expect(messagesOf(out)).toEqual(
        expect.arrayContaining([
          "GET /ok 200",
          "GET /none 404",
          "GET /boom 500",
          "GET /x%0A%1B[2J%7B%22level%22:%22info%22%7D 404".slice(0, 40),
          `GET /${"a".repeat(35)}`,
        ]),
      );
      expect(lines[1]).toMatchObject({ clientAddress: "127.0.0.1", statusCode: 200 });
      expect(lines.at(-1)).toMatchObject({ level: "info", message: "The server stopped" });
    },
  );

  it.each([
    [
      "start() fails",
      `serve({ handler: micro().handler, start() { throw new Error("no\\ndb"); } })`,
    ],
    ["a caller goes on from it", `serve(micro(), { port: 70000 }).then(() => console.log("x"))`],
    ["an ES module awaits it", `import("data:text/javascript,await globalThis.go()")`],
  ])("writes one line and exits 1 when %s", async (_, start) => {
    const { code, out, err } = await run(
      `globalThis.go = () => serve(micro(), { trustProxy: true }); ${start};`,
    ).ended;
    expect(out).toBe("");
    expect(linesOf(err)).toEqual([
      expect.objectContaining({ level: "error", message: "The server did not start" }),
    ]);
    expect(code).toBe(1);
  });

  // The application, and a v4 application behind it as serve() knows one, with
  // the environment named by the application only. One stream, to keep the
  // order; the process raises the signal itself, as Windows has none to send.
  it.each([
    ["both halves stop", "", ["v5", "v4", "The server stopped"], 0],
    [
      "the application fails to stop",
      "v5 = fail;",
      ["The application did not stop cleanly", "v4", "The server stopped"],
      1,
    ],
    [
      "the fallback fails to stop",
      "v4 = fail;",
      ["v5", "The fallback did not stop cleanly", "The server stopped"],
      1,
    ],
    [
      "the fallback takes too long",
      "v4 = hang; options.shutdown = { timeout: 500 };",
      ["v5", "Stopping the fallback took longer", "The server stopped"],
      1,
    ],
    [
      "the application takes all the time",
      // v4 has 50 ms left at most, less than a timer may take on a busy machine: it answers at once.
      `v5 = hang; options.shutdown = { timeout: 500 };
      v4 = async () => console.log(JSON.stringify({ message: "v4" }));`,
      ["The application's stop() took longer", "v4", "The server stopped"],
      1,
    ],
    ["start() fails", "start = fail;", ["v4", "The server did not start"], 1],
    [
      "start() fails, and then the fallback",
      "start = v4 = fail;",
      ["The fallback did not stop cleanly", "The server did not start"],
      1,
    ],
    ["the port is none", "options.port = 'abc';", ["v4", "The server did not start"], 1],
    ["the port is taken", "taken = true;", ["v5", "v4", "The server did not start"], 1],
  ])("logs each thing once, in order, when %s", async (_, change, expected, status) => {
    const { code, out, err } = await run(
      `console.error = console.warn = console.info = console.log;
      const later = () => new Promise((resolve) => setTimeout(resolve, 20));
      const say = (message) => async () => { await later(); console.log(JSON.stringify({ message })); };
      const fail = async () => { await later(); throw new Error("two\\nlines"); };
      const hang = () => new Promise(() => setInterval(() => {}, 1000));
      let v5 = say("v5"), v4 = say("v4"), start = () => {}, taken = false;
      const options = { port: 0, hostname: "127.0.0.1", studio: false };
      ${change}
      options.fallback = Object.assign((_, res) => res.end(), { [Symbol.for("expressots.micro.stop")]: v4 });
      const { handler } = micro({ environment: "production" });
      const holder = require("node:net").createServer().listen(0, "127.0.0.1", () => {
        if (taken) options.port = holder.address().port;
        serve({ handler, start, stop: v5 }, options).then(() => process.emit("SIGTERM", "SIGTERM"));
      });`,
      { NODE_ENV: "development" },
    ).ended;
    expect(err).toBe("");
    // How much longer is what the steps before it have left: another number each time.
    const messages = linesOf(out).map(({ message }) =>
      String(message).replace(/(took longer) than \d+ ms\..*/, "$1"),
    );
    const started = !expected.includes("The server did not start");
    if (started) expect(messages.shift()).toMatch(/^Listening on /);
    expect(messages).toEqual(expected);
    expect(code).toBe(status);
  });

  it("leaves a process with handlers of its own alone", async () => {
    const own = await run(
      `process.on("unhandledRejection", (e) => console.log("own " + e.message)); serve(micro(), { port: 70000 });`,
    ).ended;
    expect(own.code).toBe(0);
    expect(own.out).toContain("own serve({ port }) was given no port number.");
  });

  it("leaves other failures as they are", async () => {
    const other = await run(
      `serve(micro(), { port: 70000 }).catch(() => undefined); setTimeout(() => Promise.reject(new Error("other")), 50);`,
    ).ended;
    expect(other.code).toBe(1);
    // Node prints this one itself, which on Windows ends its lines with \r\n.
    expect(other.err).toMatch(/Error: other\r?\n {4}at/);
  });

  it("follows the application's environment, not NODE_ENV alone", async () => {
    const info = jest.spyOn(console, "info").mockImplementation(() => undefined);
    try {
      for (const lightweight of [true, false]) {
        info.mockClear();
        const app = micro({ environment: "production" }).use(requestLog({ clientAddress: false }));
        const server = await serve(app, { port: 0, hostname: "127.0.0.1", lightweight });
        const { port } = server.address() as { port: number };
        await fetch(`http://127.0.0.1:${port}/none`);
        const closed = new Promise((resolve) => server.close(resolve));
        server.closeAllConnections();
        await closed;
        await new Promise((resolve) => setImmediate(resolve));
        const lines = info.mock.calls.map(([line]) => JSON.parse(String(line)));
        expect(lines.map(({ message }) => message)).toEqual([
          `Listening on http://127.0.0.1:${port}`,
          "GET /none 404",
          "The server stopped",
        ]);
        expect(lines[1]).not.toHaveProperty("clientAddress");
      }
    } finally {
      info.mockRestore();
    }
  });

  it("says nothing of its own at start and stop elsewhere", async () => {
    const info = jest.spyOn(console, "info").mockImplementation(() => undefined);
    const server = await serve(micro(), { port: 0, hostname: "127.0.0.1", studio: false });
    await new Promise((resolve) => server.close(resolve));
    expect(info).not.toHaveBeenCalled();
    info.mockRestore();
  });

  it("logs a fallback's failures without the query", async () => {
    const errors = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const info = jest.spyOn(console, "info").mockImplementation(() => undefined);
    const app = micro({ environment: "production" })
      .use(requestLog())
      .use("/read", async (_, ctx) => void (await ctx.body()));
    const server = await serve(app, {
      port: 0,
      hostname: "127.0.0.1",
      fallback: (req, res) => {
        if (req.url?.startsWith("/fine")) return void res.writeHead(202).end();
        res.write("x");
        throw new Error("half");
      },
    });
    const { port } = server.address() as { port: number };
    const base = `http://127.0.0.1:${port}`;
    await fetch(`${base}/fine?token=s3cret`);
    await fetch(`${base}/half?token=s3cret`)
      .then((answer) => answer.text())
      .catch(() => undefined);
    await fetch(`${base}/read?token=s3cret`, { method: "POST", body: "x" });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    const logged = [...errors.mock.calls, ...info.mock.calls].map(([line]) => String(line));
    errors.mockRestore();
    info.mockRestore();
    expect(logged.join()).not.toContain("s3cret");
    const messages = logged.map((line) => JSON.parse(line).message);
    expect(messages).toEqual(
      expect.arrayContaining([
        "The fallback failed after it began to answer",
        "Unhandled error in POST /read",
        "GET /fine 202",
      ]),
    );
  });
});
