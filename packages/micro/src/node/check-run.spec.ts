/**
 * serve() in a check run, in a process of its own: `expressots check` runs
 * `main.ts` with EXPRESSOTS_CHECK=1 and reads what it reported once it ends.
 */
import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { within } from "../../../../scripts/test-support/child-process";

const LIB = JSON.stringify(join(__dirname, "../../lib/cjs"));

jest.setTimeout(20_000);

let taken: Server;
let port: number;
// A development server that runs beside the check, on the application's port.
beforeAll(async () => {
  taken = createServer();
  await new Promise<void>((resolve) => taken.listen(0, "127.0.0.1", resolve));
  port = (taken.address() as AddressInfo).port;
});
afterAll(() => new Promise((resolve) => taken.close(resolve)));

/** Run a `main.ts` whose application has hooks that print. */
function run(
  main: string,
  env: Record<string, string> = {},
): Promise<{ code: number | null; out: string; err: string }> {
  const script = `
    const { micro } = require(${LIB}); const { serve } = require(${LIB} + "/node");
    const app = { handler: micro().handler, start: () => console.log("bootstrap"), stop: () => console.log("shutdown") };
    const options = { port: ${port}, hostname: "127.0.0.1", studio: { port: 0 } };
    const opened = () => process.getActiveResourcesInfo().filter((name) => /server/i.test(name)).length;
    ${main}`;
  const child = spawn(process.execPath, ["-e", script], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "development", EXPRESSOTS_CHECK: "1", ...env },
  });
  let out = "";
  let err = "";
  child.stdout?.on("data", (chunk) => (out += String(chunk)));
  child.stderr?.on("data", (chunk) => (err += String(chunk)));
  const ended = new Promise<{ code: number | null; out: string; err: string }>((resolve) =>
    child.once("close", (code) => resolve({ code, out, err })),
  );
  // A process that serves does not end by itself.
  return within(child, 15_000, ended);
}

describe("serve() in a check run", () => {
  it.each(["1", " TRUE "])(
    "with EXPRESSOTS_CHECK=%j opens no port, runs no hook, and lets the process end with 0",
    async (value) => {
      const { code, out, err } = await run(
        `serve(app, options).then((server) =>
          console.log("listening=" + server.listening, "opened=" + opened(), "signals=" + process.listenerCount("SIGTERM")));`,
        { EXPRESSOTS_CHECK: value },
      );
      expect(err).toBe("");
      expect(out).toContain("serve() started nothing and opened no port");
      expect(out).toContain("getRequestListener()");
      expect(out).toMatch(/listening=false opened=0 signals=0\n$/);
      expect(out).not.toMatch(/bootstrap|shutdown|Studio/);
      expect(code).toBe(0);
    },
  );

  it("goes on after it, so a v4 application started next still reports", async () => {
    // As getRequestListener() ends a check run.
    const { code, out } = await run(
      `(async () => { await serve(app, options); console.log("v4 checked"); process.exit(0); })();`,
    );
    expect(out).toMatch(/v4 checked\n$/);
    expect(code).toBe(0);
  });

  it("still refuses an option it would refuse, before a port opens", async () => {
    const { code, err } = await run(`serve(app, { ...options, shutdown: { timeout: -1 } });`);
    expect(err).toContain("cannot use -1 as shutdown.timeout.");
    expect(code).toBe(1);
  });

  it.each(["0", "false", ""])("starts as ever with EXPRESSOTS_CHECK=%j", async (value) => {
    const { code, out } = await run(
      `serve(app, { ...options, port: 0, studio: false }).then((server) => {
        console.log("listening=" + server.listening); server.close(); });`,
      { EXPRESSOTS_CHECK: value },
    );
    expect(out).toBe("bootstrap\nlistening=true\nshutdown\n");
    expect(code).toBe(0);
  });
});
