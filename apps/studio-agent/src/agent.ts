/**
 * StudioAgent - Main orchestrator for ExpressoTS Studio instrumentation
 *
 * Provides:
 * - OpenTelemetry instrumentation
 * - Route discovery
 * - Request/response recording
 * - WebSocket communication with Studio UI
 */

import { Server as SocketIOServer, type Socket } from "socket.io";
import { createServer, Server as HttpServer } from "http";
import { StudioTracer } from "./instrumentation/tracer.js";
import { openServerSpan, untraced } from "./instrumentation/server-span.js";
import { RouteScanner } from "./discovery/route-scanner.js";
import {
  isLocked,
  RECORDING_NEEDS_SQLITE,
  RequestRecorder,
} from "./recording/request-recorder.js";
import { replay } from "./recording/replay.js";
import {
  announcesBody,
  isEmptyObject,
  isJsonType,
  isSenderHeader,
  mediaTypeOf,
} from "./recording/resend.js";
import {
  ContainerIntrospector,
  type ContainerSnapshot,
} from "./introspection/container-introspector.js";
import { DatabaseIntrospector } from "./introspection/database-introspector.js";
import { LogCapture, type LogEntry } from "./logging/log-capture.js";
import { SecurityEngine } from "./security/index.js";
import { CoverageEngine } from "./coverage/index.js";
import { buildOpenApiDocument, diffOpenApiSpec } from "./openapi/index.js";
import { readCommittedSpec } from "./openapi/committed-spec.js";
import { resolveInstallId } from "./identity/install-id.js";
import {
  booleanField,
  countField,
  guarded,
  type MessageFields,
  onClientMessage,
  RefusedMessage,
  textField,
  UnreadableMessage,
} from "./client-messages.js";
import {
  type AccessPolicy,
  extractHandshakeToken,
  isOriginAllowed,
  isTokenAccepted,
  resolveAccessPolicy,
} from "./access/access-policy.js";
import { guardServer } from "./access/request-gate.js";
import {
  redactCookies,
  redactHeaders,
  redactQuery,
  redactText,
  redactTypedBody,
  redactUrl,
} from "./access/redaction.js";
import { isUtf8 } from "node:buffer";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import type { FSWatcher } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AgentConfig,
  RouteInfo,
  TraceInfo,
  AppStructure,
  AppMetrics,
  EndpointStats,
  WSMessage,
  WSMessageType,
  HttpMethod,
  RuntimeInfo,
  BodyLeftOut,
  RecordedRequest,
  AppDescriptionInput,
  ServiceInfo,
  DependencyInfo,
} from "./types/index.js";

/**
 * Best-effort version lookup for a package installed in the host's
 * `node_modules`. We read `package.json` straight from disk instead of
 * going through `require()` — most modern packages don't expose
 * `./package.json` in their `exports` map, which made the `require`
 * approach silently return `undefined`.
 */
