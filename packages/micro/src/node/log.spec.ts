import { spawn } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";
import { micro } from "../micro";
import { requestLog } from "../middleware";
import { serve } from "./index";

// The process's real output, as a log collector reads it: the lines a server
// writes from its start to SIGTERM. The package runs from its source.
const ROOT = join(__dirname, "../..");
const WINDOWS = process.platform === "win32";
const REGISTER = `
  const { readFileSync } = require("node:fs"); const ts = require("typescript"); const Module = require("node:module");
  const find = Module._resolveFilename;
  Module._resolveFilename = function (name, ...rest) {
    try { return find.call(this, name, ...rest); }
    catch (error) { return find.call(this, name.replace(/\\.js$/, ".ts"), ...rest); }
  };
  require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(readFileSync(file, "utf8"),
    { compilerOptions: { module: 1, target: 9, esModuleInterop: true } }).outputText, file);
  const { micro } = require("./src/index.ts");
  const { requestLog } = require("./src/middleware/index.ts");
  const { serve } = require("./src/node/index.ts");`;

function run(script: string, env: Record<string, string> = {}) {
  const child = spawn(process.execPath, ["-e", REGISTER + script], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: "production", ...env },
  });
  let out = "";
  const heard: Array<() => void> = [];
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => {
      out += String(chunk);
      heard.forEach((check) => check());
    });
  }
  return {
    child,
    printed: (text: string) =>
      new Promise<void>((resolve) => {
        const check = (): void => void (out.includes(text) && resolve());
        heard.push(check);
        check();
      }),
    ended: new Promise<{ code: number | null; out: string }>((resolve) =>
      child.once("close", (code) => resolve({ code, out })),
    ),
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
      const { code, out } = await app.ended;
      expect(code).toBe(0);
      expect(out).not.toContain("s3cret");
      // eslint-disable-next-line no-control-regex -- what must not be there
      expect(out).not.toMatch(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/);
      const lines = linesOf(out);
      expect(lines[0]).toMatchObject({
        level: "info",
        message: `Listening on http://127.0.0.1:${app.port()}`,
        address: "127.0.0.1",
        port: app.port(),
        routes: 4,
        environment: "production",
      });
      expect(lines.map(({ message }) => String(message).slice(0, 40))).toEqual(
        expect.arrayContaining([
          "GET /ok 200",
          "GET /none 404",
          "Unhandled error in GET /boom",
          "GET /boom 500",
          "A waitUntil() promise failed",
          "Could not answer GET /bad",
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
    const { code, out } = await run(
      `globalThis.go = () => serve(micro(), { trustProxy: true }); ${start};`,
    ).ended;
    expect(linesOf(out)).toEqual([
      expect.objectContaining({ level: "error", message: "The server did not start" }),
    ]);
    expect(code).toBe(1);
  });

  it("leaves a process with handlers of its own alone, and other failures as they are", async () => {
    const own = await run(
      `process.on("unhandledRejection", (e) => console.log("own " + e.message)); serve(micro(), { port: 70000 });`,
    ).ended;
    expect(own.code).toBe(0);
    expect(own.out).toContain("own options.port");
    const other = await run(
      `serve(micro(), { port: 70000 }).catch(() => undefined); setTimeout(() => Promise.reject(new Error("other")), 50);`,
    ).ended;
    expect(other.code).toBe(1);
    expect(other.out).toContain("Error: other\n    at");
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
