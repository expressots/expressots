// When the agent stops, the commands it runs end with all they started, and
// nothing follows them. A fix finishes alone. The commands are stand-ins that
// run until the test tells them to finish (`stand-in.fixture.mjs`).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { StudioAgent } from "./agent.js";
import { CoverageEngine } from "./coverage/coverage-engine.js";
import { computeDiffCoverage } from "./coverage/git-diff.js";
import { runCoverageCommand } from "./coverage/runner.js";
import { removeFolder } from "./remove-folder.fixture.mjs";
import { SecurityEngine } from "./security/index.js";
import { runNpmAudit } from "./security/npm-audit.js";
import { OsvCache } from "./security/osv-cache.js";
import { OsvClient } from "./security/osv-client.js";

const here = (file: string): string =>
  fileURLToPath(new URL(file, import.meta.url));
const STAND_IN = here("./stand-in.fixture.mjs");
const TEN_MINUTES = 10 * 60 * 1000;

// A test starts up to eight processes one after another, which takes long on
// a busy machine, most of all on Windows. The limit is for a test that hangs.
vi.setConfig({ testTimeout: 30_000 });

const real =
  await vi.importActual<typeof import("node:child_process")>(
    "node:child_process",
  );
// Runs the stand-in for git, npm and npx, with all the options but the shell.
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: vi.fn(),
}));

/** One process of a stand-in, which runs. */
interface Running {
  name: string;
  args: string[];
  /** Resolves when the process has ended, with whether it had finished. */
  ended: Promise<boolean>;
  /** Let it print this, and end by itself. */
  finish(output: string): void;
}

/** A stand-in with the process it started. */
interface Command extends Pick<Running, "name" | "args"> {
  /** Whether each of the two had finished when it ended. */
  ended: Promise<boolean[]>;
  /** Let both end by themselves, the command after it printed this. */
  finish(output?: string): void;
}

let dir = "";
let server: net.Server;
let sockets: net.Socket[];
let arrived: Running[];
let waiting: Array<(running: Running) => void>;
let applications: ChildProcess[];
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown): void => void unhandled.push(reason);