function safePackageVersion(pkgName: string): string | undefined {
  const candidates = [
    // Standard layout: <cwd>/node_modules/<pkg>/package.json
    path.resolve(
      process.cwd(),
      "node_modules",
      ...pkgName.split("/"),
      "package.json",
    ),
    // Walk up from this module's location for nested / hoisted layouts.
    ...walkParentNodeModules(pkgName),
  ];
  for (const file of candidates) {
    try {
      const raw = fs.readFileSync(file, "utf-8");
      const parsed = JSON.parse(raw) as { version?: string };
      if (parsed?.version) return parsed.version;
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}

/**
 * Read the host application's own version from the `package.json` in the
 * current working directory. Used for an OpenAPI document's `info.version`
 * so it reflects the user's API release, not the framework version.
 */
function readHostAppVersion(): string | undefined {
  try {
    const raw = fs.readFileSync(
      path.resolve(process.cwd(), "package.json"),
      "utf-8",
    );
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed?.version;
  } catch {
    return undefined;
  }
}

/** Yield candidate `node_modules/<pkg>/package.json` paths walking up from this file. */
function walkParentNodeModules(pkgName: string): string[] {
  const out: string[] = [];
  try {
    let dir = path.dirname(fileURLToPath(import.meta.url));
    for (let i = 0; i < 8; i++) {
      out.push(
        path.resolve(
          dir,
          "node_modules",
          ...pkgName.split("/"),
          "package.json",
        ),
      );
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    // import.meta.url may be unavailable in some bundles — fine.
  }
  return out;
}

/**
 * Resolve our own package version from the agent's bundled `package.json`.
 * Reads the manifest sitting two levels up from the compiled `agent.js`
 * (i.e. `dist/agent.js` → `package.json`). Falls back to the host lookup,
 * then to "unknown".
 */
function resolveOwnVersion(): string {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const candidate = path.resolve(here, "..", "package.json");
    const raw = fs.readFileSync(candidate, "utf-8");
    const parsed = JSON.parse(raw) as { version?: string };
    if (parsed?.version) return parsed.version;
  } catch {
    // fall through
  }
  return safePackageVersion("@expressots/studio-agent") ?? "unknown";
}

/**
 * Main orchestrator for ExpressoTS Studio instrumentation. Runs inside
 * the host application's process and coordinates every Studio subsystem:
 *
 * - route discovery (`RouteScanner`, static and runtime)
 * - OpenTelemetry tracing (`StudioTracer`)
 * - request/response recording (`RequestRecorder`, SQLite-backed)
 * - DI container and in-memory database introspection
 * - console log capture, security scanning, and coverage reporting
 *
 * The agent exposes a Socket.IO server (default port 3334) that the
 * Studio UI connects to; all data flows to the UI as `WSMessage`
 * envelopes. Lifecycle: construct with an `AgentConfig`, call `start()`
 * once, and `stop()` during host shutdown.
 *
 * @example
 * ```typescript
 * const agent = new StudioAgent({
 *   port: 3334,
 *   dbPath: '.studio/studio.db',
 *   serviceName: 'expressots-app',
 *   enableRecording: true,
 *   appPort: 3000, // where the application listens
 * });
 * await agent.start();
 * ```
 */
export class StudioAgent {
  private config: AgentConfig;
  private tracer: StudioTracer;
  private scanner: RouteScanner;
  private recorder: RequestRecorder;
  /** The recorder is open, and what it held is free of credentials. */
  private recorderReady = false;
  /** How often a client has turned recording on or off. */
  private recordingAsked = 0;
  /** Why requests are not recorded at present, for Studio: the database is locked. */
  private recordingProblem: string | null = null;
  /** The log says it once, however often another program locks the database. */
  private lockLogged = false;
  private introspector: ContainerIntrospector | null = null;
  private containerSnapshot: ContainerSnapshot | null = null;
  private databaseIntrospector: DatabaseIntrospector | null = null;
  private logCapture: LogCapture;
  private securityEngine: SecurityEngine | null = null;
  private coverageEngine: CoverageEngine | null = null;
  private coverageWatcher: FSWatcher | null = null;
  private coverageRescanTimer: NodeJS.Timeout | null = null;
  private io: SocketIOServer | null = null;
  private httpServer: HttpServer | null = null;
  private routes: RouteInfo[] = [];
  private appStructure: AppStructure | null = null;
  private metrics: AppMetrics;
  private endpointStats: Map<string, EndpointStats> = new Map();
  private responseTimes: number[] = [];
  private startTime: number = Date.now();
  private isRunning: boolean = false;
  /** Set once everything is torn down: requests then pass unrecorded. */
  private released: boolean = false;
  /**
   * The port the last request came in on, while the host gave none: `null`
   * when that request did not tell, `undefined` before the first one.
   */
  private seenPort: number | null | undefined;
  /** Whether a request is expected to tell the port: on Express and on Bun. */
  private learnsPort = false;
  private srcWatcher: FSWatcher | null = null;
  private rescanTimer: NodeJS.Timeout | null = null;
  /** The scan that runs, and the one that starts when it has ended. */
  private scanning: Promise<boolean> | null = null;
  private nextScan: Promise<boolean> | null = null;
  /**
   * Periodic metrics-broadcast timer. Captured so `stop()` can clear it
   * cleanly; `.unref()`'d so it never keeps the Node event loop alive in
   * tests / serverless environments.
   */
  private metricsTimer: NodeJS.Timeout | null = null;

  /** Bind address, origin and token rules for the WebSocket server. */
  private readonly access: AccessPolicy;

  /**
   * Create an agent with the given configuration.
   *
   * @param config - Partial configuration; omitted fields fall back to
   *   the defaults documented on `AgentConfig` (port 3334, recording
   *   enabled, 1000 recorded exchanges, etc.).
   */
  constructor(config: Partial<AgentConfig> = {}) {
    this.access = resolveAccessPolicy({
      host: config.host,
      authToken: config.authToken,
      allowedOrigins: config.allowedOrigins,
    });

    this.config = {
      mode: config.mode ?? "development",
      installId: resolveInstallId(config.installId || undefined),
      port: config.port ?? 3334,
      host: this.access.host,
      authToken: this.access.token ?? undefined,
      allowedOrigins: this.access.allowedOrigins,
      redactSecrets:
        config.redactSecrets ??
        process.env.EXPRESSOTS_STUDIO_REDACT !== "false",
      dbPath: config.dbPath ?? ".studio/studio.db",
      enableRecording: config.enableRecording ?? true,
      maxRecordedExchanges: config.maxRecordedExchanges ?? 1000,
      enableProfiling: config.enableProfiling ?? true,
      traceSampleRate: config.traceSampleRate ?? 1.0,
      serviceName: config.serviceName ?? "expressots-app",
      expressApp: config.expressApp,
      appRoutes: config.appRoutes,
      appDescription: config.appDescription,
      appContainer: config.appContainer,
      appPort: config.appPort,
      globalPrefix: config.globalPrefix,
      startupMs: config.startupMs,
      interceptorCount: config.interceptorCount,
      coverage: config.coverage,
    };

    if (this.config.appContainer) {
      this.introspector = new ContainerIntrospector(this.config.appContainer);
      this.databaseIntrospector = new DatabaseIntrospector(
        this.config.appContainer,
      );
    }

    this.logCapture = new LogCapture(
      1000,
      this.config.redactSecrets ? redactText : undefined,
    );

    this.tracer = new StudioTracer(this.config.serviceName);
    this.scanner = new RouteScanner();
    this.recorder = new RequestRecorder(
      this.config.dbPath,
      this.config.maxRecordedExchanges,
    );

    this.metrics = {
      uptime: 0,
      requestCount: 0,
      errorCount: 0,
      avgResponseTime: 0,
      p50ResponseTime: 0,
      p95ResponseTime: 0,
      p99ResponseTime: 0,
      memoryUsage: process.memoryUsage(),
      activeConnections: 0,
    };
  }

  /**
   * Start the agent.
   *
   * Initializes the recorder (best-effort; recording is disabled on
   * runtimes without `node:sqlite`), starts the tracer, performs the
   * initial route scan, captures a DI container snapshot when a container
   * was provided, starts the WebSocket server and metrics broadcasting,
   * installs console log capture, and kicks off the security and coverage
   * engines. Idempotent: calling it while already running is a no-op.
   *
   * @returns Resolves once the WebSocket server is listening.
   * @throws When it cannot listen, without another try: everything is
   *   released, and the application's requests pass unrecorded. For a port
   *   that is taken the error has the code `EADDRINUSE`, and prints as one
   *   line that says what to set.
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      console.warn("StudioAgent is already running");
      return;
    }
    this.released = false;
    this.lockLogged = false;

    // Best-effort: a recorder that cannot be opened must never abort startup,
    // and every other Studio feature works without it.
    if (this.config.enableRecording) {
      const refusal = await this.openRecorder();
      if (refusal) {
        this.config.enableRecording = false;
        console.warn(`StudioAgent: request recording is off. ${refusal}`);
      }
    }

    try {
      // Start tracer
      await this.tracer.start((trace) => this.handleTrace(trace));

      await untraced(() => this.startServices());
    } catch (error) {
      await this.release();
      throw error;
    }
  }

  /**
   * Open the recorder, unless it is open. Never throws.
   *
   * @returns Why nothing can be recorded, in sentences that a client may
   *   read, or `null` when it can.
   */
  private async openRecorder(): Promise<string | null> {
    if (this.recorderReady && this.recorder.isAvailable()) return null;
    try {
      await this.recorder.initialize();
      if (!this.recorder.isAvailable()) return RECORDING_NEEDS_SQLITE;
      if (this.config.redactSecrets) {
        // Exchanges recorded before redaction existed still hold
        // credentials on disk; clean them once.
        const cleaned = this.recorder.redactStoredCredentials();
        if (cleaned > 0) {
          console.warn(
            `[studio-agent] Removed credentials from ${cleaned} previously recorded entries.`,
          );
        }
      }
      this.recorderReady = true;
      this.recordingProblem = null;
      return null;
    } catch (error) {
      if (isLocked(error)) {
        this.recordingProblem = `${databaseLocked(this.config.dbPath)} Then turn recording on in Studio.`;
        return this.recordingProblem;
      }
      const message = error instanceof Error ? error.message : String(error);
      console.warn(
        `StudioAgent: cannot open the database of recorded requests (${message}).`,
      );
      return "The agent could not open its database, so it records nothing. The log of the application says why.";
    }
  }

  /**
   * Write to the recorder. Never throws: the application waits for the
   * writes, and must not notice one that fails.
   *
   * @returns Whether it is written.
   */
  private store(write: () => void): boolean {
    try {
      write();
    } catch (error) {
      if (isLocked(error)) this.tellLocked();
      else console.error("[Studio] Error recording a request:", error);
      return false;
    }
    this.tellUnlocked();
    return true;
  }

  /** The database can be written again: Studio then takes the text away. */
  private tellUnlocked(): void {
    if (!this.recordingProblem) return;
    this.recordingProblem = null;
    this.broadcast("recording_state", {
      enabled: this.config.enableRecording,
    });
  }

  /** Say that the database is locked: to Studio each time, in the log once. */
  private tellLocked(): string {
    const problem = databaseLocked(this.config.dbPath);
    if (!this.lockLogged) {
      this.lockLogged = true;
      console.warn(`[studio-agent] ${problem}`);
    }
    if (!this.recordingProblem) {
      this.recordingProblem = problem;
      this.broadcast("error", recordingError(problem));
    }
    return problem;
  }

  /**
   * Record a request that arrived.
   *
   * @returns The request, and whether it is in the database: without it,
   *   nothing that belongs to it can be written either.
   */
  private recordRequest(
    ...args: Parameters<RequestRecorder["recordRequest"]>
  ): {
    recorded: RecordedRequest;
    stored: boolean;
  } {
    const [method, path, url, headers, query, body, cookies, traceId] = args;
    let recorded: RecordedRequest = {
      id: "",
      traceId: traceId ?? "",
      timestamp: Date.now(),
      method,
      path,
      url,
      headers,
      query,
      body,
      cookies,
    };
    const stored = this.store(() => {
      recorded = this.recorder.recordRequest(...args);
    });
    if (!stored) recorded.id = randomUUID();
    return { recorded, stored };
  }

  /** Everything `start()` starts after the tracer. */
  private async startServices(): Promise<void> {
    // Scan for routes
    await this.scanRoutes();

    // Capture DI container snapshot (bindings + dependency graph). Best-effort:
    // if the container is missing or not the expected Inversify shape we just
    // get an empty snapshot back and the Container view in the UI stays empty.
    if (this.introspector && this.introspector.isAvailable()) {
      try {
        this.containerSnapshot = this.introspector.capture();
        this.introspector.installResolutionTracker();
      } catch {
        this.containerSnapshot = null;
      }
    }

    // Start WebSocket server
    await this.startWebSocketServer();

    // Start metrics collection
    this.startMetricsCollection();

    // Capture console.* output and stream it to the UI. We install this
    // last so the agent's own startup logs ("Studio Agent listening on …")
    // still go through unmodified.
    this.logCapture.install();
    this.logCapture.onLog((entry) => {
      this.broadcast("log", entry);
      // Each new log line is a potential signal for the posture
      // analyzer (e.g. it may reveal a leaked secret). Cheap to
      // debounce; the engine collapses bursts.
      untraced(() => this.securityEngine?.scheduleRefresh());
    });

    this.startSecurityEngine();

    this.startCoverageEngine();

    // Watch the project's `src/` for controller / module / DTO changes so
    // the Routes, Architecture and API client tabs stay live without the
    // user reloading Studio. Disabled in production and silently no-ops
    // when the directory is missing or `fs.watch(recursive)` isn't
    // supported on this platform/Node version.
    this.startSrcWatcher();

    this.isRunning = true;
  }

  /**
   * Start a debounced filesystem watcher over `./src` (relative to the
   * host's CWD) that triggers a route + structure rescan whenever a
   * `*.ts` / `*.js` file changes. Uses `fs.watch({ recursive: true })`
   * to avoid taking a chokidar dependency. Failures are non-fatal.
   */
  private startSrcWatcher(): void {
    if (process.env.NODE_ENV === "production") return;
    if (process.env.EXPRESSOTS_STUDIO_FS_WATCH === "false") return;

    const srcDir = path.resolve(process.cwd(), "src");
    if (!fs.existsSync(srcDir)) return;

    const debounceMs = 300;
    const onChange = (_event: string, filename: string | Buffer | null) => {
      if (!filename) return;
      const name = filename.toString();
      // Only react to source file changes; skip editor swap files and the
      // compiled output to avoid feedback loops.
      if (!/\.(ts|js)$/i.test(name)) return;
      if (name.includes("node_modules")) return;
      if (name.includes("dist" + path.sep) || name.startsWith("dist")) return;

      if (this.rescanTimer) clearTimeout(this.rescanTimer);
      this.rescanTimer = setTimeout(() => {
        this.rescanTimer = null;
        void guarded("scanning the routes", () => this.scanRoutes());
      }, debounceMs);
    };

    try {
      this.srcWatcher = fs.watch(srcDir, { recursive: true }, onChange);
      this.srcWatcher.on("error", () => {
        // Best-effort: a closed handle / inotify exhaustion shouldn't take
        // down the agent. Disable further reactions until next start().
        this.srcWatcher?.close();
        this.srcWatcher = null;
      });
    } catch {
      // Recursive watch is unsupported on some Linux setups (Node < 20).
      // Live updates simply degrade to "rescan on next request"; users
      // running tsx/nodemon will still get a fresh agent on each restart.
      this.srcWatcher = null;
    }
  }

  /**
   * Stand up the SecurityEngine and kick off the first scan. The
   * engine reuses the existing Socket.IO server — every transition in
   * its report goes out as a `WSMessage<'security'>` envelope, gated
   * on at least one connected client.
   */
  private startSecurityEngine(): void {
    this.securityEngine = new SecurityEngine({
      cwd: process.cwd(),
      dbPath: this.config.dbPath,
      getRoutes: () => this.routes,
      getStructure: () => this.appStructure,
      // Recordings that cannot be read count as none.
      getExchanges: () => {
        if (!this.config.enableRecording) return [];
        try {
          return this.recorder.getRecentExchanges(
            this.config.maxRecordedExchanges,
            0,
          );
        } catch {
          return [];
        }
      },
      getLogs: () => this.logCapture.getBuffer(),
    });

    this.securityEngine.onReport((report) => {
      // Gate on clientsCount > 0 — no point queueing 100 KB frames
      // against a backgrounded tab. The next reconnecting client gets
      // the latest report from the initial-data replay anyway.
      if (!this.io || this.io.engine.clientsCount === 0) return;
      this.broadcast("security", report);
    });

    // Kick off the first full scan in the background — never blocks
    // start(). Failures are absorbed by the engine and surface in
    // `scanState.audit === 'error'`; what it does not absorb is logged.
    const engine = this.securityEngine;
    void guarded("scanning for security findings", () => engine.runFullScan());
  }

  /**
   * Stand up the CoverageEngine, parse any existing coverage artifact,
   * and watch the coverage directory for fresh test runs. Like the
   * SecurityEngine, every report transition goes out as a gated
   * `WSMessage<'coverage'>` so we never queue frames against a tab with
   * no connected clients.
   */
  private startCoverageEngine(): void {
    this.coverageEngine = new CoverageEngine({
      cwd: process.cwd(),
      dbPath: this.config.dbPath,
      coverage: this.config.coverage,
    });

    this.coverageEngine.onReport((report) => {
      if (!this.io || this.io.engine.clientsCount === 0) return;
      this.broadcast("coverage", report);
    });

    this.coverageEngine.onTestResults((summary) => {
      if (!this.io || this.io.engine.clientsCount === 0) return;
      this.broadcast("coverage_tests", summary);
    });

    // Parse whatever's already on disk in the background — never blocks
    // start(). The empty/missing-artifact state is itself a valid report.
    const engine = this.coverageEngine;
    void guarded("reading the coverage report", () => engine.refresh());

    this.startCoverageWatcher();
  }

  /**
   * Watch the project's coverage output directory and trigger a
   * debounced re-parse whenever a test run rewrites it. When the
   * directory doesn't exist yet we watch the cwd (non-recursively) so we
   * can attach the real watcher the moment it's created — without that,
   * the first-ever test run wouldn't be picked up until a Studio reload.
   * Best-effort and disabled in production, mirroring `startSrcWatcher`.
   */
  private startCoverageWatcher(): void {
    if (process.env.NODE_ENV === "production") return;
    if (process.env.EXPRESSOTS_STUDIO_FS_WATCH === "false") return;

    const cwd = process.cwd();
    const coverageDir = path.resolve(cwd, "coverage");

    const scheduleRescan = () => {
      if (this.coverageRescanTimer) clearTimeout(this.coverageRescanTimer);
      this.coverageRescanTimer = setTimeout(() => {
        this.coverageRescanTimer = null;
        this.coverageEngine?.scheduleRefresh();
      }, 300);
    };

    const closeOnError = (watcher: fs.FSWatcher): void => {
      watcher.on("error", () => {
        watcher.close();
        if (this.coverageWatcher === watcher) this.coverageWatcher = null;
      });
    };

    const attachDirWatcher = (): boolean => {
      if (!fs.existsSync(coverageDir)) return false;
      try {
        this.coverageWatcher = fs.watch(coverageDir, { recursive: true }, () =>
          scheduleRescan(),
        );
        closeOnError(this.coverageWatcher);
        return true;
      } catch {
        // Recursive watch unsupported on some platforms — fall back to a
        // non-recursive watch (artifact files are direct children anyway).
        try {
          this.coverageWatcher = fs.watch(coverageDir, () => scheduleRescan());
          closeOnError(this.coverageWatcher);
          return true;
        } catch {
          this.coverageWatcher = null;
          return false;
        }
      }
    };

    if (attachDirWatcher()) return;

    // Coverage dir doesn't exist yet: watch the cwd for its creation,
    // then swap to the real watcher.
    try {
      const bootstrap = fs.watch(cwd, (_event, filename) => {
        if (!filename) return;
        if (filename.toString() !== "coverage") return;
        if (!fs.existsSync(coverageDir)) return;
        bootstrap.close();
        if (attachDirWatcher()) scheduleRescan();
      });
      bootstrap.on("error", () => bootstrap.close());
      // Keep a handle so stop() can tear it down if the dir is never made.
      this.coverageWatcher = bootstrap;
    } catch {
      this.coverageWatcher = null;
    }
  }

  /** Get the captured container snapshot (or null if unavailable). */
  getContainerSnapshot(): ContainerSnapshot | null {
    return this.containerSnapshot;
  }

  /**
   * Re-capture the DI container snapshot and broadcast to all connected
   * clients. Called by the adapter after `configureServices()` and
   * `InversifyExpressServer.build()` so the snapshot reflects every
   * binding registered during the full boot sequence.
   */
  refreshContainer(): void {
    if (!this.introspector || !this.introspector.isAvailable()) return;
    try {
      this.containerSnapshot = this.introspector.recapture();
      this.broadcast("container", this.containerSnapshot);
    } catch {
      // Best-effort; never break the host.
    }
  }

  /**
   * Capture a fresh in-memory database snapshot. Returns an "unavailable"
   * snapshot when no `InMemoryDBProvider` is registered or no container was
   * provided to the agent.
   */
  private captureDatabaseSnapshot(): import("./types/index.js").DatabaseSnapshot {
    if (this.databaseIntrospector) {
      return this.databaseIntrospector.capture();
    }
    return {
      available: false,
      tableCount: 0,
      totalRecords: 0,
      entities: [],
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Stop the agent and release all resources.
   *
   * Tears down the WebSocket server (with a hard timeout so host shutdown
   * never hangs), stops the tracer, closes the recorder database, restores
   * the original console methods, and stops the security and coverage
   * engines along with their watchers and timers. The commands they run
   * (git, `npm audit`, a coverage run) are ended, without waiting for them;
   * an "Apply fix" finishes alone, as npm cut short can leave the project
   * half installed. Safe to call multiple
   * times; only the first call performs the teardown.
   *
   * @returns Resolves once teardown has completed (or timed out).
   */
  async stop(): Promise<void> {
    if (!this.isRunning) return;
    // Mark stopped up-front so concurrent stop() calls bail and the
    // host's shutdown hook isn't held waiting on a duplicate teardown.
    this.isRunning = false;
    await this.release();
  }

  /** Give back all that `start()` took, as far as it came. */
  private async release(): Promise<void> {
    this.released = true;

    // First, so that the commands they run get the rest of the shutdown to
    // end, and nothing new starts in it.
    this.securityEngine?.stop();
    this.securityEngine = null;
    this.coverageEngine?.stop();
    this.coverageEngine = null;

    // Early too, so that no scan starts while the rest shuts down.
    if (this.rescanTimer) {
      clearTimeout(this.rescanTimer);
      this.rescanTimer = null;
    }
    if (this.srcWatcher) {
      try {
        this.srcWatcher.close();
      } catch {
        // best-effort
      }
      this.srcWatcher = null;
    }

    await this.shutdownWebSocketServer();

    try {
      await this.tracer.stop();
    } catch {
      // best-effort
    }

    try {
      this.recorder.close();
    } catch {
      // best-effort
    }

    // Restore original console.* so the host process logs untouched.
    this.logCapture.uninstall();

    if (this.coverageRescanTimer) {
      clearTimeout(this.coverageRescanTimer);
      this.coverageRescanTimer = null;
    }
    if (this.coverageWatcher) {
      try {
        this.coverageWatcher.close();
      } catch {
        // best-effort
      }
      this.coverageWatcher = null;
    }

    if (this.metricsTimer) {
      clearInterval(this.metricsTimer);
      this.metricsTimer = null;
    }
  }

  /**
   * Tear down the WebSocket / HTTP server with a hard timeout so the
   * host's graceful shutdown never hangs on a slow socket.io drain.
   *
   * If the close doesn't complete in time, we move on — the OS reclaims
   * the port the moment the host process exits, so the next hot-reload
   * start succeeds anyway. (`tsx --watch` / `nodemon` will SIGKILL us
   * otherwise, which surfaces to the user as "Failed running ./src/main.ts".)
   */
  private async shutdownWebSocketServer(): Promise<void> {
    const io = this.io;
    const httpServer = this.httpServer;
    this.io = null;
    this.httpServer = null;

    if (!io && !httpServer) return;

    // Force-close any lingering keep-alive / WebSocket sockets so the
    // underlying server can release the port immediately rather than
    // waiting for the OS-level read timeout. (Node 18.2+; older Node
    // silently no-ops via the optional-call.)
    if (httpServer) {
      try {
        (
          httpServer as unknown as { closeAllConnections?: () => void }
        ).closeAllConnections?.();
      } catch {
        // best-effort
      }
    }

    const drained = new Promise<void>((resolve) => {
      const finish = () => resolve();
      if (io) {
        // socket.io closes the underlying http server itself.
        io.close(finish);
      } else if (httpServer) {
        httpServer.close(() => finish());
      } else {
        finish();
      }
    });

    // Hard cap: 500ms is plenty for a clean drain after
    // closeAllConnections; anything slower is a stuck client and we
    // don't want that to hold up the host's shutdown.
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 500));

    await Promise.race([drained, timeout]);
  }

  /**
   * Scan the application for routes and structure, then broadcast the
   * results to connected clients.
   *
   * Runs the static source scan, merges runtime middleware data, applies
   * the host's global URL prefix, and (when an Express app instance was
   * provided) adds runtime-only routes the static scan cannot see.
   * Errors are logged and never thrown; the previous route list is kept.
   *
   * Only one scan runs at a time. All calls that come in while it runs share
   * one more scan after it, which reads the files as they are then.
   *
   * @returns Resolves when the scan and broadcast are complete.
   */
  async scanRoutes(): Promise<void> {
    await this.rescan();
  }

  /** {@link scanRoutes}, which also tells whether the scan worked. */
  private rescan(): Promise<boolean> {
    if (this.nextScan) return this.nextScan;
    if (!this.scanning) {
      this.scanning = this.scanProject().finally(() => {
        this.scanning = null;
      });
      return this.scanning;
    }
    const next = (): Promise<boolean> | boolean => {
      this.nextScan = null;
      // Once the agent has stopped, no client waits any more.
      return this.released || this.rescan();
    };
    this.nextScan = this.scanning.then(next, next);
    return this.nextScan;
  }

  /** @returns `false` when the scan failed, which is logged here. */
  private async scanProject(): Promise<boolean> {
    try {
      this.appStructure = await this.scanner.scan();
      this.routes = this.scanner.getRoutes();
      // Snapshot the un-prefixed path for every freshly scanned route.
      // The static scanner only sees `@controller(...)` + `@Get(...)`
      // metadata — the host mounts the whole router under
      // `setGlobalRoutePrefix("/api")` later, so the source-of-truth
      // path is kept on `originalPath` and the user-visible `path` is
      // always recomputed from it. This lets `updateRuntimeInfo` swap
      // the prefix later without compounding `/api/api/health`-style
      // duplication on each call.
      for (const r of this.routes) {
        (r as RouteInfo & { originalPath?: string }).originalPath = r.path;
      }
      // Re-fold any previously reported runtime middleware data into
      // the fresh static structure. Without this, a hot-reload rescan
      // would drop the global pipeline nodes and Reflect-derived edges
      // until the next `updateRuntimeInfo()` callback.
      this.mergeRuntimeMiddlewareIntoStructure();

      // Apply the host-supplied global URL prefix. The router stack is no
      // source for it: Express 4 has it in `layer.regexp`, `router` 2.3.0
      // in `layer.rawPath`, but 2.2.0 only in a closure. The host passes
      // it in via `agentOptions.globalPrefix`, so that is the source of
      // truth for the routes found in the source.
      this.applyGlobalPrefixToRoutes();

      // If Express app is provided, also scan runtime routes and merge
      // anything the static scan missed (handlers registered ad-hoc via
      // `app.get(...)` outside a `@Controller()` class, e.g. health-check
      // probes wired directly in `configureServices`). The static
      // scanner is the source of truth for decorated routes; runtime
      // routes only ever *add* — never replace.
      if (this.config.expressApp) {
        const runtimeRoutes = RouteScanner.scanExpressApp(
          this.config.expressApp,
        );
        const prefix = this.normaliseGlobalPrefix(this.config.globalPrefix);

        for (const runtimeRoute of runtimeRoutes) {
          // The path is the full one already, unless the scan could not
          // read where the router is mounted. That router is most likely
          // the host's own, which is under the global prefix.
          let { path: fullPath, originalPath } = runtimeRoute;
          if (originalPath !== undefined) {
            if (prefix) {
              fullPath = this.joinPrefixWithRoute(prefix, originalPath);
            }
          } else if (prefix && fullPath.startsWith(`${prefix}/`)) {
            originalPath = fullPath.slice(prefix.length);
          }

          const exact = this.routes.find(
            (r) => r.path === fullPath && r.method === runtimeRoute.method,
          );
          if (exact) continue;

          this.routes.push({
            ...runtimeRoute,
            path: fullPath,
            // Keep the un-prefixed form so a later prefix change rewrites
            // this route the same way it does decorator-discovered ones. A
            // route outside the global prefix has none, and stays.
            ...(originalPath !== undefined ? { originalPath } : {}),
          });
        }
      }

      // A fetch-native application (`@expressots/micro`) lists its own
      // routes, prefix included. Like Express's runtime routes they only
      // add what the static scan missed.
      if (this.config.appRoutes) {
        for (const route of this.config.appRoutes()) {
          const method = route.method.toUpperCase() as HttpMethod;
          if (
            this.routes.some(
              (r) => r.path === route.path && r.method === method,
            )
          ) {
            continue;
          }
          this.routes.push({
            path: route.path,
            method,
            controller: "Unknown",
            controllerMethod: "Unknown",
          });
        }
      }

      // An ExpressoTS v5 application describes itself: its routes and
      // map come from that data rather than from reading the source.
      if (this.config.appDescription)
        this.applyDescription(this.config.appDescription());

      // Fold any runtime-reported body schemas (Zod / class-validator)
      // onto the freshly scanned routes so the API client auto-fills work
      // even when the static scanner couldn't read the DTO shape.
      this.mergeRouteSchemasIntoRoutes();

      // Broadcast to connected clients. The routes payload is small,
      // but the architecture map needs the full `appStructure` (controllers,
      // services, providers, middleware, dependencies) to redraw nodes
      // and edges for newly added classes — without this second emit the
      // map keeps showing the boot-time graph even after a rescan.
      this.broadcast("routes", this.routes);
      if (this.appStructure) {
        this.broadcast("structure", this.appStructure);
      }
      return true;
    } catch (error) {
      // `console.error('Failed to scan routes:', error)` prints `{}` for any
      // thrown value that isn't a `Error` instance (because plain objects
      // serialise as their enumerable keys, of which there are none on most
      // exception shapes). Normalise to a useful one-liner so users can
      // actually diagnose what the static scan tripped over.
      const err = error as { message?: string; code?: string; stack?: string };
      const message =
        (err && (err.message || err.code)) ||
        (typeof error === "string" ? error : JSON.stringify(error)) ||
        "unknown error";
      console.error(`[StudioAgent] Failed to scan routes: ${message}`);
      if (err?.stack && process.env.EXPRESSOTS_STUDIO_DEBUG === "true") {
        console.error(err.stack);
      }
      return false;
    }
  }

  /**
   * Get the currently discovered routes.
   *
   * @returns The route list from the most recent scan, with the global
   *   prefix applied. Empty until the first `scanRoutes()` completes.
   */
  getRoutes(): RouteInfo[] {
    return this.routes;
  }

  /**
   * Normalise the host-supplied global URL prefix into the form we
   * actually want to splice into route paths.
   *
   *   - Returns `''` for "no prefix" (so callers can fall through with a
   *     simple truthy check).
   *   - Strips trailing slashes (`/api/` → `/api`) so the join helper
   *     never produces `/api//foo`.
   *   - Defends against the host passing through a legitimate but
   *     no-op `'/'` prefix.
   */
  private normaliseGlobalPrefix(value: string | undefined): string {
    if (!value || typeof value !== "string") return "";
    if (value === "/" || value === "") return "";
    return value.endsWith("/") ? value.slice(0, -1) : value;
  }

  /**
   * Splice a normalised global prefix onto a controller-relative route
   * path while preserving the leading slash and avoiding doubled
   * separators. `/api` + `/` → `/api/`, `/api` + `users` → `/api/users`,
   * `/api` + `/users` → `/api/users`.
   */
  private joinPrefixWithRoute(prefix: string, path: string): string {
    if (!path || path === "/") return prefix + "/";
    return prefix + (path.startsWith("/") ? path : `/${path}`);
  }

  /**
   * Get the application structure from the most recent scan.
   *
   * @returns Controllers, services, providers, middleware, modules and
   *   dependency edges, or null before the first scan completes.
   */
  getAppStructure(): AppStructure | null {
    return this.appStructure;
  }

  /**
   * Get a snapshot of current application metrics.
   *
   * @returns Aggregate metrics (request/error counts, response-time
   *   percentiles) with uptime and memory usage computed at call time.
   */
  getMetrics(): AppMetrics {
    return {
      ...this.metrics,
      uptime: Date.now() - this.startTime,
      memoryUsage: process.memoryUsage(),
    };
  }

  /**
   * Get per-endpoint statistics.
   *
   * @returns One entry per observed method + path combination, with
   *   request/error counts and duration percentiles. The internal
   *   durations array used for percentile calculation is stripped.
   */
  getEndpointStats(): EndpointStats[] {
    return Array.from(this.endpointStats.values()).map(
      ({ durations: _durations, ...stats }) => stats,
    );
  }

  /**
   * Apply runtime details that the host application only knows after
   * boot (e.g. the actual port returned by `app.listen()`, total startup
   * duration, count of registered interceptors).
   *
   * Called by the adapter integration once the HTTP server is listening.
   * Re-broadcasts the updated runtime info so connected Studio clients
   * see fresh values without waiting for the next metrics tick.
   */
  updateRuntimeInfo(patch: {
    appPort?: number;
    globalPrefix?: string;
    startupMs?: number;
    interceptorCount?: number;
    providerCount?: number;
    middlewareCount?: number;
    runtimeItems?: import("./types/index.js").RuntimeItems;
    middlewarePreset?: import("./types/index.js").MiddlewarePresetInfo;
  }): void {
    if (patch.appPort !== undefined) this.config.appPort = patch.appPort;
    // Track whether the prefix actually changed before assigning, so we
    // know whether to re-prefix the cached `routes`. Without this, a
    // late `updateRuntimeInfo({ globalPrefix: "/api" })` (e.g. fired
    // from `app.listen()`'s callback after `setGlobalRoutePrefix("/api")`
    // ran during configureServices) would update the config but leave
    // the route list still showing un-prefixed paths until the next
    // file-watcher rescan.
    let prefixChanged = false;
    if (
      patch.globalPrefix !== undefined &&
      patch.globalPrefix !== this.config.globalPrefix
    ) {
      this.config.globalPrefix = patch.globalPrefix;
      prefixChanged = true;
    }
    const schemasChanged = patch.runtimeItems?.routeSchemas !== undefined;
    if (patch.startupMs !== undefined) this.config.startupMs = patch.startupMs;
    if (patch.interceptorCount !== undefined) {
      this.config.interceptorCount = patch.interceptorCount;
    }
    if (patch.providerCount !== undefined) {
      this.config.providerCount = patch.providerCount;
    }
    if (patch.middlewareCount !== undefined) {
      this.config.middlewareCount = patch.middlewareCount;
    }
    if (patch.runtimeItems !== undefined) {
      this.config.runtimeItems = {
        ...this.config.runtimeItems,
        ...patch.runtimeItems,
      };
    }
    if (patch.middlewarePreset !== undefined) {
      this.config.middlewarePreset = patch.middlewarePreset;
    }

    // Fold the latest runtime data into the cached `appStructure` so the
    // architecture map sees:
    //   1. Global pipeline middleware as nodes (even when nothing in
    //      source extends ExpressoMiddleware — e.g. plain functions
    //      added via `Middleware.add`).
    //   2. Scoped middleware → controller / route edges from the
    //      `middlewareBindings` payload.
    //
    // The merge is idempotent — calling `updateRuntimeInfo` repeatedly
    // with the same payload yields the same structure.
    const merged = this.mergeRuntimeMiddlewareIntoStructure();
    if (merged && this.io) {
      this.broadcast("structure", this.appStructure!);
    }

    // If the global URL prefix changed, splice it onto every cached
    // route so the Routes / API client tabs immediately reflect the
    // mounted paths instead of the bare per-controller paths. New body
    // schemas reported via `runtimeItems.routeSchemas` are folded on too.
    if (prefixChanged) {
      this.applyGlobalPrefixToRoutes();
    }
    if (schemasChanged) {
      this.mergeRouteSchemasIntoRoutes();
    }
    if ((prefixChanged || schemasChanged) && this.io) {
      this.broadcast("routes", this.routes);
    }

    if (this.io) {
      this.broadcast("runtime", this.getRuntimeInfo());
    }
  }

  /**
   * Recompute every route's `path` from its captured `originalPath` plus
   * the current `config.globalPrefix`. Idempotent and prefix-change-safe
   * — calling it twice with different prefixes never produces the
   * `/api/api/health` doubling we'd see if we appended in place.
   *
   * Routes pushed by older code paths that don't carry an `originalPath`
   * (defensive — hot-reload scans always set it now) are left alone, so
   * we never silently strip a prefix the source of truth set
   * intentionally.
   */
  private applyGlobalPrefixToRoutes(): void {
    const prefix = this.normaliseGlobalPrefix(this.config.globalPrefix);
    for (const route of this.routes) {
      const original = (route as RouteInfo & { originalPath?: string })
        .originalPath;
      if (typeof original !== "string") continue;
      route.path = prefix
        ? this.joinPrefixWithRoute(prefix, original)
        : original;
    }
  }

  /**
   * Fold runtime-reported request-body schemas (from
   * `runtimeItems.routeSchemas`) onto the cached routes. The adapter
   * harvests these from validation metadata at boot, which is the only
   * place a Zod / class-validator schema object actually exists — the
   * static scanner can only read plain `@body()`-typed params. Matching is
   * by controller + handler method, falling back to HTTP method + the
   * un-prefixed route path. Runtime data overrides the static guess.
   */
  private mergeRouteSchemasIntoRoutes(): void {
    const schemas = this.config.runtimeItems?.routeSchemas;
    if (!schemas || schemas.length === 0) return;

    for (const route of this.routes) {
      const original =
        (route as RouteInfo & { originalPath?: string }).originalPath ??
        route.path;
      const match = schemas.find((s) => {
        const byHandler =
          s.controllerName === route.controller &&
          !!s.controllerMethod &&
          s.controllerMethod === route.controllerMethod;
        const byPath =
          (!s.httpMethod || s.httpMethod === route.method) &&
          !!s.routePath &&
          (s.routePath === original || s.routePath === route.path);
        return byHandler || byPath;
      });
      if (!match) continue;
      if (match.bodyDto) route.bodyDto = match.bodyDto;
      if (match.bodySample) route.bodySample = match.bodySample;
      if (match.bodySchema) route.bodySchema = match.bodySchema;
    }
  }

  /**
   * Merge global pipeline middleware and runtime middleware bindings
   * into the static `appStructure` so the architecture map sees a
   * single source of truth. Returns `true` when the structure changed.
   *
   * Rules:
   *   - Each `runtimeItems.middleware` entry whose `type === 'custom'`
   *     gets a `MiddlewareInfo` node with `scope: 'global'` (built-in
   *     pipeline entries like `helmet` / `jsonParser` aren't worth
   *     plotting — they would clutter every architecture map without
   *     adding signal). Names are deduplicated against the existing
   *     middleware list.
   *   - Each `runtimeItems.middlewareBindings` entry contributes a
   *     `middleware → controller` edge (deduplicated with the static
   *     bindings produced by `RouteScanner`). The middleware node's
   *     scope is upgraded to `controller` or `route`.
   *   - Global middleware also gets synthetic edges to every
   *     controller in the structure so the map shows the pipeline
   *     fanning out across the app.
   */
  private mergeRuntimeMiddlewareIntoStructure(): boolean {
    if (!this.appStructure) return false;
    const runtime = this.config.runtimeItems;
    if (!runtime) return false;

    let changed = false;
    const byName = new Map<string, AppStructure["middleware"][number]>();
    for (const mw of this.appStructure.middleware) {
      byName.set(mw.name, mw);
    }

    // Global pipeline middleware → upgrade or create a node.
    for (const item of runtime.middleware ?? []) {
      if (item.type === "built-in") continue;
      const existing = byName.get(item.name);
      if (existing) {
        if (existing.scope !== "global") {
          existing.scope = "global";
          changed = true;
        }
      } else {
        const node = {
          name: item.name,
          filePath: "",
          dependencies: [],
          methods: [],
          scope: "global" as const,
        };
        this.appStructure.middleware.push(node);
        byName.set(item.name, node);
        changed = true;
      }
    }

    const knownNodes = new Set<string>();
    for (const c of this.appStructure.controllers) knownNodes.add(c.name);
    for (const s of this.appStructure.services) knownNodes.add(s.name);
    for (const p of this.appStructure.providers) knownNodes.add(p.name);
    for (const m of this.appStructure.middleware) knownNodes.add(m.name);

    const seenEdge = new Set<string>();
    for (const dep of this.appStructure.dependencies) {
      seenEdge.add(`${dep.source}->${dep.target}@${dep.type}`);
    }

    // Scoped bindings from Reflect metadata. If a binding references a
    // middleware name we haven't seen before (common for plain-function
    // middleware like `newMiddleware()` that doesn't extend
    // ExpressoMiddleware), create a lightweight node on-the-fly so the
    // architecture map can still render it.
    for (const binding of runtime.middlewareBindings ?? []) {
      if (!knownNodes.has(binding.controllerName)) continue;

      if (!knownNodes.has(binding.middlewareName)) {
        const node = {
          name: binding.middlewareName,
          filePath: "",
          dependencies: [],
          methods: [],
          scope: binding.scope as "controller" | "route",
        };
        this.appStructure.middleware.push(node);
        byName.set(binding.middlewareName, node);
        knownNodes.add(binding.middlewareName);
        changed = true;
      }

      const key = `${binding.middlewareName}->${binding.controllerName}@middleware`;
      if (!seenEdge.has(key)) {
        this.appStructure.dependencies.push({
          source: binding.middlewareName,
          target: binding.controllerName,
          type: "middleware",
        });
        seenEdge.add(key);
        changed = true;
      }

      const mw = byName.get(binding.middlewareName);
      if (mw) {
        if (binding.scope === "controller" && mw.scope !== "controller") {
          mw.scope = "controller";
          changed = true;
        } else if (
          binding.scope === "route" &&
          mw.scope !== "controller" &&
          mw.scope !== "route"
        ) {
          mw.scope = "route";
          changed = true;
        }
      }
    }

    // Global middleware fans out to every controller. We only emit
    // edges for nodes that already exist; the list is short (typically
    // a handful of custom middleware × a handful of controllers) so
    // duplication is cheap and produces a readable layered layout.
    for (const mw of this.appStructure.middleware) {
      if (mw.scope !== "global") continue;
      for (const ctrl of this.appStructure.controllers) {
        const key = `${mw.name}->${ctrl.name}@middleware`;
        if (seenEdge.has(key)) continue;
        this.appStructure.dependencies.push({
          source: mw.name,
          target: ctrl.name,
          type: "middleware",
        });
        seenEdge.add(key);
        changed = true;
      }
    }

    return changed;
  }

  /**
   * Build a snapshot of runtime information for the Status dashboard.
   *
   * Pulls together:
   *   - host process info (`pid`, `nodeVersion`, `platform`, etc.)
   *   - explicit values passed via `AgentConfig` (port, prefix, startupMs)
   *   - counts derived from the latest discovery scan
   *   - best-effort framework versions from the host's `node_modules`
   *
   * Designed to be cheap to call on every WebSocket connection.
   */
  getRuntimeInfo(): RuntimeInfo {
    // Resolve the host application's HTTP port. Order of preference:
    //   1) Explicit value passed via AgentConfig (most accurate; the
    //      adapter-express integration forwards the listening port here).
    //   2) `PORT` environment variable, which a lot of hosting platforms
    //      (and `expressots dev`) set.
    //   3) ExpressoTS default port (3000).
    const envPort = process.env.PORT
      ? parseInt(process.env.PORT, 10)
      : undefined;
    const appPort =
      this.config.appPort ?? (Number.isFinite(envPort) ? envPort : 3000);
    const appUrl = appPort ? `http://localhost:${appPort}` : undefined;

    // Prefer counts reported by the adapter (which uses the same
    // `MetricsCollector` as the CLI banner — so Studio always agrees with
    // the terminal) and fall back to whatever the static scan turned up.
    //
    // This matters for things our static scanner can't see:
    //   - framework-registered providers (lifecycle, logger, etc.)
    //   - interceptors registered via decorators on classes the agent
    //     hasn't reached during file traversal
    const interceptorCount =
      this.config.interceptorCount ?? this.appStructure?.middleware.length;
    const providerCount =
      this.config.providerCount ?? this.appStructure?.providers.length ?? 0;
    const middlewareCount =
      this.config.middlewareCount ?? this.appStructure?.middleware.length ?? 0;

    return {
      serviceName: this.config.serviceName,
      pid: process.pid,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      // v5 and micro, which hand over their routes, take an unset NODE_ENV
      // for production. v4 takes it for development.
      env:
        process.env.NODE_ENV ||
        (this.config.appDescription || this.config.appRoutes
          ? "production"
          : "development"),
      agentPort: this.config.port,
      appPort,
      appUrl,
      globalPrefix: this.config.globalPrefix ?? "/",
      startedAt: this.startTime,
      uptimeMs: Date.now() - this.startTime,
      startupMs: this.config.startupMs,
      versions: {
        agent: resolveOwnVersion(),
        core: safePackageVersion("@expressots/core"),
        adapterExpress: safePackageVersion("@expressots/adapter-express"),
      },
      counts: {
        controllers: this.appStructure?.controllers.length ?? 0,
        services: this.appStructure?.services.length ?? 0,
        providers: providerCount,
        routes: this.routes.length,
        middleware: middlewareCount,
        interceptors: interceptorCount,
      },
      runtimeItems: this.config.runtimeItems,
      recordingEnabled: this.config.enableRecording,
      middlewarePreset: this.config.middlewarePreset,
    };
  }

  /** Start WebSocket server */
  private async startWebSocketServer(): Promise<void> {
    this.httpServer = createServer((req, res) => {
      // Health check endpoint
      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", agent: "studio-agent" }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    // Critical: handle server errors so EADDRINUSE doesn't crash the host
    // process. Without this, an unhandled `'error'` event during `.listen()`
    // emits an unhandled error and Node terminates the host app.
    this.httpServer.on("error", (err) => {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EADDRINUSE") {
        // `listen()` handles it.
        return;
      }
      console.warn(
        `[studio-agent] WebSocket server error (${code ?? "unknown"}):`,
        err.message,
      );
    });

    // Who is answered is decided in `access/access-policy.ts`: by name and
    // origin in `guardServer()` for every request, by token just below.
    this.io = new SocketIOServer(this.httpServer, {
      cors: {
        origin: (origin, callback) => {
          callback(
            null,
            origin === undefined || isOriginAllowed(origin, this.access),
          );
        },
        methods: ["GET", "POST"],
      },
      // Studio brings its own client.
      serveClient: false,
    });
    // After Socket.IO, so that its listeners are behind the guard too.
    guardServer(this.httpServer, this.access);

    this.io.use((socket, next) => {
      if (
        isTokenAccepted(extractHandshakeToken(socket.handshake), this.access)
      ) {
        next();
        return;
      }
      next(new Error("Studio agent: missing or invalid token"));
    });

    this.io.on("connection", (socket) => {
      // Client connected
      this.metrics.activeConnections++;

      // Each part is sent on its own: one that cannot be read does not
      // hold back the others.
      const send = (type: string, data: () => unknown): void => {
        void guarded(`sending "${type}" to a new client`, () => {
          socket.emit(
            "message",
            this.createMessage(this.asMessageType(type), data()),
          );
        });
      };

      send("routes", () => this.routes);
      send("metrics", () => this.getMetrics());
      send("runtime", () => this.getRuntimeInfo());
      if (this.appStructure) send("structure", () => this.appStructure);
      if (this.containerSnapshot) {
        send("container", () => this.containerSnapshot);
      }

      // The in-memory database schema snapshot is always sent, so the UI can
      // render the "not detected" empty state when `available` is false.
      send("database", () => this.captureDatabaseSnapshot());
      send("recording_state", () => ({ enabled: this.config.enableRecording }));
      const { recordingProblem } = this;
      if (recordingProblem) {
        send("error", () => recordingError(recordingProblem));
      }

      // Replay buffered logs so reconnecting clients catch up to the stream.
      const buffered = this.logCapture.getBuffer();
      if (buffered.length > 0) send("logs", () => buffered);

      // Replay the latest security report so the Security view doesn't
      // sit empty until the next analyzer tick. The engine always has
      // a report (it initialises to an empty A-grade one).
      const { securityEngine, coverageEngine } = this;
      if (securityEngine) send("security", () => securityEngine.getReport());

      // Replay the latest coverage report (always present — seeds to an
      // empty/missing-artifact state) so the Coverage view renders
      // immediately on connect instead of waiting for a file change.
      if (coverageEngine) {
        send("coverage", () => coverageEngine.getReport());
        send("coverage_tests", () => coverageEngine.getTestResults());
      }

      // Handle client requests, each through `on`, which answers and logs
      // a handler that fails. A locked database it calls by its name.
      const on = (
        event: string,
        handler: (fields: MessageFields) => void | Promise<void>,
      ): void =>
        onClientMessage(socket, event, async (fields) => {
          try {
            await handler(fields);
          } catch (error) {
            if (!isLocked(error)) throw error;
            throw new RefusedMessage(this.tellLocked());
          }
        });

      on("get_routes", () => {
        socket.emit("message", this.createMessage("routes", this.routes));
      });

      on("get_metrics", () => {
        socket.emit(
          "message",
          this.createMessage("metrics", this.getMetrics()),
        );
      });

      on("get_structure", () => {
        socket.emit("message", {
          type: "structure",
          timestamp: Date.now(),
          data: this.appStructure,
        });
      });

      on("get_runtime", () => {
        socket.emit(
          "message",
          this.createMessage("runtime", this.getRuntimeInfo()),
        );
      });

      on("get_exchanges", ({ limit, offset }) => {
        const exchanges = this.recorder.getRecentExchanges(
          countField(limit, 100, MAX_LISTED_EXCHANGES),
          countField(offset, 0),
        );
        socket.emit("message", {
          type: "exchanges",
          timestamp: Date.now(),
          data: exchanges,
        });
      });

      on("get_exchange", (params) => {
        const exchange = this.recorder.getExchange(textField(params, "id"));
        socket.emit("message", {
          type: "exchange",
          timestamp: Date.now(),
          data: exchange,
        });
      });

      on("search_exchanges", (params) => {
        const exchanges = this.recorder.searchExchanges(
          textField(params, "query", true),
          params.method
            ? (textField(params, "method") as HttpMethod)
            : undefined,
          countField(params.limit, 100, MAX_LISTED_EXCHANGES),
        );
        socket.emit("message", {
          type: "exchanges",
          timestamp: Date.now(),
          data: exchanges,
        });
      });

      on("replay", (params) =>
        this.replayRequest(textField(params, "exchangeId"), socket),
      );

      on("api_request", (params) => this.proxyApiRequest(params, socket));

      on("rescan", async () => {
        if (await this.rescan()) return;
        socket.emit("message", {
          type: "error",
          timestamp: Date.now(),
          data: {
            event: "rescan",
            success: false,
            error:
              "The scan of the project failed, so the routes are those of the last scan. The log of the application says why.",
          },
        });
      });

      on("get_openapi", (params: { apiVersion?: string | number }) => {
        socket.emit("message", {
          type: "openapi",
          timestamp: Date.now(),
          data: this.buildOpenApi(params.apiVersion),
        });
      });

      on(
        "get_openapi_drift",
        (params: {
          spec?: Record<string, unknown>;
          specPath?: unknown;
          apiVersion?: string | number;
        }) => {
          socket.emit("message", {
            type: "openapi_drift",
            timestamp: Date.now(),
            data: this.buildOpenApiDrift(params),
          });
        },
      );

      on("clear_recordings", () => {
        this.recorder.clearAll();
        this.tellUnlocked();
        this.endpointStats.clear();
        this.responseTimes = [];
        this.metrics.requestCount = 0;
        this.metrics.errorCount = 0;
        this.metrics.avgResponseTime = 0;
        this.metrics.p50ResponseTime = 0;
        this.metrics.p95ResponseTime = 0;
        this.metrics.p99ResponseTime = 0;
        this.broadcast("cleared", { success: true });
        this.broadcast("metrics", this.getMetrics());
        this.broadcast("endpoint_stats", this.getEndpointStats());
      });

      on("set_recording", async (fields) => {
        const enabled = booleanField(fields, "enabled");
        const asked = ++this.recordingAsked;
        if (enabled) {
          const refusal = await this.openRecorder();
          if (refusal) throw new RefusedMessage(refusal);
          // The agent stopped while the database was opened.
          if (this.released) return this.recorder.close();
          // A later message counts, and is answered to every client.
          if (asked !== this.recordingAsked) return;
        }
        this.config.enableRecording = enabled;
        this.recordingProblem = null;
        this.broadcast("recording_state", {
          enabled: this.config.enableRecording,
        });
        this.broadcast("runtime", this.getRuntimeInfo());
      });

      on("get_stats", () => {
        const stats = this.recorder.getStats();
        socket.emit("message", {
          type: "stats",
          timestamp: Date.now(),
          data: stats,
        });
      });

      on("get_endpoint_stats", () => {
        socket.emit("message", {
          type: "endpoint_stats",
          timestamp: Date.now(),
          data: this.getEndpointStats(),
        });
      });

      // Lightweight round-trip used by the UI to compute agent latency.
      // We echo the client's timestamp so the round-trip can be measured
      // without depending on agent vs. client clock drift.
      on("ping_studio", ({ sentAt }) => {
        socket.emit("message", {
          type: "pong_studio",
          timestamp: Date.now(),
          data: { sentAt: sentAt ?? 0, agentNow: Date.now() },
        });
      });

      on("get_logs", () => {
        socket.emit("message", {
          type: "logs",
          timestamp: Date.now(),
          data: this.logCapture.getBuffer(),
        });
      });

      on("clear_logs", () => {
        this.logCapture.clear();
        this.broadcast("logs_cleared", { success: true });
      });

      on("get_container", () => {
        socket.emit("message", {
          type: "container",
          timestamp: Date.now(),
          data: this.containerSnapshot,
        });
      });

      on("refresh_container", () => {
        this.refreshContainer();
      });

      // Re-send the in-memory database schema snapshot on demand. Captured
      // fresh each call so newly created tables / records are reflected.
      on("get_database_schema", () => {
        socket.emit("message", {
          type: "database",
          timestamp: Date.now(),
          data: this.captureDatabaseSnapshot(),
        });
      });

      // Return a page of rows for a single table.
      on("get_database_table", async (params) => {
        const table = textField(params, "table");
        const offset = countField(params.offset, 0);
        const limit = countField(params.limit, 50, 200);

        const data = this.databaseIntrospector
          ? await this.databaseIntrospector.getTableData(table, offset, limit)
          : { table, rows: [], total: 0, offset, limit };

        socket.emit("message", {
          type: "database_table",
          timestamp: Date.now(),
          data,
        });
      });

      // Push the latest cached report on demand. Useful when the UI
      // explicitly navigates to the Security view and wants a fresh
      // copy even if nothing has changed.
      on("get_security_report", () => {
        if (!this.securityEngine) return;
        socket.emit("message", {
          type: "security",
          timestamp: Date.now(),
          data: this.securityEngine.getReport(),
        });
      });

      // User-initiated rescan: re-run `npm audit` + OSV. The engine
      // coalesces concurrent calls, so spamming this button is safe.
      on("request_security_scan", async () => {
        await this.securityEngine?.runFullScan();
      });

      // Re-broadcast the cached coverage report on demand (e.g. when the
      // UI navigates to the Coverage view).
      on("get_coverage_report", () => {
        if (!this.coverageEngine) return;
        socket.emit("message", {
          type: "coverage",
          timestamp: Date.now(),
          data: this.coverageEngine.getReport(),
        });
      });

      // User clicked "Refresh": re-detect + re-parse the artifact.
      on("request_coverage_scan", async () => {
        await this.coverageEngine?.refresh();
      });

      // Fetch a single annotated source file for the coverage viewer.
      on("get_coverage_source", (params) => {
        if (!this.coverageEngine) return;
        const relPath = textField(params, "relPath");
        socket.emit("message", {
          type: "coverage_source",
          timestamp: Date.now(),
          data: this.coverageEngine.readSource(relPath),
        });
      });

      // Active mode: run the project's tests with coverage. Each output
      // line streams over `coverage_run_progress`; the final state lands
      // on `coverage_run_result`, and the engine emits a fresh `coverage`
      // report once it re-parses the artifact.
      on("run_coverage", async ({ runner }) => {
        if (!this.coverageEngine) return;
        const engine = this.coverageEngine;
        const result = await engine.runCoverage(
          typeof runner === "string" ? runner : undefined,
          (msg) => this.broadcast("coverage_run_progress", msg),
        );
        // Stopped meanwhile, and perhaps started again.
        if (this.coverageEngine !== engine) return;
        this.broadcast("coverage_run_result", result);
      });

      // User clicked "Apply fix" on a finding or fix group. The engine
      // spawns the npm command and streams each output line through
      // `fix_progress` so the UI can render a live transcript. When the
      // command exits the agent emits a single `fix_result`; the engine
      // also kicks off a full rescan, so the next `security` frame
      // reflects whatever actually changed.
      on("apply_security_fix", async (params) => {
        if (!this.securityEngine) return;
        const { targetKind, allowMajor } = params;
        if (targetKind !== "finding" && targetKind !== "fix-group") {
          throw new UnreadableMessage(
            '"targetKind" has to be "finding" or "fix-group".',
          );
        }
        const engine = this.securityEngine;
        const result = await engine.applyFix(
          {
            targetKind,
            targetId: textField(params, "targetId"),
            allowMajor: Boolean(allowMajor),
          },
          (msg) => {
            this.broadcast("fix_progress", msg);
          },
        );
        if (this.securityEngine !== engine) return;
        this.broadcast("fix_result", result);
      });

      on("disconnect", () => {
        this.metrics.activeConnections--;
      });
    });

    await this.listen(this.httpServer, this.config.port, this.access.host);

    if (this.access.tokenGenerated) {
      // Bound beyond loopback with no token configured: one was generated
      // so the socket is never open to the network. It has to be shown
      // once, or nobody could connect.
      console.warn(
        `[studio-agent] Listening on ${this.access.host}:${this.config.port}, which other machines can reach.\n` +
          `[studio-agent] A connection token was generated for this run: ${this.access.token}\n` +
          "[studio-agent] Add it to the agent URL in Studio (?token=…), or set EXPRESSOTS_STUDIO_TOKEN to choose your own.",
      );
    }
  }

  /**
   * Listen, or reject at once: the application waits for this. A port that is
   * taken stays taken, as `tsx watch`, `node --watch` and `bun --watch` start
   * the application again only when its previous run has ended. The host
   * (`@expressots/adapter-express`, micro's `serve()`) logs the error and
   * runs on.
   */
  private listen(
    server: HttpServer,
    port: number,
    host: string,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException) => {
        server.removeListener("listening", onListening);
        reject(err.code === "EADDRINUSE" ? portTaken(host, port) : err);
      };
      const onListening = () => {
        server.removeListener("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      // Always pass the host: without it Node binds every interface.
      server.listen(port, host);
    });
  }

  /** Whether a request that arrives now is recorded. */
  private isRecording(): boolean {
    return this.config.enableRecording && !this.released;
  }

  /** Handle incoming trace */
  private handleTrace(trace: TraceInfo): void {
    // When recording is enabled the middleware already updates metrics
    // and endpoint stats for this request; only count here when the
    // middleware path is inactive to avoid double-counting.
    const { rootSpan } = trace;
    const urlPath = rootSpan.attributes["url.path"];
    if (
      !this.config.enableRecording &&
      rootSpan.kind === "SERVER" &&
      typeof urlPath === "string"
    ) {
      this.metrics.requestCount++;
      this.responseTimes.push(rootSpan.duration);

      if (this.responseTimes.length > 1000) {
        this.responseTimes = this.responseTimes.slice(-1000);
      }

      const isError =
        Number(rootSpan.attributes["http.response.status_code"]) >= 400;
      if (isError) {
        this.metrics.errorCount++;
      }

      this.updateEndpointStats(
        rootSpan.attributes["http.request.method"] as HttpMethod,
        urlPath,
        rootSpan.duration,
        isError,
      );
    }

    if (this.config.enableRecording) {
      this.store(() => this.recorder.recordTrace(trace.traceId, trace));
    }

    this.broadcast("trace", trace);
  }

  /** Update endpoint statistics */
  private updateEndpointStats(
    method: HttpMethod,
    path: string,
    duration: number,
    isError: boolean = false,
  ): void {
    const key = `${method}:${path}`;
    let stats = this.endpointStats.get(key);

    if (!stats) {
      stats = {
        path,
        method,
        requestCount: 0,
        errorCount: 0,
        avgDuration: 0,
        minDuration: Infinity,
        maxDuration: 0,
        p50Duration: 0,
        p95Duration: 0,
        p99Duration: 0,
        lastRequestTime: 0,
        durations: [], // Track durations for percentile calculation
      };
      this.endpointStats.set(key, stats);
    }

    stats.requestCount++;
    stats.lastRequestTime = Date.now();
    stats.minDuration = Math.min(stats.minDuration, duration);
    stats.maxDuration = Math.max(stats.maxDuration, duration);

    // Track errors
    if (isError) {
      stats.errorCount++;
    }

    // Rolling average
    stats.avgDuration =
      (stats.avgDuration * (stats.requestCount - 1) + duration) /
      stats.requestCount;

    // Track durations for percentile calculation (keep last 100 per endpoint)
    if (!stats.durations) {
      stats.durations = [];
    }
    stats.durations.push(duration);
    if (stats.durations.length > 100) {
      stats.durations = stats.durations.slice(-100);
    }

    // Calculate percentiles
    if (stats.durations.length > 0) {
      const sorted = [...stats.durations].sort((a, b) => a - b);
      const len = sorted.length;
      stats.p50Duration = sorted[Math.floor(len * 0.5)] || 0;
      stats.p95Duration = sorted[Math.floor(len * 0.95)] || 0;
      stats.p99Duration = sorted[Math.floor(len * 0.99)] || 0;
    }
  }

  /**
   * Where a replay goes: the port the host gave, the one that requests came
   * in on, or `PORT`.
   */
  private replayPort(): number | undefined {
    return (
      this.config.appPort ||
      this.seenPort ||
      Number(process.env.PORT) ||
      undefined
    );
  }

  /** Replay a recorded request */
  private async replayRequest(
    exchangeId: string,
    socket: Socket,
  ): Promise<void> {
    const exchange = this.recorder.getExchange(exchangeId);
    if (!exchange) {
      socket.emit("message", {
        type: "replay_result",
        timestamp: Date.now(),
        data: { success: false, error: "Exchange not found" },
      });
      return;
    }

    try {
      const replayStart = Date.now();
      const answer = await untraced(() =>
        replay(
          exchange.request,
          this.replayPort(),
          AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          this.learnsPort && this.seenPort === undefined,
        ),
      );
      const replayDuration = Date.now() - replayStart;
      let parsedBody = parsedText(answer.text);

      // The original was redacted when it was recorded. Redact the replay
      // the same way, so the comparison shows real differences only and
      // a fresh credential is not handed back.
      let replayResponseHeaders = answer.headers;
      if (this.config.redactSecrets) {
        replayResponseHeaders = redactHeaders(replayResponseHeaders) as Record<
          string,
          string
        >;
        parsedBody = redactTypedBody(parsedBody, replayResponseHeaders);
      }

      socket.emit("message", {
        type: "replay_result",
        timestamp: Date.now(),
        data: {
          success: true,
          original: exchange,
          replay: {
            statusCode: answer.status,
            statusMessage: answer.statusText,
            headers: replayResponseHeaders,
            body: parsedBody,
            duration: replayDuration,
          },
        },
      });
    } catch (error) {
      socket.emit("message", {
        type: "replay_result",
        timestamp: Date.now(),
        data: {
          success: false,
          error: failureText(error),
        },
      });
    }
  }

  /**
   * Dispatch an API Client request on behalf of the Studio UI. The call
   * runs server-side (in-process with the user's app), so it is never
   * subject to the browser's same-origin / CORS rules — the request the
   * user composes is the request the app's handlers receive.
   *
   * Two rules:
   *   1. Targets are restricted to loopback hosts (the app the agent is
   *      embedded in runs on localhost during development). A redirect is
   *      an answer like any other, and is not followed.
   *   2. The `Origin` / `Referer` headers are stripped so the app's own
   *      `cors` middleware treats this as a same-origin/server call and
   *      doesn't reject it.
   *
   * The result is correlated back to the awaiting UI caller via `id`.
   */
  private async proxyApiRequest(
    params: MessageFields,
    socket: Socket,
  ): Promise<void> {
    const id = typeof params.id === "string" ? params.id : "";
    const reply = (data: Record<string, unknown>): void => {
      socket.emit("message", {
        type: "api_response",
        timestamp: Date.now(),
        data: { id, ...data },
      });
    };

    const target = this.resolveProxyTarget(params.url);
    if (!target) {
      reply({
        success: false,
        error:
          "Only requests to the local app (localhost) can be sent from Studio.",
      });
      return;
    }

    const method = (
      params.method == null ? "GET" : textField(params, "method")
    ).toUpperCase();

    // Forward user-supplied headers, dropping the ones that must be set by
    // the HTTP client (or that would make the app reject us on CORS).
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(params.headers ?? {})) {
      if (!isSenderHeader(k)) headers[k] = String(v);
    }

    const hasBody = method !== "GET" && method !== "HEAD";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const start = Date.now();

    try {
      const response = await untraced(() =>
        fetch(target, {
          method,
          headers,
          body: hasBody
            ? ((params.body as string | null) ?? undefined)
            : undefined,
          redirect: "manual",
          signal: controller.signal,
        }),
      );

      const responseBody = await response.text();
      reply({
        success: true,
        status: response.status,
        statusText: response.statusText,
        headers: Object.fromEntries(response.headers.entries()),
        body: responseBody,
        durationMs: Date.now() - start,
      });
    } catch (error) {
      reply({ success: false, error: failureText(error) });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Resolve an API Client target URL and enforce the loopback-only
   * guardrail. Relative paths (e.g. `/users`) are resolved against the
   * app's own port. Returns `null` for anything that isn't an http(s)
   * loopback target.
   */
  private resolveProxyTarget(rawUrl: unknown): string | null {
    if (!rawUrl || typeof rawUrl !== "string") return null;

    let url: URL;
    try {
      if (/^https?:\/\//i.test(rawUrl)) {
        url = new URL(rawUrl);
      } else {
        const port = this.config.appPort ?? 3000;
        const pathPart = rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`;
        url = new URL(pathPart, `http://localhost:${port}`);
      }
    } catch {
      return null;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    const host = url.hostname.toLowerCase();
    const isLoopback =
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]";
    if (!isLoopback) return null;

    return url.toString();
  }

  /** Broadcast message to all connected clients */
  private broadcast<T>(type: string, data: T): void {
    const { io } = this;
    if (io) {
      const message = this.createMessage(this.asMessageType(type), data);
      untraced(() => io.emit("message", message));
    }
  }

  /**
   * Build a full-app OpenAPI 3.1 document from the current route
   * inventory enriched with recorded traffic. Dev-time only.
   */
  private buildOpenApi(
    apiVersion?: string | number,
  ): ReturnType<typeof buildOpenApiDocument> {
    const exchanges = this.recorder.getRecentExchanges(
      this.config.maxRecordedExchanges,
      0,
    );
    return buildOpenApiDocument(this.routes, exchanges, {
      title: this.config.serviceName || "ExpressoTS API",
      // `info.version` is the *host application's* version (from its
      // package.json), not the framework version — the spec describes the
      // user's API, so its version should track their releases.
      version: readHostAppVersion() ?? "0.0.0",
      apiVersion,
    });
  }

  /**
   * Compare a committed OpenAPI document against the live app. The
   * committed spec is supplied either inline (`spec`) or as the path of a
   * file inside the project folder (`specPath`, defaulting to
   * `./openapi.json`).
   */
  private buildOpenApiDrift(params: {
    spec?: Record<string, unknown>;
    specPath?: unknown;
    apiVersion?: string | number;
  }): ReturnType<typeof diffOpenApiSpec> {
    const committed =
      params.spec ??
      readCommittedSpec(
        params.specPath === undefined
          ? "openapi.json"
          : textField(params, "specPath"),
      );

    const exchanges = this.recorder.getRecentExchanges(
      this.config.maxRecordedExchanges,
      0,
    );
    return diffOpenApiSpec(committed, this.routes, exchanges, {
      apiVersion: params.apiVersion,
    });
  }

  /** Create WebSocket message */
  private createMessage<T>(type: WSMessageType, data: T): WSMessage<T> {
    return {
      type,
      timestamp: Date.now(),
      data,
    };
  }

  private asMessageType(type: string): WSMessageType {
    return type as WSMessageType;
  }

  /** Tell the clients the metrics and the runtime details of this moment. */
  private sendMetrics(): void {
    // Calculate percentiles
    if (this.responseTimes.length > 0) {
      const sorted = [...this.responseTimes].sort((a, b) => a - b);
      const len = sorted.length;

      this.metrics.avgResponseTime = sorted.reduce((a, b) => a + b, 0) / len;
      this.metrics.p50ResponseTime = sorted[Math.floor(len * 0.5)] || 0;
      this.metrics.p95ResponseTime = sorted[Math.floor(len * 0.95)] || 0;
      this.metrics.p99ResponseTime = sorted[Math.floor(len * 0.99)] || 0;
    }

    // Broadcast metrics
    this.broadcast("metrics", this.getMetrics());
    // Piggyback runtime info on the metrics tick so the Status page's
    // uptime counter and memory chip stay in sync without a separate
    // timer. The payload is small (~600 B JSON) so the extra traffic is
    // negligible.
    this.broadcast("runtime", this.getRuntimeInfo());
  }

  /** Start metrics collection interval */
  private startMetricsCollection(): void {
    // Reuse an existing timer rather than stacking duplicates if the host
    // re-invokes start(); also makes idempotent restarts safe.
    if (this.metricsTimer) {
      clearInterval(this.metricsTimer);
      this.metricsTimer = null;
    }
    this.metricsTimer = setInterval(
      () => void guarded("sending the metrics", () => this.sendMetrics()),
      5000,
    );
    // Don't keep the event loop alive solely for metrics broadcasting;
    // the agent is observability infrastructure, not application logic.
    this.metricsTimer.unref?.();
  }

  /**
   * Draw the routes and the architecture map from a v5 application's
   * `describe()`. It replaces what the source scan found for the parts it
   * covers (controllers, providers, modules, who needs whom, guards and
   * interceptors as middleware nodes) and keeps the rest of the scan.
   */
  private applyDescription(description: AppDescriptionInput): void {
    if (description.version !== 1) return;
    const controllers = new Set(
      description.routes.map((route) => route.controller),
    );
    const dependenciesOf = (name: string): string[] =>
      description.edges
        .filter((edge) => edge.from === name)
        .map((edge) => edge.to);
    const routes: RouteInfo[] = description.routes.map((route) => ({
      path: route.path,
      method: route.method.toUpperCase() as HttpMethod,
      controller: route.controller,
      controllerMethod: route.handler,
      ...(route.source
        ? { filePath: route.source.file, lineNumber: route.source.line }
        : {}),
      middleware: [...(route.guards ?? []), ...(route.interceptors ?? [])],
    }));
    this.routes = routes;

    const sourceOf = (name: string): string =>
      description.routes.find((route) => route.controller === name)?.source
        ?.file ?? "";
    const structure: AppStructure = this.appStructure ?? {
      controllers: [],
      services: [],
      providers: [],
      middleware: [],
      dependencies: [],
      modules: [],
    };
    structure.controllers = [...controllers].map((name) => ({
      name,
      filePath: sourceOf(name),
      routes: routes.filter((route) => route.controller === name),
      dependencies: dependenciesOf(name),
    }));
    const providerInfo = (token: string): ServiceInfo => ({
      name: token,
      filePath: "",
      dependencies: dependenciesOf(token),
      methods: [],
    });
    structure.services = description.providers
      .filter((provider) => provider.kind === "class")
      .map((provider) => providerInfo(provider.token));
    structure.providers = description.providers
      .filter((provider) => provider.kind !== "class")
      .map((provider) => providerInfo(provider.token));
    const kindOf = (name: string): DependencyInfo["type"] =>
      controllers.has(name) ? "controller" : "service";
    structure.dependencies = description.edges.map((edge) => ({
      source: edge.from,
      target: edge.to,
      type: kindOf(edge.from),
    }));
    structure.modules = description.modules.map((module) => ({
      name: module.name,
      filePath: module.source?.file ?? "",
      members: [...module.controllers, ...module.providers],
      ...(module.source ? { line: module.source.line } : {}),
    }));
    const guards = new Set(
      description.routes.flatMap((route) => [
        ...(route.guards ?? []),
        ...(route.interceptors ?? []),
      ]),
    );
    structure.middleware = [
      ...description.middleware.map((name) => ({
        name,
        filePath: "",
        dependencies: [],
        methods: [],
        scope: "global" as const,
      })),
      ...[...guards].map((name) => ({
        name,
        filePath: "",
        dependencies: [],
        methods: [],
        scope: "route" as const,
      })),
    ];
    this.appStructure = structure;
  }

  /**
   * Store a finished exchange and tell the UI: the response, the metrics,
   * the endpoint's stats, and the bindings the request resolved. Shared by
   * the Express middleware and {@link wrapFetch}.
   */
  private finishExchange(exchange: {
    recorded: RecordedRequest;
    stored: boolean;
    method: string;
    path: string;
    status: number;
    statusText: string;
    headers: Record<string, string>;
    body: unknown;
    bodyLeftOut?: BodyLeftOut;
    duration: number;
    traceId: string;
    resolved?: Set<string>;
  }): void {
    const { recorded, stored, method, path, status, duration } = exchange;
    const { traceId, resolved } = exchange;
    const redact = this.config.redactSecrets;
    const isError = status >= 400;
    if (stored) {
      this.store(() =>
        this.recorder.recordResponse(
          recorded.id,
          status,
          exchange.statusText,
          redact
            ? (redactHeaders(exchange.headers) as Record<string, string>)
            : exchange.headers,
          redact
            ? redactTypedBody(exchange.body, exchange.headers)
            : exchange.body,
          duration,
          traceId,
          exchange.bodyLeftOut,
        ),
      );
    }

    this.metrics.requestCount++;
    if (isError) this.metrics.errorCount++;
    this.responseTimes.push(duration);
    if (this.responseTimes.length > 1000) {
      this.responseTimes = this.responseTimes.slice(-1000);
    }
    this.updateEndpointStats(method as HttpMethod, path, duration, isError);

    // One that is not stored could not be opened or replayed.
    if (stored) {
      this.broadcast("request", {
        request: recorded,
        response: { statusCode: status, duration },
      });
    }

    if (resolved && resolved.size > 0) {
      this.broadcast("container_resolutions", {
        exchangeId: recorded.id,
        traceId,
        method,
        path,
        resolved: Array.from(resolved),
        timestamp: Date.now(),
      });
    }

    this.broadcast("metrics", this.getMetrics());
    this.broadcast("endpoint_stats", this.getEndpointStats());

    // New exchange = potential signal for the posture analyzer
    // (new route, new header pattern, error leakage, …). Cheap
    // to debounce; the engine collapses bursts.
    untraced(() => this.securityEngine?.scheduleRefresh());
  }

  /**
   * Record the requests of a fetch-native application, such as one built
   * with `@expressots/micro`: wrap its fetch handler, and serve the wrapped
   * one. It works on any server, since it sees only the `Request` and the
   * `Response`.
   *
   * Every request also becomes a trace, recorded or not.
   *
   * A JSON, form or text request body up to 1 MiB is read from a copy, so
   * the handler still reads it. A response micro builds from a plain value
   * is read without turning it into a `Response`; another JSON or text
   * response is read from a copy after it is returned, up to 1 MiB, so a
   * stream is never held up. Requests run inside the agent's log and
   * container scopes, as with {@link createMiddleware}.
   *
   * @example
   * ```typescript
   * await serve({ handler: agent.wrapFetch(app.handler) });
   * ```
   */
  wrapFetch<Rest extends Array<unknown>>(
    handler: (request: Request, ...rest: Rest) => Promise<Response>,
  ): (request: Request, ...rest: Rest) => Promise<Response> {
    if (process.versions.bun) this.learnsPort = true;
    const recorded = async (
      spanTraceId: string | undefined,
      url: URL,
      request: Request,
      ...rest: Rest
    ): Promise<Response> => {
      const startTime = Date.now();
      const headers: Record<string, string> = {};
      request.headers.forEach((value, name) => {
        headers[name] = value;
      });
      const redact = this.config.redactSecrets;
      const search = redact ? redactUrl(url.search) : url.search;
      const query: Record<string, string> = {};
      new URLSearchParams(search).forEach((value, name) => {
        query[name] = name in query ? `${query[name]}, ${value}` : value;
      });
      const traceId = spanTraceId ?? headers["x-trace-id"] ?? "";
      const cookies = cookiesOf(headers.cookie);
      const requestBody = textOfRequest(request, headers);

      const { recorded, stored } = this.recordRequest(
        request.method.toUpperCase() as HttpMethod,
        url.pathname,
        url.pathname + search,
        redact ? (redactHeaders(headers) as Record<string, string>) : headers,
        query,
        undefined,
        redact ? redactCookies(cookies) : cookies,
        traceId,
      );
      const scopedTraceId = String(traceId || recorded.id);
      let resolved: Set<string> | undefined;
      const run = (): Promise<Response> => handler(request, ...rest);

      const finish = (
        status: number,
        statusText: string,
        responseHeaders: Record<string, string>,
        body: unknown,
        duration: number,
        bodyOfRequest: unknown,
      ): void => {
        try {
          if (bodyOfRequest instanceof LeftOut) {
            const { reason } = bodyOfRequest;
            recorded.bodyLeftOut = reason;
            if (stored) {
              this.store(() =>
                this.recorder.updateRequestLeftOut(recorded.id, reason),
              );
            }
          } else if (bodyOfRequest !== undefined) {
            recorded.body = redact
              ? redactTypedBody(bodyOfRequest, headers)
              : bodyOfRequest;
            if (stored) {
              this.store(() =>
                this.recorder.updateRequestBody(recorded.id, recorded.body),
              );
            }
          }
          this.finishExchange({
            recorded,
            stored,
            method: recorded.method,
            path: url.pathname,
            status,
            statusText,
            headers: responseHeaders,
            body: body instanceof LeftOut ? undefined : body,
            bodyLeftOut: body instanceof LeftOut ? body.reason : undefined,
            duration,
            traceId,
            resolved,
          });
        } catch (error) {
          console.error("[Studio] Error recording a request:", error);
        }
      };

      let response: Response;
      try {
        response = await this.logCapture.runWith(scopedTraceId, () => {
          if (!this.introspector) return run();
          const scoped = this.introspector.runWithRequest(scopedTraceId, run);
          resolved = scoped.resolved;
          return scoped.result;
        });
      } catch (error) {
        const duration = Date.now() - startTime;
        void requestBody.then((body) =>
          finish(500, "Internal Server Error", {}, undefined, duration, body),
        );
        throw error;
      }

      const duration = Date.now() - startTime;
      const responseHeaders: Record<string, string> = {};
      const light = lightParts(response);
      if (light) {
        // micro's own response to a plain value: read as it is, so the
        // response is written without becoming a Fetch Response.
        const [body, status, lightHeaders] = light;
        void requestBody.then((bodyOfRequest) =>
          finish(
            status,
            "",
            { ...lightHeaders },
            body === null ? undefined : parsedText(body),
            duration,
            bodyOfRequest,
          ),
        );
        return response;
      }

      response.headers.forEach((value, name) => {
        responseHeaders[name] = value;
      });
      const responseType = response.headers.get("content-type");
      void Promise.all([
        recordableText(responseType)
          ? readUpTo(response.clone())
          : response.body && request.method !== "HEAD"
            ? isEventStream(responseType)
              ? LEFT_OUT.stream
              : LEFT_OUT.type
            : undefined,
        requestBody,
      ]).then(([text, bodyOfRequest]) =>
        finish(
          response.status,
          response.statusText,
          responseHeaders,
          typeof text === "string" ? parsedText(text) : text,
          duration,
          bodyOfRequest,
        ),
      );
      return response;
    };

    return async (request, ...rest) => {
      const url = new URL(request.url);
      if (!this.config.appPort) this.seenPort = portOf(rest[0]) ?? null;
      const span = openServerSpan(request.method, url.pathname);
      const answer = (): Promise<Response> =>
        this.isRecording()
          ? recorded(span?.traceId, url, request, ...rest)
          : handler(request, ...rest);
      if (!span) return answer();
      try {
        const response = await span.run(answer);
        span.end(lightParts(response)?.[1] ?? response.status);
        return response;
      } catch (error) {
        span.end(500);
        throw error;
      }
    };
  }

  /**
   * Create the Express middleware that powers tracing and request/response
   * recording.
   *
   * The middleware records each request and its response into the
   * recorder, updates metrics and endpoint statistics, and runs the
   * downstream handler chain inside the log-capture and DI-resolution
   * tracking scopes. When recording is disabled it only traces.
   *
   * The Studio API Client never calls the app directly from the browser;
   * requests are proxied through the agent (see `proxyApiRequest`), so no
   * CORS header injection is needed here and the app's own CORS policy is
   * left untouched.
   *
   * @returns An Express-compatible `(req, res, next)` middleware function.
   */
  createMiddleware() {
    this.learnsPort = true;
    type MiddlewareRequest = {
      method: string;
      path: string;
      originalUrl?: string;
      url: string;
      headers: Record<string, string | string[] | undefined>;
      query: Record<string, string>;
      body: unknown;
      cookies?: Record<string, string>;
      baseUrl?: string;
      route?: { path?: unknown };
      socket?: { localPort?: number };
      complete?: boolean;
      readableDidRead?: boolean;
      readableLength?: number;
    };
    type MiddlewareResponse = {
      end: (...args: unknown[]) => unknown;
      write: (...args: unknown[]) => unknown;
      on: (event: "finish" | "close", listener: () => void) => void;
      headersSent?: boolean;
      statusCode: number;
      statusMessage?: string;
      getHeaders: () => Record<string, string | string[] | number | undefined>;
    };
    type MiddlewareNext = () => void;

    const normalizeHeaders = (
      headers: Record<string, string | string[] | undefined>,
    ): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [key, value] of Object.entries(headers)) {
        if (value === undefined) continue;
        out[key] = Array.isArray(value) ? value.join(", ") : value;
      }
      return out;
    };

    // A parser that found nothing leaves `undefined` or `{}`; raw buffers
    // are skipped because they do not serialise to anything readable.
    // `null` and `{}` count when the request did send JSON.
    const hasRecordableBody = (
      body: unknown,
      headers: MiddlewareRequest["headers"],
    ): boolean => {
      if (body === undefined || Buffer.isBuffer(body)) return false;
      if (body === null || (typeof body === "object" && isEmptyObject(body))) {
        return isJsonType(mediaTypeOf(headers)) && announcesBody(headers);
      }
      return true;
    };

    return (
      req: MiddlewareRequest,
      res: MiddlewareResponse,
      next: MiddlewareNext,
    ) => {
      if (!this.config.appPort) {
        this.seenPort = req.socket?.localPort ?? null;
      }
      const span = openServerSpan(req.method, req.path);
      if (span) {
        const { path } = req;
        res.on("finish", () =>
          span.end(res.statusCode, matchedRoute(req, path)),
        );
        // The client went away: there may be no answer to report.
        res.on("close", () =>
          span.end(res.headersSent ? res.statusCode : undefined),
        );
      }
      const proceed = span ? () => span.run(next) : next;

      if (!this.isRecording()) {
        return proceed();
      }

      const startTime = Date.now();
      const traceId =
        span?.traceId ?? ((req.headers["x-trace-id"] as string) || "");

      // Record request
      const redact = this.config.redactSecrets;
      const address = req.originalUrl || req.url;
      const requestHeaders = normalizeHeaders(req.headers);
      const { recorded: recordedRequest, stored } = this.recordRequest(
        req.method as HttpMethod,
        req.path,
        redact ? redactUrl(address) : address,
        redact
          ? (redactHeaders(requestHeaders) as Record<string, string>)
          : requestHeaders,
        redact ? redactQuery(req.query || {}) : req.query || {},
        redact ? redactTypedBody(req.body, req.headers) : req.body,
        redact ? redactCookies(req.cookies) : req.cookies,
        traceId,
      );

      // Capture response
      const originalEnd = res.end.bind(res);
      const originalWrite = res.write;
      let responseBody: string | LeftOut | undefined;
      let inPieces = false;

      res.write = function (this: MiddlewareResponse, ...args: unknown[]) {
        const written = originalWrite.apply(this, args);
        // One that throws has sent nothing: an answer may follow whole.
        inPieces = true;
        return written;
      };

      res.end = ((chunk?: unknown, ...args: unknown[]) => {
        // Asked before the original runs: that of HTTP/2 calls `write()`.
        // A second `end()` sends nothing.
        responseBody ??= inPieces
          ? LEFT_OUT.stream
          : textOfChunk(chunk, args[0]);
        return originalEnd(chunk, ...args);
      }) as MiddlewareResponse["end"];

      // Track DI resolutions for this request (if the introspector is wired).
      // We capture the live Set reference and read it on `finish`, which fires
      // after the handler chain has fully drained.
      let resolvedRef: Set<string> | undefined;

      res.on("finish", () => {
        const duration = Date.now() - startTime;

        try {
          // This middleware runs ahead of the application's body parser,
          // so `req.body` was not set when the request was recorded. By
          // now the chain has run; store the parsed body if there is one.
          if (
            recordedRequest.body === undefined &&
            hasRecordableBody(req.body, req.headers)
          ) {
            recordedRequest.body = redact
              ? redactTypedBody(req.body, req.headers)
              : req.body;
            if (stored) {
              this.store(() =>
                this.recorder.updateRequestBody(
                  recordedRequest.id,
                  recordedRequest.body,
                ),
              );
            }
          } else if (
            recordedRequest.body === undefined &&
            sentBody(req.headers) &&
            broughtBytes(req)
          ) {
            const reason = Buffer.isBuffer(req.body) ? "raw" : "unread";
            recordedRequest.bodyLeftOut = reason;
            if (stored) {
              this.store(() =>
                this.recorder.updateRequestLeftOut(recordedRequest.id, reason),
              );
            }
          }

          const responseHeaders = res.getHeaders() as Record<string, string>;
          // HEAD is answered without a body, whatever the handler wrote.
          const body = req.method === "HEAD" ? undefined : responseBody;
          this.finishExchange({
            recorded: recordedRequest,
            stored,
            method: req.method,
            path: req.path,
            status: res.statusCode,
            statusText: res.statusMessage || "",
            headers: responseHeaders,
            body: typeof body === "string" ? parsedText(body) : undefined,
            bodyLeftOut:
              body instanceof LeftOut
                ? responseHeaders["content-encoding"]
                  ? "packed"
                  : body.reason
                : undefined,
            duration,
            traceId,
            resolved: resolvedRef,
          });
        } catch (error) {
          console.error("[Studio] Error in middleware:", error);
        }
      });

      // Run the rest of the request chain inside two nested ALS scopes:
      //  - LogCapture's, so any `console.*` calls get tagged with the traceId.
      //  - ContainerIntrospector's, so any `container.get(...)` resolutions
      //    are recorded for the per-request "Resolved bindings" panel.
      const scopedTraceId = String(traceId || recordedRequest.id);
      const runner = (cb: () => void) =>
        this.logCapture.runWith(scopedTraceId, cb);

      if (this.introspector) {
        runner(() => {
          const { resolved } = this.introspector!.runWithRequest(
            scopedTraceId,
            () => {
              proceed();
              return undefined;
            },
          );
          resolvedRef = resolved;
        });
      } else {
        runner(proceed);
      }
    };
  }
}

/**
 * Why the agent did not start, for the host's log. The host prints the whole
 * error, and where in Node it was thrown helps nobody: so it has no stack,
 * and its code does not show.
 */
function portTaken(host: string, port: number): Error {
  const error = new Error(
    `Port ${port} on ${host} is taken, probably by the Studio agent of another application. ` +
      "This application runs on without Studio. To have both, set EXPRESSOTS_STUDIO_PORT, " +
      "or the Studio port given in the code, to a free port.",
  );
  error.stack = error.message;
  return Object.defineProperty(error, "code", { value: "EADDRINUSE" });
}

/** The `error` message that Studio shows until it hears the state of recording. */
function recordingError(error: string): Record<string, unknown> {
  return { event: "recording", success: false, error };
}

/** What is locked and what helps, in sentences that a client may read. */
function databaseLocked(dbPath: string): string {
  return (
    `The database of recorded requests (${dbPath}) is locked by another program, ` +
    "for example a second application in the same folder. The application answers as always, " +
    "but nothing is recorded meanwhile. Close the other program, or set EXPRESSOTS_STUDIO_DB, " +
    "or the `dbPath` given in the code, to a file of its own for each application."
  );
}

/** micro's light response parts, shared through the global symbol registry. */
const MICRO_LIGHT_PARTS = Symbol.for("expressots.micro.lightParts");

/** The port of the server that Bun hands to a fetch handler. */
function portOf(server: unknown): number | undefined {
  const { port, requestIP } = (server ?? {}) as Record<string, unknown>;
  return typeof requestIP === "function" && typeof port === "number"
    ? port
    : undefined;
}

/** What micro's response to a plain value is made of: body, status, headers. */
function lightParts(
  response: Response,
): [string | null, number, Record<string, string>] | undefined {
  return (response as unknown as Record<symbol, unknown>)[MICRO_LIGHT_PARTS] as
    [string | null, number, Record<string, string>] | undefined;
}

/**
 * The pattern of the route Express matched, `/users/:id`, or `undefined`.
 * Express drops the prefix of a mounted router once an error leaves it, so
 * a pattern with fewer segments than the path is not used.
 */
function matchedRoute(
  req: { baseUrl?: string; route?: { path?: unknown } },
  path: string,
): string | undefined {
  const pattern = req.route?.path;
  if (typeof pattern !== "string") return undefined;
  const route =
    `${req.baseUrl ?? ""}${pattern}`.replace(/(.)\/+$/, "$1") || "/";
  const segments = (value: string): number =>
    value.split("/").filter(Boolean).length;
  return segments(route) === segments(path) ? route : undefined;
}

/** How many recorded exchanges a client gets in one message. */
const MAX_LISTED_EXCHANGES = 1000;

/** How long a request that Studio sends may take. */
const REQUEST_TIMEOUT_MS = 30_000;

/** Why a request that Studio sent has no answer. */
function failureText(error: unknown): string {
  if (!(error instanceof Error)) return "Request failed";
  return error.name === "AbortError"
    ? "Request timed out after 30s."
    : error.message;
}

/** Stands where a body would be that is not recorded. */
class LeftOut {
  constructor(readonly reason: BodyLeftOut) {}
}

const LEFT_OUT = {
  type: new LeftOut("type"),
  packed: new LeftOut("packed"),
  size: new LeftOut("size"),
  stream: new LeftOut("stream"),
  failed: new LeftOut("failed"),
};

/**
 * The text of a body that Node's `res.end(chunk, encoding)` sends whole. Bytes
 * that are no UTF-8 are left out: decoded as text they would be other bytes.
 */
function textOfChunk(
  chunk: unknown,
  encoding: unknown,
): string | LeftOut | undefined {
  if (typeof chunk === "string") {
    // `end("aGk=", "base64")` sends "hi".
    if (
      typeof encoding !== "string" ||
      /^utf-?8$/i.test(encoding) ||
      !Buffer.isEncoding(encoding)
    ) {
      return chunk;
    }
    chunk = Buffer.from(chunk, encoding);
  }
  // `end()` and `end(callback)` send nothing.
  if (!(chunk instanceof Uint8Array)) return undefined;
  if (!isUtf8(chunk)) return LEFT_OUT.type;
  return Buffer.isBuffer(chunk)
    ? chunk.toString()
    : Buffer.from(chunk).toString();
}

/** Whether the headers of a request say that a body comes with it. */
function sentBody(headers: Record<string, unknown>): boolean {
  return (
    Number(headers["content-length"]) > 0 ||
    headers["transfer-encoding"] !== undefined
  );
}

/**
 * Whether a body had anything in it, asked when the response has ended: a
 * chunked request can end without one byte. Bytes were read, wait to be read,
 * or may still come.
 */
function broughtBytes(request: {
  complete?: boolean;
  readableDidRead?: boolean;
  readableLength?: number;
}): boolean {
  return Boolean(
    request.readableDidRead || request.readableLength || !request.complete,
  );
}

/** The largest request or response body {@link StudioAgent.wrapFetch} keeps. */
const RECORDED_BODY_LIMIT = 1024 * 1024;

/** Whether a body of this type is text worth keeping: JSON, a form or text, not a stream of events. */
function recordableText(contentType: string | null | undefined): boolean {
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (isEventStream(type)) return false;
  return (
    type === "application/json" ||
    type.endsWith("+json") ||
    type === "application/x-www-form-urlencoded" ||
    type.startsWith("text/")
  );
}

function isEventStream(contentType: string | null | undefined): boolean {
  return /^\s*text\/event-stream\s*(;|$)/i.test(contentType ?? "");
}

/** JSON as a value, anything else as the text it is. */
function parsedText(text: string): unknown {
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Read a body up to {@link RECORDED_BODY_LIMIT}, then stop reading it. */
async function readUpTo(
  message: Request | Response,
): Promise<string | LeftOut | undefined> {
  if (!message.body) return undefined;
  const reader = message.body.getReader();
  const chunks: Array<Uint8Array> = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > RECORDED_BODY_LIMIT) {
        // Not awaited: a copy is cancelled once the original is done, and
        // nobody may read that one.
        void reader.cancel().catch(() => undefined);
        return LEFT_OUT.size;
      }
      chunks.push(value);
    }
  } catch {
    return LEFT_OUT.failed;
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * A request's text body, read from a copy when it is small and textual, else
 * why it is left out.
 */
function textOfRequest(
  request: Request,
  headers: Record<string, string>,
): Promise<unknown> {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD") return Promise.resolve(undefined);
  const type = headers["content-type"];
  const leftOut = (reason: LeftOut): Promise<LeftOut | undefined> =>
    // Without a header on it, `body` alone does not tell: micro's `serve()`
    // has one on every POST. A request that names a type has a body.
    Promise.resolve(
      sentBody(headers) ||
        (type && headers["content-length"] === undefined && request.body)
        ? reason
        : undefined,
    );
  if (!recordableText(type)) return leftOut(LEFT_OUT.type);
  // Packed bytes are no text: decoded as such they could not be read again.
  if ((headers["content-encoding"] ?? "identity") !== "identity") {
    return leftOut(LEFT_OUT.packed);
  }
  if (Number(headers["content-length"]) > RECORDED_BODY_LIMIT) {
    return leftOut(LEFT_OUT.size);
  }
  // Only JSON is recorded parsed: `1.0` in a text is not the number 1.
  const json = isJsonType(mediaTypeOf(headers));
  return readUpTo(request.clone()).then((text) =>
    json && typeof text === "string" ? parsedText(text) : text || undefined,
  );
}

/**
 * A Cookie header as an object: the first value of a name wins. Only the
 * "; " between two cookies goes, any other space belongs to a cookie. The
 * object has no prototype, so `__proto__` is a name like any other.
 */
function cookiesOf(header: string | undefined): Record<string, string> {
  const cookies = Object.create(null) as Record<string, string>;
  for (const pair of (header ?? "").split(/; ?/)) {
    const at = pair.indexOf("=");
    if (at <= 0) continue;
    const name = pair.slice(0, at);
    if (name in cookies) continue;
    let value = pair.slice(at + 1);
    try {
      value = decodeURIComponent(value);
    } catch {
      // keep the raw value
    }
    cookies[name] = value;
  }
  return cookies;
}

export type { LogEntry };
