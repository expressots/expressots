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
import { within } from "../../../../scripts/test-support/child-process";
import { micro } from "../micro";
import { serve } from "./index";

const LIB = JSON.stringify(join(__dirname, "../../lib/cjs"));

const WINDOWS = process.platform === "win32";

// Starting a process, and a refused connection, take seconds on Windows.
jest.setTimeout(20_000);

interface Run {
  port: number;
  /**
   * Resolves when the process ends, to its exit code and what it printed.
   * `out` has what the application and the framework's `info` lines say, `err`
   * its warnings and errors. They arrive through two pipes, so nothing tells
   * which of two lines came first when they are not in the same one.
   */
  ended: Promise<{
    code: number | null;
    signal: string | null;
    out: string;
    err: string;
    ms: number;
  }>;
  signal(name?: NodeJS.Signals): void;
  /** Resolves once `out` has `text`. */
  printed(text: string): Promise<void>;
}

const running: Array<() => void> = [];
afterEach(() => running.splice(0).forEach((kill) => kill()));

/**
 * Serve `/slow`, which takes 400 ms, and `/fast`, with a `stop()` that prints,
 * and wait until the process has printed `until`.
 */
async function run(
  options = "{}",
  { stop = "", before = "", start = "", until = ";" } = {},
): Promise<Run> {
  const script = `
    if (${WINDOWS}) process.on("message", (name) => process.emit(name, name));
    const { micro } = require(${LIB}); const { serve } = require(${LIB} + "/node");
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const app = micro().get("/fast", () => ({ ok: true }))
      .get("/slow", async () => { console.log("begun"); await wait(400); return { slow: true }; })
      .get("/later", (request, ctx) => { ctx.waitUntil(wait(300).then(() => console.log("written"))); return { ok: true }; });
    ${before}
    serve({ handler: app.handler, start: async () => { ${start} },
        stop: async () => { ${stop} console.log("stopped"); } },
      { port: 0, hostname: "127.0.0.1", studio: false, ...${options} })
      .then((server) => console.log("port=" + server.address().port + ";"));`;
  const child = spawn(process.execPath, ["-e", script], {
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  running.push(() => child.kill("SIGKILL"));
  let out = "";
  let err = "";
  const heard: Array<() => void> = [];
  child.stdout?.on("data", (chunk) => {
    out += String(chunk);
    heard.forEach((check) => check());
  });
  child.stderr?.on("data", (chunk) => (err += String(chunk)));
  let signalled = 0;
  // Its limit is below the test's: a process that hangs is killed, and the test says what it wrote.
  const ended = within(
    child,
    15_000,
    new Promise<Awaited<Run["ended"]>>((resolve) =>
      child.once("close", (code, signal) =>
        resolve({ code, signal, out, err, ms: Date.now() - signalled }),
      ),
    ),
  );
  const printed = (text: string): Promise<void> =>
    new Promise((resolve, reject) => {
      ended.catch(reject);
      const check = (): void => void (out.includes(text) && resolve());
      heard.push(check);
      check();
    });
  await printed(until);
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

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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
      const { code, out, err, ms } = await app.ended;
      expect(out).toMatch(/stopped\n$/);
      expect(err).toBe("");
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
    const { code, out, err, ms } = await app.ended;
    expect([code, out.split(";\n")[1]]).toEqual([0, "stopped\n"]);
    expect(err).toBe("");
    expect(ms).toBeLessThan(4000);
  });

  it("does not wait for a client that has its answer and still sends a large body", async () => {
    const app = await run();
    const socket = connect({ port: app.port, host: "127.0.0.1", allowHalfOpen: true });
    socket.on("error", () => undefined).resume();
    const answered = new Promise((resolve) => socket.once("end", resolve));
    socket.write("POST /none HTTP/1.1\r\nHost: a\r\nContent-Length: 1000000\r\n\r\npart");
    await answered;
    app.signal();
    const { code, err } = await app.ended;
    // Its timeout, which would cut the connection off, makes the code 1.
    expect([code, err]).toEqual([0, ""]);
  });

  it("lets a slow client read an answer that has ended", async () => {
    const size = 30 * 1024 * 1024;
    const before = `app.get("/big", () => "a".repeat(${size}));`;
    const app = await run("{}", { before });
    const client = connect(app.port, "127.0.0.1");
    client.on("error", () => undefined);
    const closed = new Promise((resolve) => client.once("close", resolve));
    client.write("GET /big HTTP/1.1\r\nHost: a\r\n\r\n");
    await new Promise((resolve) => client.once("readable", resolve));
    app.signal();
    // Windows may take all of the answer at once: then the process just ends.
    await Promise.race([app.printed("finishing the requests"), app.ended]);
    // Longer than the pause between two looks at the connections.
    await new Promise((resolve) => setTimeout(resolve, 200));
    let read = 0;
    client.on("data", (part) => (read += part.length));
    await closed;
    expect(read).toBeGreaterThan(size);
    expect((await app.ended).code).toBe(0);
  });

  it("finishes the work a handler gave waitUntil() before stop()", async () => {
    const app = await run();
    await answerOf(app.port, "/later");
    app.signal();
    const { code, out, err } = await app.ended;
    expect(code).toBe(0);
    expect(out).toMatch(/written\nstopped\n$/);
    expect(err).toBe("");
  });

  it("cuts off what outlasts the timeout, still stops the application, and exits 1", async () => {
    const app = await run("{ shutdown: { timeout: 50 } }", {
      // One stream, to keep the order: the warning comes before stop().
      before: "console.warn = console.log;",
    });
    const slow = answerOf(app.port, "/slow");
    slow.catch(() => undefined);
    await app.printed("begun");
    app.signal();
    await expect(slow).rejects.toThrow();
    const { code, out, err, ms } = await app.ended;
    expect(code).toBe(1);
    expect(out).toMatch(/shutdown: \{ timeout \}.*\nstopped\n$/);
    expect(err).toBe("");
    expect(ms).toBeLessThan(4000);
  });

  it.each([
    [
      "hangs",
      "await new Promise(() => setInterval(() => {}, 1000));",
      "The application's stop() took longer than ",
    ],
    ["fails", "throw new Error('stuck');", "did not stop cleanly"],
  ])("exits 1 when stop() %s, and says so", async (_, stop, message) => {
    const app = await run("{ shutdown: { timeout: 50 } }", { stop });
    app.signal();
    const { code, err } = await app.ended;
    expect(code).toBe(1);
    expect(err).toContain(message);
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
    const { code, out, err } = await app.ended;
    expect(out).toMatch(/\nstopped\nv4 SIGTERM\n$/);
    expect(err).toBe("");
    expect(code).toBe(0);
  });

  it.each([
    ["the application's stop() fails", "throw new Error('stuck');", "", "out", "v4 SIGTERM"],
    [
      "the fallback's fails",
      "",
      "throw new Error('stuck');",
      "err",
      "The fallback did not stop cleanly",
    ],
    [
      "the fallback's hangs",
      "",
      "await wait(9000);",
      "err",
      "Stopping the fallback took longer than ",
    ],
    [
      "both share the time",
      "await wait(200);",
      "await wait(200);",
      "err",
      "Stopping the fallback took",
    ],
    [
      "the application's takes all the time",
      "await wait(9000);",
      "",
      "err",
      "The application's stop() took longer than ",
    ],
    [
      "the application's hangs, stops the fallback",
      "await new Promise(() => {});",
      "",
      "out",
      "v4 SIGTERM",
    ],
  ] as const)("exits 1 when %s, and says so", async (_, stop, stopV4, stream, message) => {
    const app = await run("{ fallback, shutdown: { timeout: 300 } }", { stop, ...v4(stopV4) });
    app.signal();
    const { code, ms, ...printed } = await app.ended;
    expect(printed[stream]).toContain(message);
    expect(code).toBe(1);
    expect(ms).toBeLessThan(4000);
  });

  it("names both when the application's stop() and the fallback's hang", async () => {
    const hangs = "await new Promise(() => {});";
    const app = await run("{ fallback, shutdown: { timeout: 300 } }", {
      stop: hangs,
      ...v4(hangs),
    });
    app.signal();
    const { code, err } = await app.ended;
    expect(err).toMatch(/^.*The application's stop\(\) took.*\n.*Stopping the fallback took.*\n$/);
    expect(code).toBe(1);
  });

  // `/never` has no answer, `/held` has one once a second SIGTERM has come.
  const held = `
    app.get("/never", () => { console.log("begun"); return new Promise(() => {}); })
      .get("/held", () => new Promise((resolve) => {
        let signals = 0;
        process.on("SIGTERM", () => ++signals === 2 && setTimeout(resolve, 50, { held: true }));
        console.log("begun");
      }));`;

  it("leaves stop() the rest of the one timeout when requests never end", async () => {
    const app = await run("{ shutdown: { timeout: 1000 } }", {
      before: held,
      stop: 'console.log("stopping"); await new Promise(() => {});',
    });
    answerOf(app.port, "/never").catch(() => undefined);
    await app.printed("begun");
    app.signal();
    const { code, out, err } = await app.ended;
    expect(out).toContain("stopping");
    expect(err).toContain("after 800 ms and were cut off");
    // Of what the process says it gave stop(), so that a busy machine changes nothing.
    const given = Number(/stop\(\) took longer than (\d+) ms/.exec(err)?.[1]);
    expect(given).toBeLessThanOrEqual(201);
    expect(code).toBe(1);
  });

  it("ends at once on a second Ctrl+C", async () => {
    const app = await run("{}", { before: held });
    answerOf(app.port, "/never").catch(() => undefined);
    await app.printed("begun");
    app.signal("SIGINT");
    await app.printed("finishing the requests");
    await wait(300); // sooner it is the echo of the first
    app.signal("SIGINT");
    const { code, out } = await app.ended;
    expect(code).toBe(130);
    expect(out).not.toContain("stopped");
  });

  it("loses no request when a platform repeats its SIGTERM", async () => {
    const app = await run("{}", { before: held });
    const answer = answerOf(app.port, "/held");
    await app.printed("begun");
    app.signal();
    await app.printed("finishing the requests");
    await wait(300);
    app.signal();
    expect(await answer).toBe('{"held":true}');
    const { code, out } = await app.ended;
    expect(out).toMatch(/stopped\n$/);
    expect(code).toBe(0);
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
    const { signal, out, err } = await app.ended;
    expect(signal).toBe("SIGTERM");
    expect(out).not.toContain("stopped");
    expect(err).toBe("");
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
        "Give milliseconds, 0 or more, such as 10_000, or shutdown: false",
      );
      expect(start).not.toHaveBeenCalled();
    },
  );
});

