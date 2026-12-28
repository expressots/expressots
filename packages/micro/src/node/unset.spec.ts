import { spawn } from "node:child_process";
import { within } from "../../../../scripts/test-support/child-process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A real process, started as `node server.js` on a server where nobody set
// NODE_ENV, with a Studio agent installed: the built package is copied beside
// one that opens a port. What Jest sets does not reach it.
const PACKAGE = join(__dirname, "../..");

// Starting a process takes seconds on Windows and on a busy machine.
jest.setTimeout(20_000);

const SERVER = `
  const { micro } = require("@expressots/micro");
  const { serve } = require("@expressots/micro/node");
  const app = micro().get("/boom", () => { throw new Error("user=admin"); });
  serve(app, { port: 0, hostname: "127.0.0.1" }).then(async (server) => {
    const answer = await fetch("http://127.0.0.1:" + server.address().port + "/boom");
    const { detail } = await answer.json();
    console.log("ANSWER " + JSON.stringify({ detail, studio: globalThis.agentPort > 0 }));
    process.exit();
  });`;

const AGENT = `
  const { createServer } = require("node:net");
  exports.StudioAgent = class {
    start() {
      this.server = createServer();
      return new Promise((done) => this.server.listen(0, "127.0.0.1", () => {
        globalThis.agentPort = this.server.address().port;
        done();
      }));
    }
    stop() { this.server.close(); return Promise.resolve(); }
    wrapFetch(handler) { return handler; }
  };`;

describe("a server started by hand", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "micro-unset-"));
    const scope = join(dir, "node_modules/@expressots");
    mkdirSync(join(scope, "studio-agent"), { recursive: true });
    cpSync(join(PACKAGE, "lib"), join(scope, "micro/lib"), { recursive: true });
    cpSync(join(PACKAGE, "package.json"), join(scope, "micro/package.json"));
    writeFileSync(join(scope, "studio-agent/index.js"), AGENT);
    writeFileSync(join(dir, "server.js"), SERVER);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  async function run(nodeEnv?: string) {
    const env = { ...process.env, NODE_ENV: nodeEnv };
    if (nodeEnv === undefined) delete env.NODE_ENV;
    const child = spawn(process.execPath, ["server.js"], { cwd: dir, env });
    let out = "";
    child.stdout.on("data", (chunk) => (out += String(chunk)));
    child.stderr.on("data", (chunk) => (out += String(chunk)));
    await within(child, 15_000, new Promise((resolve) => child.once("close", resolve)));
    const lines = out.trimEnd().split("\n");
    const answer = lines.find((line) => line.startsWith("ANSWER "));
    if (!answer) throw new Error(out);
    return {
      ...(JSON.parse(answer.slice(7)) as { detail: string; studio: boolean }),
      log: lines.filter((line) => line !== answer),
    };
  }

  it("shows nothing without NODE_ENV", async () => {
    const { detail, studio, log } = await run();
    expect(detail).toBe("An unexpected error occurred.");
    expect(studio).toBe(false);
    const messages = log.map((line) => (JSON.parse(line) as { message: string }).message);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Listening on"),
        expect.stringContaining("GET /boom"),
      ]),
    );
  });

  it("shows all of it with NODE_ENV=development", async () => {
    const { detail, studio, log } = await run("development");
    expect(detail).toBe("user=admin");
    expect(studio).toBe(true);
    expect(log.join("\n")).toContain("Studio agent listening");
    expect(log.filter((line) => line.startsWith("{"))).toEqual([]);
  });
});
