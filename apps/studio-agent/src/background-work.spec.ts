// What a timer of the agent starts runs in the application's process, where
// nobody waits for it: its failure is one line in the log, and the next run
// goes on as usual.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StudioAgent } from "./agent.js";
import { CoverageEngine } from "./coverage/coverage-engine.js";
import { StudioSpanProcessor } from "./instrumentation/tracer.js";
import { SecurityEngine } from "./security/index.js";

/** Longer than the engines wait before a refresh. */
const REFRESH_MS = 2500;

let dir: string;
let logged: string[];
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown): void => void unhandled.push(reason);

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "studio-bg-")));
  fs.writeFileSync(path.join(dir, "package.json"), "{}");
  logged = [];
  unhandled.length = 0;
  process.on("unhandledRejection", onUnhandled);
  vi.spyOn(console, "error").mockImplementation(
    (line: unknown) => void logged.push(String(line)),
  );
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  process.off("unhandledRejection", onUnhandled);
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Let the timers fire, and then what they started settle. */
async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await new Promise((resolve) => setImmediate(resolve));
}

function onceFailing<T>(received: T[]): (value: T) => void {
  let calls = 0;
  return (value) => {
    if (++calls === 1) throw new TypeError("secret text");
    received.push(value);
  };
}

function expectOneLine(what: string): void {
  expect(unhandled).toEqual([]);
  expect(logged).toHaveLength(1);
  expect(logged[0]).toContain(`${what}: TypeError`);
  expect(logged[0]).not.toContain("secret text");
}

function securityEngine(getRoutes: () => []): SecurityEngine {
  return new SecurityEngine({
    cwd: dir,
    dbPath: path.join(dir, "studio.db"),
    getRoutes,
    getStructure: () => null,
    getExchanges: () => [],
    getLogs: () => [],
  });
}

describe("work that a timer of the agent starts", () => {
  it("sends the coverage report with the refresh after a failed one", async () => {
    const engine = new CoverageEngine({
      cwd: dir,
      dbPath: path.join(dir, "studio.db"),
    });
    const reports: unknown[] = [];
    engine.onReport(onceFailing(reports));

    engine.scheduleRefresh();
    await pass(REFRESH_MS);
    expectOneLine("reading the coverage report");

    engine.scheduleRefresh();
    await pass(REFRESH_MS);
    expect(reports).toHaveLength(1);
  });

  it("sends the security report with the refresh after a failed one", async () => {
    const engine = securityEngine(() => []);
    const reports: unknown[] = [];
    engine.onReport(onceFailing(reports));

    engine.scheduleRefresh();
    await pass(REFRESH_MS);
    expectOneLine("refreshing the security report");

    engine.scheduleRefresh();
    await pass(REFRESH_MS);
    expect(reports).toHaveLength(1);
  });

  it("does not refresh again for the line that a failed refresh logs", async () => {
    let runs = 0;
    const engine = securityEngine(() => {
      runs++;
      throw new TypeError("secret text");
    });
    // As the agent does it: each line in the log asks for a refresh.
    vi.mocked(console.error).mockImplementation((line: unknown) => {
      logged.push(String(line));
      engine.scheduleRefresh();
    });

    engine.scheduleRefresh();
    await pass(4 * REFRESH_MS);
    expect(runs).toBe(1);
    expectOneLine("refreshing the security report");
  });

  it("reports the trace after one that could not be reported", async () => {
    const traces: Array<{ traceId: string }> = [];
    const processor = new StudioSpanProcessor(onceFailing(traces));
    const end = (traceId: string): void => {
      const span = {
        name: "work",
        kind: 0,
        spanContext: () => ({ traceId, spanId: "1", traceFlags: 1 }),
        startTime: [1, 0],
        endTime: [1, 5],
        duration: [0, 5],
        status: { code: 0 },
        attributes: {},
        events: [],
        links: [],
        resource: { attributes: {} },
      } as never;
      processor.onStart(span, {} as never);
      processor.onEnd(span);
    };

    end("a");
    await pass(REFRESH_MS);
    expectOneLine("reporting a trace");

    end("b");
    await pass(REFRESH_MS);
    expect(traces.map((trace) => trace.traceId)).toEqual(["b"]);
  });

  it("sends the metrics of the next interval after a failed one", async () => {
    const agent = new StudioAgent({ port: 0, enableRecording: false });
    const inside = agent as unknown as {
      startMetricsCollection(): void;
      metricsTimer: ReturnType<typeof setInterval>;
      broadcast(type: string): void;
    };
    const sent: string[] = [];
    inside.broadcast = onceFailing(sent);

    inside.startMetricsCollection();
    await pass(5000);
    expectOneLine("sending the metrics");
    await pass(5000);
    clearInterval(inside.metricsTimer);
    expect(sent).toEqual(["metrics", "runtime"]);
  });

  it("scans the routes on the change after a failed scan", async () => {
    vi.useRealTimers();
    const src = path.join(dir, "src");
    fs.mkdirSync(src);
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    const agent = new StudioAgent({ port: 0, enableRecording: false });
    const inside = agent as unknown as {
      startSrcWatcher(): void;
      scanRoutes(): Promise<void>;
      srcWatcher: fs.FSWatcher | null;
    };
    let scans = 0;
    inside.scanRoutes = async () => {
      if (++scans === 1) throw new TypeError("secret text");
    };

    inside.startSrcWatcher();
    try {
      // The recursive watcher of Linux attaches a moment later.
      for (let i = 0; scans < 2 && i < 8; i++) {
        fs.writeFileSync(path.join(src, "app.ts"), String(i));
        await new Promise((resolve) => setTimeout(resolve, 450));
      }
    } finally {
      inside.srcWatcher?.close();
    }
    expect(scans).toBe(2);
    expectOneLine("scanning the routes");
  }, 10_000);
});

