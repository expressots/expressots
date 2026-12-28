/**
 * The promise of a body can be kept, by a handler or by middleware, and
 * awaited after something else: what it rejects with is answered then, and so
 * is the next request. The server runs in a process of its own, on the built
 * package, as in shutdown.spec.ts.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { execFileSync, within } from "../../../../scripts/test-support/child-process";
import { connect } from "node:net";
import { join } from "node:path";

const LIB = JSON.stringify(join(__dirname, "../../lib/cjs"));

const APP = `
  const { micro } = require(${LIB}); const { serve } = require(${LIB} + "/node");
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const kept = (read) => async (request, ctx) => {
    const body = read(request, ctx);
    await wait(40);
    return { read: await body };
  };
  const app = micro({ environment: "production", maxBodySize: 64 })
    .get("/next", () => "next")
    .post("/handler", kept((request, ctx) => ctx.body()))
    .post("/twice", kept((request, ctx) => { void ctx.body(); return ctx.body(); }))
    .post("/middleware", async (request, ctx, next) => {
      const body = ctx.body();
      await wait(40);
      await body;
      return next();
    }, async (request, ctx) => ({ read: await ctx.body() }))
    .post("/not-awaited", async (request, ctx) => { void ctx.body(); await wait(40); return "done"; })
    .post("/json", kept((request) => request.json()))
    .post("/text", kept((request) => request.text()))
    .post("/formData", kept((request) => request.formData()))
    .post("/arrayBuffer", kept((request) => request.arrayBuffer()))
    .post("/blob", kept((request) => request.blob()));`;
const SERVED = `${APP}
  serve(app, { port: 0, hostname: "127.0.0.1", studio: false })
    .then((server) => console.log("port=" + server.address().port + ";"));`;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Starting a process takes seconds on Windows.
jest.setTimeout(20_000);

const long = JSON.stringify({ text: "x".repeat(100) });
const head = (target: string, ...more: Array<string>): string =>
  [
    `${target} HTTP/1.1`,
    "Host: a.test",
    "Connection: close",
    "Content-Type: application/json",
    ...more,
    "\r\n",
  ].join("\r\n");

describe("a body's promise that is kept, over serve()", () => {
  let server: { child: ChildProcess; port: number } | undefined;

  const running = async (): Promise<{ child: ChildProcess; port: number }> => {
    if (server && server.child.exitCode === null) return server;
    const child = spawn(process.execPath, ["-e", SERVED], { stdio: ["ignore", "pipe", "pipe"] });
    const started = new Promise<number>((resolve, reject) => {
      let out = "";
      let printed = "";
      child.stderr?.on("data", (chunk) => (printed += String(chunk)));
      child.stdout?.on("data", (chunk) => {
        out += String(chunk);
        const listening = /port=(\d+);/.exec(out);
        if (listening) resolve(Number(listening[1]));
      });
      child.once("exit", () => reject(new Error(`The server did not start.\n${printed}`)));
    });
    return (server = { child, port: await within(child, 15_000, started) });
  };
  afterAll(() => void server?.child.kill("SIGKILL"));

  /** Send pieces 20 ms apart, hang up after them if asked to, and give the answer. */
  const send = (port: number, pieces: Array<string>, hangUp = false): Promise<string> =>
    new Promise((resolve) => {
      const socket = connect(port, "127.0.0.1");
      let answer = "";
      socket.setTimeout(2000, () => socket.destroy());
      socket.on("data", (chunk) => (answer += String(chunk)));
      // Its answer is what counts where the server closes before all is sent.
      socket.on("error", () => undefined);
      socket.on("close", () => resolve(answer));
      socket.on("connect", async () => {
        for (const [index, piece] of pieces.entries()) {
          if (index > 0) await wait(20);
          if (!socket.destroyed) socket.write(piece);
        }
        if (hangUp) setTimeout(() => socket.destroy(), 20);
      });
    });

  /** Send a request, then another, and give what the first was answered with. */
  const ask = async (pieces: Array<string>, hangUp = false): Promise<string> => {
    const { child, port } = await running();
    const answer = await send(port, pieces, hangUp);
    await wait(60);
    expect(await send(port, [head("GET /next")])).toMatch(/^HTTP\/1.1 200 [^]*next/);
    expect(child.exitCode).toBe(null);
    return answer;
  };
  const malformed = (path: string): Array<string> => [
    head(`POST ${path}`, "Content-Length: 4") + "{bad",
  ];
  const cut = (path: string): Array<string> => [head(`POST ${path}`, "Content-Length: 7") + '{"a"'];

  describe.each(["/handler", "/twice", "/middleware"])("ctx.body(), %s", (path) => {
    it("gives the body", async () => {
      const answer = await ask([head(`POST ${path}`, "Content-Length: 7") + '{"a":1}']);
      expect(answer).toMatch(/^HTTP\/1.1 200 [^]*{"read":{"a":1}}/);
    });
    it("answers malformed JSON with 400", async () => {
      expect(await ask(malformed(path))).toMatch(/^HTTP\/1.1 400 [^]*not valid JSON/);
    });
    it("answers a body that says it is too large with 413", async () => {
      const pieces = [head(`POST ${path}`, `Content-Length: ${long.length}`) + long];
      expect(await ask(pieces)).toMatch(/^HTTP\/1.1 413 /);
    });
    it("answers a body that grows too large with 413", async () => {
      const chunk = `${long.length.toString(16)}\r\n${long}\r\n0\r\n\r\n`;
      const pieces = [head(`POST ${path}`, "Transfer-Encoding: chunked"), chunk];
      expect(await ask(pieces)).toMatch(/^HTTP\/1.1 413 /);
    });
    it("goes on after a client that hangs up", async () => {
      await ask(cut(path), true);
    });
  });

  it("leaves the answer of a handler that does not await it", async () => {
    expect(await ask(malformed("/not-awaited"))).toMatch(/^HTTP\/1.1 200 [^]*done/);
  });

  it.each(["/json", "/formData"])(
    "answers what the request's own %s rejects with",
    async (path) => {
      expect(await ask(malformed(path))).toMatch(/^HTTP\/1.1 500 /);
    },
  );

  it.each(["/json", "/text", "/formData", "/arrayBuffer", "/blob"])(
    "goes on after a client that hangs up on the request's own %s",
    async (path) => {
      await ask(cut(path), true);
    },
  );
});

it("a body's promise that is kept is answered over app.handler", () => {
  const asked = ["/handler", "/twice", "/middleware"].flatMap((path) => [
    [path, '{"a":1}'],
    [path, "{bad"],
    [path, long],
  ]);
  const script = `${APP}
    (async () => {
      const statuses = [];
      for (const [path, body] of ${JSON.stringify(asked)}) {
        const headers = { "content-type": "application/json" };
        const request = new Request("http://a.test" + path, { method: "POST", headers, body });
        statuses.push((await app.handler(request)).status);
      }
      console.log(JSON.stringify(statuses));
    })();`;
  const printed = execFileSync(process.execPath, ["-e", script], {
    encoding: "utf8",
    stdio: "pipe",
  });
  expect(JSON.parse(printed)).toEqual([200, 400, 413, 200, 400, 413, 200, 400, 413]);
}, 130_000);