beforeEach(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "studio-stop-")));
  fs.writeFileSync(
    path.join(dir, "package.json"),
    '{"devDependencies":{"vitest":"1.0.0"}}',
  );
  sockets = [];
  arrived = [];
  waiting = [];
  applications = [];
  unhandled.length = 0;
  process.on("unhandledRejection", onUnhandled);

  server = net.createServer((socket) => {
    sockets.push(socket);
    let text = "";
    const ended = new Promise<boolean>((resolve) =>
      socket.on("close", () => resolve(text.endsWith("finished\n"))),
    );
    // A process that was killed may reset its connection.
    socket.on("error", () => undefined);
    socket.on("data", (chunk) => {
      const first = !text.includes("\n");
      text += chunk;
      if (!first || !text.includes("\n")) return;
      const running: Running = {
        ...(JSON.parse(text.split("\n")[0]) as Pick<Running, "name" | "args">),
        ended,
        finish: (output) => void socket.write(output),
      };
      const next = waiting.shift();
      if (next) next(running);
      else arrived.push(running);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv(
    "STAND_IN_PORT",
    String((server.address() as net.AddressInfo).port),
  );

  // OSV answers that it knows nothing.
  vi.stubGlobal("fetch", async () => Response.json({ results: [] }));
  vi.mocked(spawn).mockImplementation(((
    cmd: string,
    args: string[],
    options: object,
  ) =>
    ["git", "npm", "npx"].includes(cmd)
      ? real.spawn(process.execPath, [STAND_IN, cmd, ...args], {
          ...options,
          shell: false,
        })
      : real.spawn(cmd, args, options)) as typeof spawn);
});

afterEach(async () => {
  vi.useRealTimers();
  // Each stand-in ends with its connection, also one that a test left.
  for (const socket of sockets) socket.destroy();
  for (const application of applications) application.kill();
  await new Promise((resolve) => server.close(resolve));
  process.off("unhandledRejection", onUnhandled);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(spawn).mockReset();
  await removeFolder(dir);
  expect(unhandled).toEqual([]);
});

const nextProcess = (): Promise<Running> => {
  const running = arrived.shift();
  return running
    ? Promise.resolve(running)
    : new Promise((resolve) => waiting.push(resolve));
};

/** The next stand-in that is started. */
async function nextCommand(): Promise<Command> {
  const both = [await nextProcess(), await nextProcess()];
  const command = both.find(({ name }) => name !== "child")!;
  return {
    name: command.name,
    args: command.args,
    ended: Promise.all(both.map((one) => one.ended)),
    finish: (output = "done") => {
      for (const one of both) one.finish(one === command ? output : " ");
    },
  };
}

const KILLED = [false, false];
const FINISHED = [true, true];

const commandsStarted = (): string[] =>
  vi
    .mocked(spawn)
    .mock.calls.map(([cmd]) => cmd)
    .filter((cmd) => ["git", "npm", "npx"].includes(cmd));

const write = (name: string, text: string): void => {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const coverageEngine = (): CoverageEngine =>
  new CoverageEngine({ cwd: dir, dbPath: path.join(dir, ".studio/studio.db") });

function securityEngine(): SecurityEngine {
  write("package-lock.json", '{"lockfileVersion":3,"packages":{}}');
  return new SecurityEngine({
    cwd: dir,
    dbPath: path.join(dir, ".studio/studio.db"),
    getRoutes: () => [],
    getStructure: () => null,
    getExchanges: () => [],
    getLogs: () => [],
  });
}

/** An audit that found something `npm audit fix` can correct. */
const AUDIT = JSON.stringify({
  vulnerabilities: {
    "left-pad": {
      name: "left-pad",
      severity: "high",
      range: "<1.3.0",
      isDirect: true,
      effects: [],
      nodes: ["node_modules/left-pad"],
      fixAvailable: {
        name: "left-pad",
        version: "1.3.0",
        isSemVerMajor: false,
      },
      via: [
        {
          source: 1,
          name: "left-pad",
          title: "It pads",
          url: "https://example.com/1",
          severity: "high",
          range: "<1.3.0",
        },
      ],
    },
  },
});

/** An engine whose scan offers a fix, and the id of that. */
async function scanned(): Promise<{
  engine: SecurityEngine;
  targetId: string;
}> {
  const engine = securityEngine();
  const scan = engine.runFullScan();
  (await nextCommand()).finish(AUDIT);
  await scan;
  const [finding] = engine.getReport().dependencies;
  return { engine, targetId: finding.id };
}

describe("a command that runs when its engine stops", () => {
  it("ends git, and sends no report after it", async () => {
    write("src/a.ts", "x");
    write("coverage/lcov.info", "SF:src/a.ts\nDA:1,0\nend_of_record\n");
    const engine = coverageEngine();
    const reports: unknown[] = [];
    engine.onReport((report) => reports.push(report));
    await engine.refresh();
    const command = await nextCommand();
    expect(command.name).toBe("git");
    const before = reports.length;

    engine.stop();
    engine.stop();
    expect(await command.ended).toEqual(KILLED);
    await engine.refresh();
    engine.scheduleRefresh();
    expect(reports).toHaveLength(before);
    expect(commandsStarted()).toEqual(["git"]);
  });

  it("starts no further git command", async () => {
    const stopping = new AbortController();
    const files = [{ path: path.join(dir, "a.ts"), relPath: "a.ts" }];
    const diff = computeDiffCoverage(
      dir,
      files as never,
      undefined,
      stopping.signal,
    );
    const command = await nextCommand();

    stopping.abort();
    command.finish();
    await diff;
    expect(commandsStarted()).toEqual(["git"]);
  });

  it("ends the audit, and reports nothing about it", async () => {
    const engine = securityEngine();
    const reports: unknown[] = [];
    engine.onReport((report) => reports.push(report));
    const scan = engine.runFullScan();
    const command = await nextCommand();
    expect(command.args).toContain("audit");
    const before = reports.length;

    engine.stop();
    expect(await command.ended).toEqual(KILLED);
    await scan;
    await engine.runFullScan();
    expect(reports).toHaveLength(before);
    expect(commandsStarted()).toEqual(["npm"]);
  });

  it("ends a coverage run, and does not call it a failure of the tests", async () => {
    const engine = coverageEngine();
    const reports: unknown[] = [];
    const progress: unknown[] = [];
    engine.onReport((report) => reports.push(report));
    const run = engine.runCoverage("vitest", (line) => progress.push(line));
    const command = await nextCommand();
    expect(command.name).toBe("npx");

    engine.stop();
    expect(await command.ended).toEqual(KILLED);
    expect((await run).summary).toBe(
      "The run was ended together with the application.",
    );
    expect(progress).toEqual([]);
    expect(reports).toEqual([]);
  });

  // Windows cannot ask: there every command is killed at once.
  it.skipIf(process.platform === "win32")(
    "is killed when it does not end on request, and nobody waits for that",
    async () => {
      vi.stubEnv("STAND_IN_STUBBORN", "1");
      const engine = coverageEngine();
      const run = engine.runCoverage("vitest", () => undefined);
      const command = await nextCommand();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

      engine.stop();
      await run;
      vi.advanceTimersByTime(1000);
      expect(await command.ended).toEqual(KILLED);
    },
  );

  it("ends in the same way at its time limit, and nobody waits for that", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const run = runCoverageCommand(
      { cwd: dir, cmd: "npx", args: [], pretty: "npx" },
      () => undefined,
    );
    const command = await nextCommand();

    // In one go with the wait for the last output, so that the end of the
    // process cannot arrive before that is over.
    vi.advanceTimersByTime(TEN_MINUTES + 250);
    expect(await run).toMatchObject({ state: "error", exitCode: null });
    expect(await command.ended).toEqual(KILLED);
    vi.advanceTimersByTime(1000);
  });
});

// The clock stands still after the limit. So each run settles with the end of
// its process, which has an exit code, and not with the wait for the output.
describe("a command that answers its time limit with an exit code", () => {
  beforeEach(() => vi.stubEnv("STAND_IN_EXIT_CODE", "7"));

  const reachLimit = async (
    command: Command,
    limitMs = TEN_MINUTES,
  ): Promise<void> => {
    vi.advanceTimersByTime(limitMs);
    expect(await command.ended).toEqual(KILLED);
  };

  it("is no coverage run that exited with it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const run = coverageEngine().runCoverage("vitest", () => undefined);
    await reachLimit(await nextCommand());
    expect(await run).toMatchObject({
      success: false,
      exitCode: null,
      summary: expect.stringContaining("vitest exited with no code"),
    });
  });

  it("is no fix that failed with it", async () => {
    const { engine, targetId } = await scanned();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const fix = engine.applyFix(
      { targetKind: "finding", targetId },
      () => undefined,
    );
    await reachLimit(await nextCommand());
    // The scan that follows each fix.
    (await nextCommand()).finish(AUDIT);
    expect(await fix).toMatchObject({
      success: false,
      exitCode: null,
      summary: "npm audit fix failed (no exit code)",
    });
  });

  it("is an audit that did not finish", async () => {
    write("package-lock.json", "{}");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const audit = runNpmAudit(dir);
    await reachLimit(await nextCommand(), 30_000);
    expect(await audit).toMatchObject({
      state: "error",
      error: "npm audit did not finish",
    });
  });
});

describe("the lookup of advisories", () => {
  it("ends with the agent, and stores no half answer", async () => {
    const stopping = new AbortController();
    const cache = new OsvCache(path.join(dir, "studio.db"));
    const put = vi.spyOn(cache, "put");
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("querybatch")) {
        return Response.json({ results: [{ vulns: [{ id: "GHSA-1" }] }] });
      }
      stopping.abort();
      throw new Error("aborted");
    });

    const client = new OsvClient(cache, stopping.signal);
    await client
      .lookup([{ name: "left-pad", version: "1.0.0" }] as never)
      .catch(() => undefined);
    expect(put).not.toHaveBeenCalled();
  });
});