describe("scans that are asked for while one runs", () => {
  /** An agent on `dir` whose scans end when the test lets them. */
  function gatedAgent() {
    vi.useRealTimers();
    const src = path.join(dir, "src");
    fs.mkdirSync(src);
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    const agent = new StudioAgent({ port: 0, enableRecording: false });
    const { scanner } = agent as unknown as {
      scanner: { scan(): Promise<unknown> };
    };
    const scan = scanner.scan.bind(scanner);
    /** One for each scan that has started: lets it end, or fail. */
    const ends: Array<(error?: Error) => void> = [];
    let running = 0;
    scanner.scan = async () => {
      expect(++running).toBe(1);
      try {
        const structure = await scan();
        await new Promise<void>((resolve, reject) =>
          ends.push((error) => (error ? reject(error) : resolve())),
        );
        return structure;
      } finally {
        running--;
      }
    };
    const started = (count: number): Promise<void> =>
      vi.waitFor(() => expect(ends).toHaveLength(count), 10_000);
    const addController = (name: string): void =>
      fs.writeFileSync(
        path.join(src, `${name}.controller.ts`),
        `@controller("/${name}")\nexport class ${name}Controller {\n  @Get("/")\n  list() {}\n}\n`,
      );
    const paths = (): string[] => agent.getRoutes().map((r) => r.path);
    return { agent, ends, started, addController, paths };
  }

  it("share one more, which sees the newest files", async () => {
    const { agent, ends, started, addController, paths } = gatedAgent();
    addController("old");
    const first = agent.scanRoutes();
    await started(1);

    addController("new");
    const others = Array.from({ length: 17 }, () => agent.scanRoutes());
    ends[0]();
    await first;
    expect(paths()).toEqual(["/old"]);

    await started(2);
    ends[1]();
    await Promise.all(others);
    expect(paths().sort()).toEqual(["/new", "/old"]);
    expect(ends).toHaveLength(2);

    // Nothing is left behind: the next one scans again.
    const later = agent.scanRoutes();
    await started(3);
    ends[2]();
    await later;
  }, 30_000);

  it("run also when the one before them fails", async () => {
    const { agent, ends, started, addController, paths } = gatedAgent();
    addController("old");
    const first = agent.scanRoutes();
    await started(1);
    const second = agent.scanRoutes();
    ends[0](new TypeError("gone"));
    await first;
    expect(logged).toEqual([expect.stringContaining("Failed to scan routes")]);

    await started(2);
    ends[1]();
    await second;
    expect(paths()).toEqual(["/old"]);
  }, 30_000);

  it("do not start any more once the agent stops", async () => {
    vi.useRealTimers();
    fs.mkdirSync(path.join(dir, "src"));
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    const agent = new StudioAgent({ port: 0, enableRecording: false });
    const inside = agent as unknown as {
      startSrcWatcher(): void;
      shutdownWebSocketServer(): Promise<void>;
      release(): Promise<void>;
      rescanTimer: NodeJS.Timeout | null;
      srcWatcher: fs.FSWatcher | null;
    };
    inside.startSrcWatcher();
    inside.rescanTimer = setTimeout(() => undefined, 60_000);
    let left: unknown;
    // The first step that can take long.
    inside.shutdownWebSocketServer = async () => {
      left = [inside.rescanTimer, inside.srcWatcher];
    };
    await inside.release();
    expect(left).toEqual([null, null]);
  });
});