describe("serve() on a signal while the application starts", () => {
  /** Prints when a port opens, and gives a v4 application, as far as serve() knows one. */
  const before = `
    const { Server } = require("node:http"); const { listen } = Server.prototype;
    Server.prototype.listen = function (...args) {
      this.once("listening", () => console.log("opened"));
      const server = listen.apply(this, args);
      if (globalThis.onListen) globalThis.onListen();
      return server;
    };
    const fallback = Object.assign((req, res) => res.end("v4"),
      { [Symbol.for("expressots.micro.stop")]: async (signal) => console.log("v4 " + signal) });`;
  const slow = `console.log("starting"); await wait(500); console.log("started");`;
  const hanging = `console.log("starting"); await new Promise(() => setInterval(() => {}, 1000));`;
  const until = "starting\n";

  it.each(["SIGTERM", "SIGINT"] as const)(
    "on %s calls stop() at once, waits for start(), stops the fallback last, opens no port and exits 0",
    async (name) => {
      const app = await run("{ fallback }", { before, start: slow, until });
      app.signal(name);
      const { code, out, err } = await app.ended;
      expect(out).toContain(`${name}: the application is still starting`);
      expect(out).toMatch(new RegExp(`\\nstopped\\nstarted\\nv4 ${name}\\n$`));
      expect(out).not.toMatch(/opened|port=/);
      expect(err).toBe("");
      expect(code).toBe(0);
    },
  );

  it("takes the echo of a signal for the same one, as tsx sends it", async () => {
    const app = await run("{}", { before, start: slow, until });
    app.signal();
    await app.printed("still starting");
    app.signal();
    const { code, out, err } = await app.ended;
    expect(out).toMatch(/\nstopped\nstarted\n$/);
    expect(err).toBe("");
    expect(code).toBe(0);
  });

  it.each([
    ["SIGTERM", 143],
    ["SIGINT", 130],
  ] as const)("ends at once on a second %s, with status %d", async (name, status) => {
    const app = await run("{}", { before, start: hanging, until });
    app.signal(name);
    await app.printed("still starting");
    await new Promise((resolve) => setTimeout(resolve, 400));
    app.signal(name);
    const { code, out, err, ms } = await app.ended;
    expect(code).toBe(status);
    expect(out).not.toContain("opened");
    expect(err).toBe("");
    expect(ms).toBeLessThan(4000);
  });

  // As createApp()'s: stop() waits for the bootstrap() that runs.
  it.each([
    ["does not wait for it", ""],
    ["waits for it", "await new Promise(() => {});"],
  ])(
    "ends within one timeout of the signal when start() hangs and stop() %s, stops the fallback, and exits 1",
    async (_, stop) => {
      const options = "{ fallback, shutdown: { timeout: 1500 } }";
      const app = await run(options, { before, start: hanging, stop, until });
      app.signal();
      const { code, out, err, ms } = await app.ended;
      expect(err).toMatch(
        /The application's start\(\) took longer than \d+ ms\. Give a bootstrap\(\) that can hang a time limit of its own\./,
      );
      expect(err.trim().split("\n")).toHaveLength(1);
      expect(out).toMatch(/v4 SIGTERM\n$/);
      expect(out + err).not.toContain("opened");
      expect(code).toBe(1);
      // A tenth is kept back for the fallback.
      expect(ms).toBeGreaterThanOrEqual(1340);
      // Twice the timeout would be 3000.
      expect(ms).toBeLessThan(2900);
    },
  );

  it.each([
    ["the application's stop()", "await wait(9000);", "", "The application's stop()"],
    ["the fallback", "", "await wait(9000);", "Stopping the fallback"],
  ])("names %s when that is what hangs", async (_, stop, stopV4, what) => {
    const app = await run("{ fallback, shutdown: { timeout: 1200 } }", {
      ...{ until, start: slow, stop },
      before: before
        .replace("async (signal) =>", `async (signal) => { ${stopV4}`)
        .replace('"v4 " + signal)', '"v4 " + signal); }'),
    });
    app.signal();
    const { code, out, err, ms } = await app.ended;
    expect(err).toContain(`${what} took longer than `);
    expect(err.trim().split("\n")).toHaveLength(1);
    expect(out.includes("v4 SIGTERM")).toBe(stopV4 === "");
    expect(code).toBe(1);
    expect(ms).toBeLessThan(2300);
  });

  it("does not take a start() that gives up because stop() was called for one that failed", async () => {
    const app = await run("{ fallback }", {
      ...{ before, until, start: `${slow} throw new Error("stop() was called.");` },
    });
    app.signal();
    const { code, out, err } = await app.ended;
    expect(out).toMatch(/\nstopped\nstarted\nv4 SIGTERM\n$/);
    expect(err).toBe("");
    expect(code).toBe(0);
  });

  it("stops everything also when start() then fails, says why, and exits 1", async () => {
    // serve() does not reject: nobody handles that here, and Node would end the process.
    const app = await run("{ fallback }", {
      ...{ before, until, start: `${slow} throw new Error("no database");` },
    });
    app.signal();
    const { code, out, err } = await app.ended;
    expect(err).toContain("The server did not start");
    expect(err).toContain("no database");
    expect(out).toContain("\nstopped\nstarted\nv4 SIGTERM\n");
    expect(code).toBe(1);
  });

  it("opens no port when the signal comes while the host name is looked up", async () => {
    // Raised by the process itself: from outside no signal hits that moment.
    const app = await run('{ fallback, hostname: "localhost" }', {
      before: `${before} globalThis.onListen = () => process.emit("SIGTERM", "SIGTERM");`,
      until: "v4 SIGTERM",
    });
    const { code, out, err } = await app.ended;
    expect(out).toBe("stopped\nv4 SIGTERM\n");
    expect(err).toBe("");
    expect(code).toBe(0);
  });

  it("still answers another server's request in progress, which a second signal does not cut off", async () => {
    const app = await run("{}", {
      start: `const other = await serve({ handler: app.handler }, { port: 0, hostname: "127.0.0.1", studio: false });
        console.log("port=" + other.address().port + ";"); await wait(500); console.log("started");`,
    });
    const slowAnswer = answerOf(app.port, "/slow");
    await app.printed("begun");
    app.signal();
    await new Promise((resolve) => setTimeout(resolve, 250));
    app.signal();
    expect(await slowAnswer).toBe('{"slow":true}');
    const { code, out, err } = await app.ended;
    expect(out).toMatch(/\nstopped\n.*finishing the requests.*\nstarted\n$/);
    expect(err).toBe("");
    expect(code).toBe(0);
  });

  // On Windows nothing would be tested: no signal reaches the process.
  (WINDOWS ? it.skip : it)("with shutdown: false leaves the signal to the process", async () => {
    const app = await run("{ shutdown: false }", { start: hanging, until });
    app.signal();
    const { signal, out, err } = await app.ended;
    expect(signal).toBe("SIGTERM");
    expect(out).toBe("starting\n");
    expect(err).toBe("");
  });

  it("handles signals from before start() on, and no more once it has failed", async () => {
    const before = process.listenerCount("SIGTERM");
    let during = 0;
    const app = {
      handler: micro().handler,
      start: (): never => {
        during = process.listenerCount("SIGTERM");
        throw new Error("no database");
      },
    };
    await expect(serve(app, { port: 0, studio: false })).rejects.toThrow("no database");
    expect([during, process.listenerCount("SIGTERM")]).toEqual([before + 1, before]);
    const taken = await serve(micro(), { port: 0, hostname: "127.0.0.1", studio: false });
    const { port } = taken.address() as { port: number };
    await expect(
      serve(micro(), { port, hostname: "127.0.0.1", studio: false }),
    ).rejects.toMatchObject({ code: "EXP4001" });
    await new Promise((resolve) => taken.close(resolve));
    expect(process.listenerCount("SIGTERM")).toBe(before);
  });
});