describe("a fix that runs when its engine stops", () => {
  it("finishes, with no word to the clients and no scan after it", async () => {
    const { engine, targetId } = await scanned();
    const progress: unknown[] = [];
    const reports: unknown[] = [];
    const fix = engine.applyFix({ targetKind: "finding", targetId }, (line) =>
      progress.push(line),
    );
    const command = await nextCommand();
    expect(command.args).toEqual(["audit", "fix"]);
    engine.onReport((report) => reports.push(report));

    engine.stop();
    command.finish();
    expect(await command.ended).toEqual(FINISHED);
    await fix;
    expect(progress).toEqual([]);
    expect(reports).toEqual([]);
    expect(commandsStarted()).toEqual(["npm", "npm"]);
  });

  it("keeps the next agent from a second one in the same project", async () => {
    const first = await scanned();
    const target = { targetKind: "finding", targetId: first.targetId } as const;
    const fix = first.engine.applyFix(target, () => undefined);
    const running = await nextCommand();
    first.engine.stop();

    const second = await scanned();
    expect(await second.engine.applyFix(target, () => undefined)).toMatchObject(
      { success: false, summary: expect.stringContaining("already running") },
    );

    running.finish();
    await fix;
    void second.engine.applyFix(target, () => undefined);
    expect((await nextCommand()).args).toEqual(["audit", "fix"]);
    second.engine.stop();
  });
});

