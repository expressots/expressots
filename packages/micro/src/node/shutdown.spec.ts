/**
 * serve() on SIGTERM and SIGINT, in a process of its own: the built package
 * (CI builds before it tests), a real server and real signals. Windows has
 * none to send, `kill()` ends a process there without running its handlers, so
 * the process is told to raise the signal itself, as Node does for a Ctrl+C.
 */
import { spawn } from "node:child_process";
import { get } from "node:http";
import { connect } from "node:net";
import { join } from "node:path";
import { micro } from "../micro";
import { serve } from "./index";

const LIB = JSON.stringify(join(__dirname, "../../lib/cjs"));

const WINDOWS = process.platform === "win32";

// Starting a process, and a refused connection, take seconds on Windows.
jest.setTimeout(20_000);

interface Run {
  port: number;
  /** Resolves when the process ends, to its exit code and what it printed. */
  ended: Promise<{ code: number | null; signal: string | null; out: string; ms: number }>;
  signal(name?: NodeJS.Signals): void;
  printed(text: string): Promise<void>;
}

const running: Array<() => void> = [];
afterEach(() => running.splice(0).forEach((kill) => kill()));

/** Serve `/slow`, which takes 400 ms, and `/fast`, with a `stop()` that prints. */
async function run(options = "{}", { stop = "", before = "" } = {}): Promise<Run> {
  const script = `
    if (${WINDOWS}) process.on("message", (name) => process.emit(name, name));
    const { micro } = require(${LIB}); const { serve } = require(${LIB} + "/node");
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const app = micro().get("/fast", () => ({ ok: true }))
      .get("/slow", async () => { console.log("begun"); await wait(400); return { slow: true }; })
      .get("/later", (request, ctx) => { ctx.waitUntil(wait(300).then(() => console.log("written"))); return { ok: true }; });
    ${before}
    serve({ handler: app.handler, stop: async () => { ${stop} console.log("stopped"); } },
      { port: 0, hostname: "127.0.0.1", studio: false, ...${options} })
      .then((server) => console.log("port=" + server.address().port + ";"));`;
  const child = spawn(process.execPath, ["-e", script], {
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  running.push(() => child.kill("SIGKILL"));
  let out = "";
  const heard: Array<() => void> = [];
  const listen = (chunk: Buffer): void => {
    out += String(chunk);
    heard.forEach((check) => check());
  };
  child.stdout?.on("data", listen);
  child.stderr?.on("data", listen);
  let signalled = 0;
  const ended = new Promise<Awaited<Run["ended"]>>((resolve) =>
    child.once("close", (code, signal) =>
      resolve({ code, signal, out, ms: Date.now() - signalled }),
    ),
  );
  const printed = (text: string): Promise<void> =>
    new Promise((resolve) => {
      const check = (): void => void (out.includes(text) && resolve());
      heard.push(check);
      check();
    });
  await printed(";");
  return {
    port: Number(/port=(\d+);/.exec(out)?.[1]),
    ended,
    printed,
    signal: (name = "SIGTERM") => {
      signalled ||= Date.now();
      if (WINDOWS) child.send(name);
      else child.kill(name);
    },
  };
}

const answerOf = async (port: number, path: string): Promise<string> =>
  (await fetch(`http://127.0.0.1:${port}${path}`)).text();

describe("serve() on a signal", () => {
  it.each(["SIGTERM", "SIGINT"] as const)(
    "on %s answers the request in progress, takes no new one, stops the application and exits 0",
    async (name) => {
      const app = await run();
      // fetch() keeps its connection open, which must not delay the end.
      expect(await answerOf(app.port, "/fast")).toBe('{"ok":true}');
      const slow = answerOf(app.port, "/slow");
      await app.printed("begun");
      app.signal(name);
      // npm passes on a Ctrl+C the shell already sent.
      app.signal(name);
      await app.printed("finishing the requests");
      await expect(
        new Promise((resolve, reject) =>
          get({ port: app.port, host: "127.0.0.1", path: "/fast" }, resolve).once("error", reject),
        ),
      ).rejects.toThrow("ECONNREFUSED");
      expect(await slow).toBe('{"slow":true}');
      const { code, out, ms } = await app.ended;
      expect(out).toMatch(/stopped\n$/);
      expect(code).toBe(0);
      expect(ms).toBeLessThan(4000);
    },
  );

  it("does not wait for a connection that has sent nothing, and says nothing when idle", async () => {
    const app = await run();
    const socket = connect(app.port, "127.0.0.1").on("error", () => undefined);
    await new Promise((resolve) => socket.once("connect", resolve));
    await answerOf(app.port, "/fast");
    app.signal();
    const { code, out, ms } = await app.ended;
    expect([code, out.split(";\n")[1]]).toEqual([0, "stopped\n"]);
    expect(ms).toBeLessThan(4000);
  });

  it("finishes the work a handler gave waitUntil() before stop()", async () => {
    const app = await run();
    await answerOf(app.port, "/later");
    app.signal();
    const { code, out } = await app.ended;
    expect(code).toBe(0);
    expect(out).toMatch(/written\nstopped\n$/);
  });

  it("cuts off what outlasts the timeout, still stops the application, and exits 1", async () => {
    const app = await run("{ shutdown: { timeout: 50 } }");
    const slow = answerOf(app.port, "/slow");
    slow.catch(() => undefined);
    await app.printed("begun");
    app.signal();
    await expect(slow).rejects.toThrow();
    const { code, out, ms } = await app.ended;
    expect(code).toBe(1);
    expect(out).toContain("shutdown: { timeout }");
    expect(out).toMatch(/stopped\n$/);
    expect(ms).toBeLessThan(4000);
  });

  it.each([
    ["hangs", "await new Promise(() => setInterval(() => {}, 1000));", "took longer than 50 ms"],
    ["fails", "throw new Error('stuck');", "did not stop cleanly"],
  ])("exits 1 when stop() %s, and says so", async (_, stop, message) => {
    const app = await run("{ shutdown: { timeout: 50 } }", { stop });
    app.signal();
    const { code, out } = await app.ended;
    expect(code).toBe(1);
    expect(out).toContain(message);
  });

  // The listener of a v4 application, as far as serve() knows one.
  const v4 = (stop: string): { before: string } => ({
    before: `const fallback = Object.assign(
      async (req, res) => { console.log("v4 begun"); await wait(300); res.end("v4"); },
      { [Symbol.for("expressots.micro.stop")]: async (signal) => { ${stop} console.log("v4 " + signal); } });`,
  });

  it("answers the fallback's request in progress too, and stops it last, with the signal", async () => {
    const app = await run("{ fallback }", v4("await wait(50);"));
    const answers = [answerOf(app.port, "/slow"), answerOf(app.port, "/old")];
    await app.printed("v4 begun");
    await app.printed("\nbegun");
    app.signal();
    expect(await Promise.all(answers)).toEqual(['{"slow":true}', "v4"]);
    const { code, out } = await app.ended;
    expect(out).toMatch(/\nstopped\nv4 SIGTERM\n$/);
    expect(code).toBe(0);
  });

  it.each([
    ["the application's stop() fails", "throw new Error('stuck');", "", "v4 SIGTERM"],
    ["the fallback's fails", "", "throw new Error('stuck');", "The fallback did not stop cleanly"],
    [
      "the fallback's hangs",
      "",
      "await wait(9000);",
      "Stopping the fallback took longer than 300 ms",
    ],
    ["both share the time", "await wait(200);", "await wait(200);", "Stopping the fallback took"],
    [
      "the application's takes all the time",
      "await wait(9000);",
      "",
      "The fallback was not stopped: the application's stop() took longer than 300 ms",
    ],
  ])("exits 1 when %s, and says so", async (_, stop, stopV4, message) => {
    const app = await run("{ fallback, shutdown: { timeout: 300 } }", { stop, ...v4(stopV4) });
    app.signal();
    const { code, out, ms } = await app.ended;
    expect(out).toContain(message);
    expect(code).toBe(1);
    expect(ms).toBeLessThan(4000);
  });

  it("finishes every server of the process before it exits", async () => {
    const app = await run("{}", {
      before: `serve({ handler: app.handler, stop: async () => { await wait(200); console.log("other stopped"); } },
        { port: 0, hostname: "127.0.0.1", studio: false });`,
    });
    app.signal();
    const { code, out } = await app.ended;
    expect(code).toBe(0);
    expect(out).toContain("stopped\nother stopped");
  });

  // On Windows nothing would be tested: no signal reaches the process.
  (WINDOWS ? it.skip : it)("with shutdown: false leaves signals to the process", async () => {
    const app = await run("{ shutdown: false }");
    app.signal();
    const { signal, out } = await app.ended;
    expect(signal).toBe("SIGTERM");
    expect(out).not.toContain("stopped");
  });

  it("handles signals only while a server is open", async () => {
    const before = process.listenerCount("SIGTERM");
    const options = { port: 0, hostname: "127.0.0.1", studio: false };
    const servers = [await serve(micro(), options), await serve(micro(), options)];
    expect(process.listenerCount("SIGTERM")).toBe(before + 1);
    for (const server of servers) await new Promise((resolve) => server.close(resolve));
    expect(process.listenerCount("SIGTERM")).toBe(before);
  });

  it.each([Number.NaN, -1, "10s"])(
    "refuses a timeout of %p before anything starts",
    async (value) => {
      const start = jest.fn();
      const app = { handler: micro().handler, start };
      await expect(serve(app, { shutdown: { timeout: value as number } })).rejects.toThrow(
        "Give milliseconds, 0 or more, or shutdown: false",
      );
      expect(start).not.toHaveBeenCalled();
    },
  );
});