describe("the agent", () => {
  it("stops before its start and twice, and runs its commands after a restart", async () => {
    write("package-lock.json", '{"lockfileVersion":3,"packages":{}}');
    vi.stubEnv("EXPRESSOTS_STUDIO_FS_WATCH", "false");
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    const agent = new StudioAgent({
      port: 0,
      dbPath: path.join(dir, ".studio/studio.db"),
      enableRecording: false,
    });
    await agent.stop();

    for (let run = 0; run < 2; run++) {
      await agent.start();
      const command = await nextCommand();
      expect(command.args).toContain("audit");
      await agent.stop();
      await agent.stop();
      expect(await command.ended).toEqual(KILLED);
    }
  });
});

describe("the application", () => {
  /** Start `stop-commands.fixture.mjs`, with the stand-in as its `npm`. */
  async function application(
    kind: "fix" | "coverage",
    ...listener: string[]
  ): Promise<{
    child: ChildProcess;
    exited: Promise<unknown>;
  }> {
    // As in `client-messages.spec.ts`: esbuild comes with vite.
    const { build } = createRequire(
      createRequire(import.meta.url).resolve("vite"),
    )("esbuild");
    const runners = path.join(dir, "runners.mjs");
    await build({
      stdin: {
        contents: `
          export { runFix } from "./security/fix-runner.ts";
          export { runCoverageCommand } from "./coverage/runner.ts";`,
        resolveDir: here("."),
      },
      outfile: runners,
      bundle: true,
      platform: "node",
      format: "esm",
    });
    const bin = path.join(dir, "bin");
    const call = `"${process.execPath}" "${STAND_IN}" npm`;
    write("bin/npm.cmd", `@${call} %*\r\n`);
    write("bin/npm", `#!/bin/sh\nexec ${call} "$@"\n`);
    fs.chmodSync(path.join(bin, "npm"), 0o755);

    const child = real.spawn(
      process.execPath,
      [
        here("./stop-commands.fixture.mjs"),
        runners,
        kind,
        STAND_IN,
        ...listener,
      ],
      {
        cwd: dir,
        stdio: ["ignore", "inherit", "inherit", "ipc"],
        env: {
          ...process.env,
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        },
      },
    );
    applications.push(child);
    const exited = new Promise((resolve) =>
      child.once("exit", (code, signal) => resolve(signal ?? code)),
    );
    return { child, exited };
  }

  it.each(["stop", "exit"])(
    "ends before a fix, which finishes after it (%s)",
    async (how) => {
      const { child, exited } = await application("fix");
      const command = await nextCommand();
      child.send(how);
      expect(await exited).toBe(0);
      command.finish();
      expect(await command.ended).toEqual(FINISHED);
    },
  );

  it.each(["stop", "exit"])(
    "leaves no other command behind (%s)",
    async (how) => {
      const { child, exited } = await application("coverage");
      const command = await nextCommand();
      child.send(how);
      expect(await command.ended).toEqual(KILLED);
      expect(await exited).toBe(0);
    },
  );

  // Windows has no signals: `kill` ends the process there without a word.
  describe.skipIf(process.platform === "win32")("on a signal", () => {
    const answer = (child: ChildProcess): Promise<unknown> =>
      new Promise((resolve) => child.once("message", resolve));
    const ask = (child: ChildProcess, what: string): Promise<unknown> => {
      const answered = answer(child);
      child.send(what);
      return answered;
    };

    it("ends with its commands when it does not listen", async () => {
      const { child, exited } = await application("coverage");
      const command = await nextCommand();
      child.kill("SIGINT");
      expect(await command.ended).toEqual(KILLED);
      expect(await exited).toBe("SIGINT");
    });

    it.each(["before", "after"])(
      "is ended by a listener that does so only when it is alone, added %s the command",
      async (when) => {
        const { child, exited } = await application("coverage", "alone", when);
        const command = await nextCommand();
        if (when === "after") await ask(child, "listen");
        child.kill("SIGTERM");
        expect(await exited).toBe("SIGTERM");
        expect(await command.ended).toEqual(KILLED);
        expect(fs.existsSync(path.join(dir, "cleaned-up"))).toBe(true);
      },
    );

    it.each(["before", "after"])(
      "is ended by the listener of a start that began %s the command",
      async (when) => {
        const { child, exited } = await application("coverage", "start", when);
        const command = await nextCommand();
        if (when === "after") await ask(child, "listen");
        child.kill("SIGTERM");
        expect(await exited).toBe(3);
        expect(await command.ended).toEqual(KILLED);
      },
    );

    it.each(["before", "after"])(
      "goes on after the first with a listener of once(), added %s the command, and ends with the second",
      async (when) => {
        // The commands outlive the first signal too.
        vi.stubEnv("STAND_IN_STUBBORN", "1");
        const { child, exited } = await application("coverage", "once", when);
        const command = await nextCommand();
        if (when === "after") await ask(child, "listen");
        const wentOn = answer(child);
        child.kill("SIGINT");
        expect(await wentOn).toBe("went on");
        child.kill("SIGINT");
        expect(await exited).toBe("SIGINT");
        expect(await command.ended).toEqual(KILLED);
      },
    );

    it("keeps no listener once the signal has ended the command", async () => {
      const { child } = await application("coverage", "always", "before");
      const command = await nextCommand();
      const wentOn = answer(child);
      child.kill("SIGINT");
      expect(await wentOn).toBe("went on");
      expect(await command.ended).toEqual(KILLED);
      // The system may take a moment to clear the processes away.
      await vi.waitFor(async () => {
        const { before, after } = (await ask(child, "count")) as {
          before: number[];
          after: number[];
        };
        expect(after).toEqual(before);
      }, 20_000);
    });
  });
});
