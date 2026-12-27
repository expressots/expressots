/**
 * Core types for ExpressoTS Studio Agent
 */

/** HTTP methods supported */
export type HttpMethod =
  "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

/** Route information discovered from the application */
export interface RouteInfo {
  path: string;
  method: HttpMethod;
  controller: string;
  controllerMethod: string;
  filePath?: string;
  lineNumber?: number;
  middleware?: string[];
  parameters?: ParameterInfo[];
  /**
   * Class name of the `@Body()` DTO declared on the controller method,
   * when one is present. Powers the API client's auto-fill feature so
   * users get a working JSON body without typing it by hand.
   */
  bodyDto?: string;
  /**
   * Example JSON body inferred from the DTO class fields (string → "",
   * number → 0, boolean → false, etc.). Best-effort: complex / generic
   * types fall back to `null` so the JSON stays parseable.
   */
  bodySample?: Record<string, unknown>;
  /**
   * JSON Schema for the request body, when the route declares a runtime
   * validation schema (Zod, class-validator, Yup, …). Produced by the
   * adapter's runtime bridge via `schemaToJsonSchema()` and used for richer
   * form rendering and OpenAPI request bodies. Optional — absent when the
   * body type was only inferred statically.
   */
  bodySchema?: Record<string, unknown>;
}

/** Parameter information for a route */
export interface ParameterInfo {
  name: string;
  type: "path" | "query" | "body" | "header";
  required: boolean;
  dataType?: string;
}

/** Span information from OpenTelemetry */
export interface SpanInfo {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: "SERVER" | "CLIENT" | "INTERNAL" | "PRODUCER" | "CONSUMER";
  startTime: number;
  endTime: number;
  duration: number;
  status: "OK" | "ERROR" | "UNSET";
  attributes: Record<string, string | number | boolean>;
  events: SpanEvent[];
}

/** Event within a span */
export interface SpanEvent {
  name: string;
  timestamp: number;
  attributes?: Record<string, string | number | boolean>;
}

/** Complete trace containing multiple spans */
export interface TraceInfo {
  traceId: string;
  rootSpan: SpanInfo;
  spans: SpanInfo[];
  startTime: number;
  endTime: number;
  duration: number;
}

/** Why a body is not recorded. `leftOutText()` says each as a sentence. */
export type BodyLeftOut =
  "type" | "raw" | "unread" | "packed" | "size" | "stream" | "failed";

/** Recorded HTTP request */
export interface RecordedRequest {
  id: string;
  traceId: string;
  timestamp: number;
  method: HttpMethod;
  path: string;
  url: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  body?: unknown;
  /** Why the body that was sent is not recorded. */
  bodyLeftOut?: BodyLeftOut;
  cookies?: Record<string, string>;
}

/** Recorded HTTP response */
export interface RecordedResponse {
  id: string;
  requestId: string;
  traceId: string;
  timestamp: number;
  statusCode: number;
  statusMessage: string;
  headers: Record<string, string>;
  body?: unknown;
  /** Why the body that was sent is not recorded. */
  bodyLeftOut?: BodyLeftOut;
  duration: number;
}

/** Complete request/response pair for replay */
export interface RecordedExchange {
  id: string;
  request: RecordedRequest;
  response: RecordedResponse;
  trace?: TraceInfo;
}

/** Agent configuration options */
export interface AgentConfig {
  /**
   * Agent operating mode.
   *
   * - `development` (default): full local instrumentation — Socket.IO
   *   WebSocket server, SQLite recording, file watcher. Designed for
   *   one developer running Studio UI on their laptop.
   *
   * - `production`: lightweight, cloud-ready mode. In a future release
   *   this will disable local SQLite and Socket.IO, enable OTLP trace
   *   export to a remote endpoint, and activate anonymous usage
   *   telemetry. Today it is accepted but behaves identically to
   *   `development` — reserving the field now ensures a non-breaking
   *   upgrade path for users who set it early.
   */
  mode: "development" | "production";
  /**
   * Stable anonymous identifier for this install. Used to correlate
   * telemetry, license checks, and multi-tenant cloud routing without
   * exposing PII. Auto-generated (UUIDv4) on first agent start and
   * persisted to `.studio/config.json` so it survives restarts.
   *
   * Users may override this (e.g. to share a team-wide id), but in
   * the common case it is managed automatically.
   */
  installId: string;
  /** Port for the agent WebSocket server */
  port: number;
  /**
   * Interface the agent WebSocket server binds to. Defaults to
   * `127.0.0.1`, so only this machine can connect. Falls back to
   * `EXPRESSOTS_STUDIO_HOST`. Set `0.0.0.0` only when Studio must reach
   * the agent across a container or VM boundary; a token is then
   * mandatory (see {@link AgentConfig.authToken}).
   */
  host: string;
  /**
   * Shared secret a client must present to connect. Optional on a
   * loopback host. On any other host one is required, and generated and
   * printed at start-up when not provided. Falls back to
   * `EXPRESSOTS_STUDIO_TOKEN`.
   */
  authToken?: string;
  /**
   * Browser origins allowed to connect besides loopback ones, e.g.
   * `https://studio.internal.example`. Falls back to the comma-separated
   * `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS`.
   */
  allowedOrigins: string[];
  /**
   * Replace credential headers (`Authorization`, `Cookie`, `Set-Cookie`,
   * API-key headers), cookie values and the credentials in queries and JSON
   * bodies with a placeholder before an exchange is recorded. Defaults to `true`; `EXPRESSOTS_STUDIO_REDACT=false`
   * turns it off, which is what replaying authenticated requests needs.
   */
  redactSecrets: boolean;
  /** Path to store SQLite database */
  dbPath: string;
  /** Enable request/response recording */
  enableRecording: boolean;
  /** Maximum number of recorded exchanges to keep */
  maxRecordedExchanges: number;
  /** Enable performance profiling */
  enableProfiling: boolean;
  /** Not applied: every request is traced */
  traceSampleRate: number;
  /** Custom service name */
  serviceName: string;
  /** Express app instance (if available) */
  expressApp?: unknown;
  /**
   * The routes of a fetch-native application, such as one built with
   * `@expressots/micro`, read when the agent scans: `() => app.routes()`.
   * Paths are full, global prefix included. Merged with the static scan as
   * an Express app's routes are: they only add, never replace.
   */
  appRoutes?: () => Array<{ method: string; path: string }>;
  /**
   * The whole application as data, from an ExpressoTS v5 application's
   * `app.describe()` (`@expressots/core/next`). When given, the map and the
   * route list are drawn from it: exact where a source scan has to guess.
   */
  appDescription?: () => AppDescriptionInput;
  /**
   * ExpressoTS AppContainer instance (if available). When provided the agent
   * will capture a DI snapshot (bindings + dependency graph) and track which
   * bindings are resolved during each request.
   */
  appContainer?: unknown;
  /**
   * HTTP port the host application is listening on: replays and the API
   * client send to it, and the Status page shows it. Without it, a replay
   * goes to the port that requests come in on (Express, Bun), or to `PORT`,
   * and is refused while neither is known.
   */
  appPort?: number;
  /**
   * Global URL prefix of the host application (e.g. "/" or "/api/v1").
   * Used for display purposes only.
   */
  globalPrefix?: string;
  /**
   * How long the host application took to start (ms). Reported by
   * `@expressots/adapter-express` after `app.listen()` resolves.
   */
  startupMs?: number;
  /**
   * Number of registered interceptors (middleware applied via the adapter
   * configuration). Reported by the adapter; falls back to scanned
   * `@middleware` decorators when unavailable.
   */
  interceptorCount?: number;
  /**
   * Number of providers registered with the DI container at runtime.
   * Includes framework-registered providers (e.g. lifecycle hooks),
   * which static file scanning misses. Reported by the adapter via
   * `MetricsCollector` so the Status page agrees with the CLI banner.
   */
  providerCount?: number;
  /**
   * Number of HTTP middleware registered in the adapter's pipeline
   * (distinct from `interceptorCount`). Reported by the adapter for
   * the Status page.
   */
  middlewareCount?: number;
  /**
   * Itemised runtime lists for the Status page drill-down. Class names
   * harvested from DI metadata at boot, including framework items the
   * static scanner can't see.
   */
  runtimeItems?: RuntimeItems;
  /**
   * Active middleware preset and effective configuration. Populated by
   * the adapter after `applyPreset()` runs, so Studio can display what
   * middleware is active without reading framework internals.
   */
  middlewarePreset?: MiddlewarePresetInfo;
  /**
   * Coverage tool configuration. Programmatic overrides take precedence
   * over the `.studio/coverage.json` file. All fields optional — when
   * absent, the engine falls back to artifact/runner auto-detection.
   */
  coverage?: CoverageConfig;
}

/**
 * Coverage tool overrides. Can be supplied programmatically via
 * `AgentConfig.coverage` or, more commonly, via a `.studio/coverage.json`
 * file in the project. Heuristic auto-detection is the default; anything
 * set here wins, which is what makes monorepos / custom scripts / mixed
 * runner setups deterministic instead of a guess.
 */
export interface CoverageConfig {
  /**
   * Force the active-run test runner. One of `vitest` | `jest` | `mocha`
   * | `node:test`. Overrides auto-detection for the "Run tests" button.
   */
  runner?: string;
  /**
   * Full custom command for "Run tests" (e.g. `npm run test:cov`).
   * Overrides `runner` and is executed via the shell — only ever sourced
   * from local config the developer wrote, never from a WS message.
   */
  command?: string;
  /** Project-root-relative artifact search overrides (freshest wins). */
  paths?: string[];
  /** Git base ref for diff coverage (default: origin/HEAD → HEAD). */
  diffBase?: string;
  /** Pass/fail threshold gates (percentages, 0-100). */
  thresholds?: {
    lines?: number;
    branches?: number;
    functions?: number;
    statements?: number;
  };
}

/**
 * Itemised runtime view used by the Studio Status page drill-down.
 *
 * Each entry is just a display name (typically `Class.name`). The UI
 * cross-references against the static `AppStructure` to enrich entries
 * with file paths / "Open in editor" links when a name matches.
 */
export interface RuntimeItems {
  /** Provider class names registered via `@provide` family decorators. */
  providers?: RuntimeItem[];
  /** Interceptor class names registered via `@Interceptor()`. */
  interceptors?: RuntimeItem[];
  /** Middleware pipeline entries from the Middleware service. */
  middleware?: MiddlewarePipelineItem[];
  /**
   * Controller- and route-scoped middleware bindings, harvested from
   * Reflect metadata after `app.listen()`. Used to draw scoped
   * "middleware → controller / route" edges in the architecture map.
   */
  middlewareBindings?: MiddlewareBinding[];
  /**
   * Per-route request-body schemas harvested from runtime validation
   * metadata (Zod / class-validator / Yup). Reported by the adapter so the
   * agent can fill `RouteInfo.bodyDto` / `bodySample` / `bodySchema` for
   * routes the static scanner can't read (e.g. `@body(ZodSchema)`).
   */
  routeSchemas?: RouteSchema[];
}

/**
 * A request-body schema for a single route, derived at boot from runtime
 * validation metadata. Matched back onto `RouteInfo` by controller + method
 * (falling back to HTTP method + path).
 */
export interface RouteSchema {
  /** Class name of the controller declaring the route. */
  controllerName: string;
  /** Handler method name on the controller. */
  controllerMethod?: string;
  /** HTTP verb (uppercase). */
  httpMethod?: string;
  /** Un-prefixed route path (controller base + route path). */
  routePath?: string;
  /** Schema/DTO display name, when derivable (e.g. a class-validator class). */
  bodyDto?: string;
  /** Example JSON body derived from the schema. */
  bodySample?: Record<string, unknown>;
  /** Full JSON Schema for the body. */
  bodySchema?: Record<string, unknown>;
}

/** A single runtime-discovered item (provider, interceptor, etc.). */
export interface RuntimeItem {
  /** Display name (typically the class constructor name). */
  name: string;
  /**
   * Optional priority — surfaced for interceptors so the dashboard can
   * mirror the execution order shown in the CLI.
   */
  priority?: number;
  /** Optional source — purely informational ("metadata", "registry", …). */
  source?: string;
}

/** A middleware entry from the runtime pipeline. */
export interface MiddlewarePipelineItem {
  /** Display name of the middleware function/class. */
  name: string;
  /** Category: parser, security, logging, session, static, error, validation, other. */
  category: string;
  /** Whether this is a built-in (preset) or custom (user-added) middleware. */
  type: "built-in" | "custom";
  /** Execution order (0-based). */
  order: number;
  /** Route path if scoped, or "Global" for global middleware. */
  path?: string;
}

/**
 * A controller- or route-scoped middleware binding harvested from
 * `ControllerMetadata.middleware` / `ControllerMethodMetadata.middleware`
 * Reflect metadata. Reported by the adapter once the HTTP server is
 * listening so the agent can draw "middleware → controller / route"
 * edges on the architecture map.
 *
 * The static source scanner can find most of these from the decorator
 * arguments; runtime data is the source of truth because it survives
 * dynamic registration patterns (e.g. classes assembled via composition).
 */
export interface MiddlewareBinding {
  /** Display name of the middleware (class / function / registered name). */
  middlewareName: string;
  /** Pipeline scope — see `MiddlewareScope`. Always `controller` or `route` here. */
  scope: "controller" | "route";
  /** Class name of the controller this middleware is attached to. */
  controllerName: string;
  /** HTTP method handler (when `scope === 'route'`). */
  controllerMethod?: string;
  /** HTTP verb (when `scope === 'route'`). */
  httpMethod?: string;
  /** Resolved route path including the controller base path. */
  routePath?: string;
}

/**
 * Middleware preset information surfaced on the Studio Status dashboard.
 * Populated by the adapter after `applyPreset()` resolves and passed to
 * the agent via `AgentConfig.middlewarePreset`.
 */
export interface MiddlewarePresetInfo {
  /** Name of the active preset (e.g. "api", "web", "production"). */
  name: string;
  /** Whether custom overrides were applied on top of the preset. */
  hasOverrides: boolean;
  /** Effective parse configuration. */
  parse?: {
    json?: { limit?: string };
    urlencoded?: { limit?: string; extended?: boolean };
    cookies?: boolean;
  };
  /** Effective security configuration. */
  security?: {
    tier?: string;
    helmet?: boolean;
    cors?: {
      origin?: boolean | string;
      credentials?: boolean;
      methods?: string[];
      allowedHeaders?: string[];
    };
    rateLimit?:
      | {
          windowMs?: number;
          max?: number;
        }
      | false;
  };
  /** Effective compression configuration. */
  compress?: {
    enabled: boolean;
    level?: number;
  };
  /** Effective logger configuration. */
  logger?: {
    enabled: boolean;
    implementation?: string;
  };
}

/** Default agent configuration */
export const defaultAgentConfig: AgentConfig = {
  mode: "development",
  installId: "",
  port: 3334,
  host: "127.0.0.1",
  allowedOrigins: [],
  redactSecrets: true,
  dbPath: ".studio/studio.db",
  enableRecording: true,
  maxRecordedExchanges: 1000,
  enableProfiling: true,
  traceSampleRate: 1.0,
  serviceName: "expressots-app",
};

/** WebSocket message types */
export type WSMessageType =
  | "routes"
  | "trace"
  | "request"
  | "response"
  | "metrics"
  | "error"
  | "replay_result"
  | "health"
  | "structure"
  | "exchanges"
  | "exchange"
  | "stats"
  | "endpoint_stats"
  | "cleared"
  | "runtime"
  | "security"
  | "fix_progress"
  | "fix_result"
  | "database"
  | "database_table"
  | "openapi"
  | "openapi_drift"
  | "coverage"
  | "coverage_source"
  | "coverage_run_progress"
  | "coverage_run_result"
  | "coverage_tests"
  | "api_response";

/** WebSocket message structure */
export interface WSMessage<T = unknown> {
  type: WSMessageType;
  timestamp: number;
  data: T;
}

/** A single field within an in-memory database entity. */
export interface DatabaseFieldSchema {
  name: string;
  isPrimaryKey: boolean;
  isUnique: boolean;
  isIndexed: boolean;
  isNullable: boolean;
  autoGenerate?: string;
}

/** A relation between two in-memory database entities. */
export interface DatabaseRelationSchema {
  field: string;
  type: "hasOne" | "hasMany" | "belongsTo" | "manyToMany";
  target: string;
  foreignKey?: string;
  through?: string;
}

/** Schema for a single in-memory database entity / table. */
export interface DatabaseEntitySchema {
  name: string;
  timestamps: boolean;
  softDelete: boolean;
  fields: DatabaseFieldSchema[];
  relations: DatabaseRelationSchema[];
  recordCount: number;
  indexes: Array<{ field: string; size: number; unique: boolean }>;
  memoryEstimate: number;
}

/**
 * Full in-memory database snapshot sent to the Studio UI.
 * `available` is false when no `InMemoryDBProvider` is registered.
 */
export interface DatabaseSnapshot {
  available: boolean;
  tableCount: number;
  totalRecords: number;
  entities: DatabaseEntitySchema[];
  timestamp: string;
}

/** A page of rows from a single in-memory database table. */
export interface DatabaseTableData {
  table: string;
  rows: Array<Record<string, unknown>>;
  total: number;
  offset: number;
  limit: number;
}

/** Application metrics */
export interface AppMetrics {
  uptime: number;
  requestCount: number;
  errorCount: number;
  avgResponseTime: number;
  p50ResponseTime: number;
  p95ResponseTime: number;
  p99ResponseTime: number;
  memoryUsage: NodeJS.MemoryUsage;
  activeConnections: number;
}

/** Endpoint statistics */
export interface EndpointStats {
  path: string;
  method: HttpMethod;
  requestCount: number;
  errorCount: number;
  avgDuration: number;
  minDuration: number;
  maxDuration: number;
  p50Duration: number;
  p95Duration: number;
  p99Duration: number;
  lastRequestTime: number;
  /** Internal: durations array for percentile calculation (not sent to UI) */
  durations?: number[];
}

/** Dependency information for architecture map */
export interface DependencyInfo {
  source: string;
  target: string;
  type: "controller" | "service" | "provider" | "middleware" | "repository";
}

/** Controller metadata */
export interface ControllerInfo {
  name: string;
  filePath: string;
  routes: RouteInfo[];
  dependencies: string[];
}

/** Service metadata */
export interface ServiceInfo {
  name: string;
  filePath: string;
  dependencies: string[];
  methods: string[];
}

/**
 * How a middleware participates in the HTTP pipeline.
 *
 *   - `global`     — added in `app.ts` via `Middleware.add()` / preset.
 *                    Runs for every request that reaches the app.
 *   - `controller` — passed to `@controller(path, ...mw)`. Runs for every
 *                    route the controller exposes.
 *   - `route`      — passed to a route decorator like `@Get(path, ...mw)`.
 *                    Runs only for that specific route.
 *
 * Middleware that we discovered statically but cannot tie to a binding
 * yet defaults to `unknown` and is rendered without an edge.
 */
export type MiddlewareScope = "global" | "controller" | "route" | "unknown";

/**
 * Middleware metadata — a first-class node type in the architecture
 * map, distinct from services and providers.
 *
 * Middleware participates in the HTTP pipeline rather than the DI
 * injection graph: nothing `@inject`s it, so the orphan heuristic that
 * works for services would falsely flag every middleware. The map
 * therefore needs the explicit `scope` to position the node and draw
 * the right edge style (dashed for global, solid for scoped).
 */
export interface MiddlewareInfo {
  name: string;
  filePath: string;
  dependencies: string[];
  methods: string[];
  /**
   * Pipeline scope. May be `unknown` for the brief window between the
   * static scan and the adapter's runtime report — the agent's merge
   * step upgrades it once Reflect metadata is available.
   */
  scope: MiddlewareScope;
}

/**
 * A `CreateModule(...)` grouping discovered in the host source.
 *
 * Modules are first-class organisational units in ExpressoTS — the
 * Architecture Map renders one bounded box per module so that a 50-
 * controller app reads as a small set of feature areas rather than a
 * flat soup. Anonymous inline modules (e.g. the root one passed to
 * `configContainer([CreateModule([...])])`) are not in `modules`, which
 * holds the named ones the map draws a box for. They are reported apart,
 * in `inlineModules`, so that a project that only has inline modules is
 * not described as having none.
 */
export interface ModuleInfo {
  /** Variable name the module is exported under (e.g. "UserModule"). */
  name: string;
  /** File where the `CreateModule(...)` declaration was found. */
  filePath: string;
  /**
   * Class names listed in the module array, recursively expanded
   * through nested module references. So `RootModule = CreateModule(
   * [AppController, UserModule])` resolves to
   * `["AppController", "UserCreateController"]`.
   */
  members: string[];
  /** Line of the `CreateModule(` call, counted from 1. */
  line?: number;
  /** True for a module that has no name of its own. */
  inline?: boolean;
}

/**
 * Middleware an application sets up by calling its middleware service:
 * `this.Middleware.applyPreset("api")`, `this.Middleware.parse()`,
 * `this.Middleware.setErrorHandler(...)`.
 *
 * These are calls, not classes, so they are not nodes of the
 * Architecture Map and are kept out of `middleware`. They are read from
 * the source as written: a preset is reported by its name, not by what
 * the framework registers for it.
 */
export interface ConfiguredMiddlewareInfo {
  /** What is set up: "preset api", "parse", "errorHandler", or the name of what is added. */
  name: string;
  /** The call as it is written, on one line. */
  call: string;
  filePath: string;
  /** Line of the call, counted from 1. */
  line: number;
  /**
   * `global` for what runs for every request. `registered` for a
   * middleware given a name with `register()`, which routes pick by
   * that name. `path` for one mounted under a path, `app.use("/admin", ...)`.
   */
  scope: "global" | "registered" | "path";
}

/** Application structure for architecture visualization */
export interface AppStructure {
  controllers: ControllerInfo[];
  services: ServiceInfo[];
  providers: ServiceInfo[];
  /**
   * Middleware nodes. Promoted from a flat name list to rich
   * `MiddlewareInfo` records so the Architecture Map can render them as
   * a distinct node type with scope-aware edges. Pre-existing consumers
   * that only need the count can still read `middleware.length`.
   */
  middleware: MiddlewareInfo[];
  dependencies: DependencyInfo[];
  /** Discovered `CreateModule(...)` groupings — empty when the project is module-less. */
  modules: ModuleInfo[];
  /**
   * Modules with no name of their own, such as the one written inside
   * `configContainer([CreateModule([...])])`. Kept apart from `modules`
   * so the Architecture Map, which draws a box per named module, is not
   * changed by them.
   */
  inlineModules?: ModuleInfo[];
  /** What the application sets up through its middleware service. */
  configuredMiddleware?: ConfiguredMiddlewareInfo[];
  /**
   * Where the project builds an application with `micro()` or
   * `createMicroAPI()`. Such an application registers its routes and
   * middleware by calling functions (`app.get(...)`, `app.use(...)`),
   * not with decorators.
   */
  functionApps?: FunctionAppInfo[];
  /**
   * The routes those applications register, read from the calls. Kept
   * apart from the controllers' routes: they have no controller, and
   * what Studio draws and lists from the scan is the controllers'.
   */
  functionRoutes?: FunctionRouteInfo[];
  /** Route registrations that were found and could not be read. */
  unreadFunctionRoutes?: UnreadFunctionRouteInfo[];
}

/** A call that builds an application whose routes are registered by function calls. */
export interface FunctionAppInfo {
  /** The function called: `micro` or `createMicroAPI`. */
  factory: string;
  filePath: string;
  /** Line of the call, counted from 1. */
  line: number;
}

/**
 * Runtime information about the host application + the agent itself.
 *
 * Surfaced on the Studio "Status" page so users get a browser-side view
 * of the same information the CLI prints in its boot banner — but live
 * and refreshable, instead of frozen at startup.
 */
export interface RuntimeInfo {
  /** Service name passed to the agent (e.g. "expressots-app"). */
  serviceName: string;
  /** Process id of the host app (the agent runs in-process). */
  pid: number;
  /** Node.js version, e.g. "v22.15.1". */
  nodeVersion: string;
  /** Platform string, e.g. "win32" / "linux" / "darwin". */
  platform: NodeJS.Platform;
  /** CPU architecture, e.g. "x64" / "arm64". */
  arch: string;
  /** NODE_ENV. Unset, it is "production" for v5 and micro, "development" for v4. */
  env: string;
  /** Port the WebSocket agent itself is listening on. */
  agentPort: number;
  /**
   * Application HTTP port (best-effort). The agent doesn't bind the user's
   * server, so this is provided via config and may be undefined.
   */
  appPort?: number;
  /** App base URL, e.g. "http://localhost:3000" — also best-effort. */
  appUrl?: string;
  /**
   * Global path prefix for the app, e.g. "/" or "/api/v1". Best-effort
   * because we can only know it when the host passes it via config.
   */
  globalPrefix?: string;
  /** Wall-clock timestamp of when the agent started (ms since epoch). */
  startedAt: number;
  /** How long the host has been up (ms). */
  uptimeMs: number;
  /** How long the host took to boot (ms), if the user app reports it. */
  startupMs?: number;
  /** Versions of the framework and adapter, when discoverable. */
  versions: {
    agent: string;
    core?: string;
    adapterExpress?: string;
  };
  /** Counts derived from the latest scan, for the dashboard. */
  counts: {
    controllers: number;
    services: number;
    providers: number;
    routes: number;
    middleware: number;
    interceptors?: number;
  };
  /**
   * Itemised runtime lists. Powers the Status page drill-down for items
   * the static file scanner can't see (framework providers, container-
   * resolved interceptors). When omitted, the UI falls back to the
   * static `AppStructure` lists.
   */
  runtimeItems?: RuntimeItems;
  /** Whether request/response recording is currently enabled. */
  recordingEnabled: boolean;
  /**
   * Active middleware preset and effective configuration. Reported by the
   * adapter after `applyPreset()` runs so Studio can display what's active.
   */
  middlewarePreset?: MiddlewarePresetInfo;
}

// ────────────────────────────────────────────────────────────────────────
// Security — supply-chain + runtime posture
// ────────────────────────────────────────────────────────────────────────

/**
 * Severity classes used across both supply-chain (CVE) and runtime
 * posture findings. Mirrors the npm-audit / OSV / CVSS vocabulary, plus
 * an `INFO` bucket for advisory-grade hints (e.g. heuristic secret
 * detections) that aren't strictly vulnerabilities.
 */
export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";

/**
 * How likely is it that the vulnerable code is actually executed in the
 * running app? Computed from imports in `src/`, the DI/route graph, and
 * recorded HTTP exchanges. Drives risk-weighted prioritisation: a
 * `confirmed` MEDIUM finding usually deserves attention before an
 * `unreachable` CRITICAL one.
 */
export type Reachability = "confirmed" | "likely" | "unreachable" | "unknown";

/** Why a finding got the reachability label it did, plus the evidence trail. */
export interface ReachabilityInfo {
  level: Reachability;
  /** Files under `src/` that import (or `require`) the vulnerable package. */
  importedBy: string[];
  /**
   * Routes whose controller (or transitively a service it depends on)
   * imports the vulnerable package. Drives the "exercised X times in
   * the last Y exchanges" chip in the UI.
   */
  routes: { method: string; path: string }[];
  /** How many recorded exchanges hit one of `routes`. */
  runtimeHits: number;
  /** Short human reason — feeds the tooltip on the reachability chip. */
  reason: string;
}

/**
 * Concrete, runnable remediation for a finding. The agent computes this
 * server-side so the UI never has to assemble shell commands. Two flavours:
 *
 *   - `install`  → `npm install <pkg>@<ver>` (direct dep, exact target).
 *   - `audit-fix` → `npm audit fix` (npm can resolve a non-major upgrade).
 *   - `audit-fix-force` → `npm audit fix --force` (semver-major; warn).
 *   - `override` → user has to edit `package.json` `overrides` themselves.
 *   - `none` → no upstream fix exists yet; advisory-only.
 */
export interface FixSpec {
  kind: "install" | "audit-fix" | "audit-fix-force" | "override" | "none";
  /** Verbatim command the agent will run if "Apply fix" is clicked. */
  command: string;
  /** True when the upgrade crosses a semver-major boundary on the root. */
  breaking: boolean;
  /** Short button label, e.g. "Upgrade lodash 4.17.10 → 4.17.21". */
  label: string;
  /** Optional human note (e.g. "requires `npm audit fix --force`"). */
  note?: string;
}

/**
 * For transitive vulnerabilities, the *real* package the user needs to
 * upgrade to fix the issue. npm audit's stock output buries this — we
 * reconstruct it from the lockfile so the UI can show
 * "Vulnerable lodash@4.17.10 reached via express-session → fix by
 *  upgrading express-session 1.17.0 → 1.17.3".
 */
export interface RootCause {
  /** Top-level package (direct dep) the user actually owns. */
  rootPackage: string;
  /** Version currently installed for the root. */
  rootInstalledVersion: string;
  /** Shortest path through node_modules from root → vulnerable pkg. */
  chain: string[];
  /** True when the vulnerable package *is* the root (direct dep). */
  isDirect: boolean;
  /**
   * Optional version of the root that ships a fixed transitive. Set when
   * npm audit / OSV can tell us; absent means user has to bump manually
   * or wait for upstream.
   */
  rootFixedVersion?: string;
}

/**
 * A single supply-chain vulnerability finding. Produced by reconciling
 * `npm audit --json` output with the OSV.dev advisory database — the
 * agent dedupes by `id` (CVE / GHSA) across both sources, then enriches
 * each finding with a concrete `fix`, the transitive `rootCause`, and a
 * runtime `reachability` assessment.
 */
export interface DependencyFinding {
  /** Canonical advisory id (CVE-… or GHSA-…). Stable across rescans. */
  id: string;
  /** npm package name. */
  package: string;
  /** Version currently installed in the host's lockfile. */
  installedVersion: string;
  /** Minimum version that includes the fix, when known. */
  fixedVersion?: string;
  severity: Severity;
  /** CVSS v3.x base score, when published. */
  cvss?: number;
  title: string;
  summary: string;
  /** External links (advisory pages, blog posts, commits). */
  references: string[];
  /**
   * Transitive resolution chain from a root dependency to the vulnerable
   * package. First entry is the root, last entry is the vulnerable
   * package itself. Empty when the agent can't resolve a path.
   */
  path: string[];
  /**
   * Concrete remediation. Always populated, even if `kind: 'none'` — UI
   * can branch on `kind` instead of doing existence checks.
   */
  fix?: FixSpec;
  /**
   * Root-cause analysis for transitive vulnerabilities. Absent when the
   * finding *is* a direct dependency (in which case `fix` already targets
   * the right package).
   */
  rootCause?: RootCause;
  /** Runtime reachability assessment. Studio's unique contribution. */
  reachability?: ReachabilityInfo;
}

/**
 * A grouping of findings that all share a single fix command.
 *
 * Most real-world `npm audit` reports list one upgrade resolving many
 * advisories (a single lodash bump kills four CVEs). Grouping flips the
 * UI from "look at every advisory" to "make this one change to fix N
 * issues" — same data, dramatically less noise.
 */
export interface FixGroup {
  /** Stable id (hash of package@version + finding ids). */
  id: string;
  /** Package being upgraded (typically a direct dep / root cause). */
  package: string;
  /** Current installed version of that package. */
  fromVersion: string;
  /** Target version that fixes every finding in this group. */
  toVersion: string;
  /** True when this is a semver-major upgrade. */
  breaking: boolean;
  /** Top severity across the findings in the group. */
  severity: Severity;
  /** IDs of every finding this group resolves (look up in `dependencies`). */
  findingIds: string[];
  /** The actual fix command — same shape as `DependencyFinding.fix`. */
  fix: FixSpec;
  /** "confirmed" if any member finding is confirmed-reachable. */
  reachability?: Reachability;
}

/**
 * Where a posture finding came from. Each kind gives the UI just enough
 * context to deep-link the user to the offending route / exchange / log
 * / file so they can fix the issue without leaving Studio.
 */
export type PostureEvidence =
  | { kind: "exchange"; exchangeId: string }
  | { kind: "route"; method: string; path: string }
  | { kind: "log"; logIndex: number }
  | { kind: "file"; filePath: string; lineNumber?: number };

/**
 * A runtime posture finding — a check that the posture analyzer
 * performed over the agent's in-memory exchanges/routes/structure/logs
 * and flagged as risky.
 *
 * Distinct from `DependencyFinding` (which is supply-chain only). The
 * runtime posture is Studio's unique contribution: Snyk-style scanners
 * never see the running app.
 */
export interface PostureFinding {
  /** Stable hash so the UI can dedupe across re-runs of the analyzer. */
  id: string;
  /**
   * Slug identifying the check that produced this finding
   * (e.g. `missing-csp`, `permissive-cors`, `verbose-error`).
   */
  rule: string;
  /** OWASP API Security Top 10 category (e.g. `API1:2023`), when applicable. */
  owasp?: string;
  severity: Severity;
  /** Short, user-facing one-liner. */
  title: string;
  /** Longer explanation — used as the body of the finding card. */
  description: string;
  /** Where to look to verify the finding (deep-link target). */
  evidence: PostureEvidence;
  /** Suggested remediation, when we can be concrete. */
  fixHint?: string;
}

/**
 * The whole security view, debounced and broadcast as one envelope so
 * the UI can render with a single state transition. Includes both
 * supply-chain CVEs and runtime posture findings, plus an aggregate
 * letter grade and a `scanState` describing the current scan lifecycle.
 */
export interface SecurityReport {
  /** When the agent finished assembling this report (ms epoch). */
  generatedAt: number;
  /** Aggregate posture score. F = critical issues; A = no findings. */
  score: "A" | "B" | "C" | "D" | "F";
  /** Counts by severity across both dependencies and posture. */
  counts: Record<Severity, number>;
  dependencies: DependencyFinding[];
  posture: PostureFinding[];
  /**
   * Findings grouped by their shared fix command. A single upgrade can
   * resolve many advisories — surfacing those groups lets users act on
   * the *change*, not on every individual CVE.
   */
  fixGroups: FixGroup[];
  /**
   * Lifecycle of the on-demand scan. Use this to drive UI affordances
   * (spinner, error banner) instead of inferring from finding counts.
   */
  scanState: {
    audit: "idle" | "running" | "error";
    /** When the posture analyzer last produced findings. 0 = never. */
    postureLastRunAt: number;
    /** Short reason when `audit === 'error'`. Surfaced to the user. */
    auditError?: string;
    /**
     * True when the host project has no `package-lock.json`, so `npm
     * audit` is skipped entirely. The UI should show an empty state
     * with instructions, not "no vulnerabilities".
     */
    missingLockfile?: boolean;
    /**
     * Lifecycle of the currently-running "Apply fix" job, if any. The
     * agent streams `fix_progress` messages while this is `running`.
     */
    fix?: {
      state: "running" | "success" | "error";
      /** The `FixGroup.id` or `DependencyFinding.id` being applied. */
      targetId: string;
      /** Concrete command being executed. */
      command: string;
      /** Short error reason when `state === 'error'`. */
      error?: string;
    };
  };
}

// ────────────────────────────────────────────────────────────────────────
// Apply-fix workflow — WS payloads
// ────────────────────────────────────────────────────────────────────────

/**
 * Streaming line from an in-flight `apply_security_fix` job. The UI
 * appends these to a terminal-style transcript so users can watch
 * `npm install` progress live without leaving Studio.
 */
export interface FixProgressMessage {
  /** Matches the `FixGroup.id` / `DependencyFinding.id` that was clicked. */
  targetId: string;
  stream: "stdout" | "stderr";
  line: string;
  /** Wall-clock at which the agent observed this line. */
  timestamp: number;
}

/**
 * Final outcome of an `apply_security_fix` job. After this fires the
 * agent always re-runs `npm audit` + OSV; the resulting `security`
 * frame is the user's "did it actually work?" confirmation.
 */
export interface FixResultMessage {
  targetId: string;
  success: boolean;
  exitCode: number | null;
  durationMs: number;
  /** Final command that ran (echoed for the transcript footer). */
  command: string;
  /** Short message for the toast — "Upgrade succeeded" / "npm install failed". */
  summary: string;
  /** Captured stderr tail when `success === false` (truncated to 4 KB). */
  errorTail?: string;
}

// ────────────────────────────────────────────────────────────────────────
// Coverage — local, git-aware code coverage intelligence
// ────────────────────────────────────────────────────────────────────────

/**
 * A single coverage dimension: how many units (statements / branches /
 * functions / lines) are covered out of the total, plus the derived
 * percentage. `pct` is 100 when `total` is 0 (an empty file is fully
 * covered by convention — matches Istanbul's own summary behaviour).
 */
export interface CoverageMetric {
  covered: number;
  total: number;
  pct: number;
}

/** The four standard coverage dimensions for a file, folder, or project. */
export interface CoverageMetrics {
  statements: CoverageMetric;
  branches: CoverageMetric;
  functions: CoverageMetric;
  lines: CoverageMetric;
}

/** Per-file coverage, normalised from whatever artifact produced it. */
export interface FileCoverage {
  /** Absolute path on disk (as reported by the coverage artifact). */
  path: string;
  /** Path relative to the project root (`cwd`), POSIX separators. */
  relPath: string;
  metrics: CoverageMetrics;
  /**
   * Coverable line numbers that were hit at least once (1-based, sorted).
   * Together with `uncoveredLines` this is the full set of executable
   * lines — used for diff coverage and to tint the source viewer.
   */
  coveredLines: number[];
  /** Line numbers with zero hits (1-based, sorted ascending). */
  uncoveredLines: number[];
  /**
   * Line numbers where a branch is only partially taken (some paths hit,
   * some not). Drives the yellow "partial" gutter in the source viewer.
   */
  partialBranchLines: number[];
}

/**
 * A node in the coverage file-tree. Directories aggregate their
 * children's metrics; files carry the per-file metrics directly. Used
 * by the UI to render a collapsible, sortable coverage explorer.
 */
export interface CoverageTreeNode {
  /** Display name (basename of `path`). */
  name: string;
  /** Path relative to the project root (POSIX separators). */
  path: string;
  type: "dir" | "file";
  metrics: CoverageMetrics;
  children?: CoverageTreeNode[];
}

/** Diff coverage for a single changed file. */
export interface DiffFileCoverage {
  path: string;
  relPath: string;
  /** Lines added/modified in this file per the git diff (1-based). */
  changedLines: number[];
  /** Subset of `changedLines` that are covered. */
  coveredChanged: number[];
  /** Subset of `changedLines` that are NOT covered. */
  uncoveredChanged: number[];
  /** Coverage of changed lines only (0-100). 100 when no changed lines. */
  pct: number;
}

/**
 * Coverage restricted to the lines the user actually changed. This is
 * Studio's killer local feature: "of the lines you touched, which are
 * still uncovered?" computed against the working tree (uncommitted) or
 * a base ref, before anything is pushed.
 */
export interface DiffCoverage {
  /** Base of the comparison: a git ref, or `WORKING_TREE` for uncommitted. */
  base: string;
  changedLineCount: number;
  coveredLineCount: number;
  uncoveredLineCount: number;
  /** Overall diff-coverage percentage (0-100). 100 when nothing changed. */
  pct: number;
  files: DiffFileCoverage[];
  /** Set when git is unavailable / not a repo — UI shows guidance, not 0%. */
  unavailable?: boolean;
  /** Short human reason when `unavailable` is true. */
  reason?: string;
}

/** Which engine produced the coverage numbers, for explainability. */
export type CoverageProvider = "istanbul" | "v8" | "lcov" | "unknown";

/** A compact historical data point used for the trend sparkline. */
export interface CoverageHistoryPoint {
  at: number;
  lines: number;
  branches: number;
  statements: number;
  functions: number;
}

/**
 * The whole coverage view, assembled by the `CoverageEngine` and
 * broadcast as one `coverage` envelope. Mirrors the `SecurityReport`
 * shape: a single state transition drives the entire UI.
 */
export interface CoverageReport {
  /** When the agent finished assembling this report (ms epoch). */
  generatedAt: number;
  totals: CoverageMetrics;
  files: FileCoverage[];
  tree: CoverageTreeNode;
  /** Which engine produced the underlying artifact. */
  provider: CoverageProvider;
  /**
   * Diff coverage vs the working tree / a base ref. Optional — populated
   * once git analysis runs; absent on the very first parse.
   */
  diff?: DiffCoverage;
  /** Change in each metric's pct vs the previous run (signed). */
  delta?: Partial<Record<keyof CoverageMetrics, number>>;
  /** Configured pass/fail gates and whether this report meets them. */
  thresholds?: {
    lines?: number;
    branches?: number;
    functions?: number;
    statements?: number;
    passed?: boolean;
  };
  /** Compact per-run history for the trend sparkline (oldest → newest). */
  history?: CoverageHistoryPoint[];
  /** Lifecycle of the parse / run, mirroring `SecurityReport.scanState`. */
  scanState: {
    /** Where this report's data came from. */
    source: "watch" | "run";
    state: "idle" | "parsing" | "running" | "error";
    /** When coverage was last successfully parsed. 0 = never. */
    lastRunAt: number;
    /**
     * Primary runner used for the active-run button and labels. Honours
     * `CoverageConfig.runner`, else the first auto-detected runner.
     */
    runner?: string;
    /**
     * Every supported test runner detected in the project (priority
     * order). Lets the UI say "Detected vitest, jest, mocha" instead of
     * authoritatively claiming one when several are installed.
     */
    detectedRunners?: string[];
    /**
     * Best-effort command to produce coverage, surfaced in the empty
     * state. Prefers a configured command, then the project's own
     * coverage npm script, then the primary runner's example.
     */
    suggestedCommand?: string;
    /** Short reason when `state === 'error'`. */
    error?: string;
    /**
     * True when no coverage artifact was found. The UI should show an
     * empty state with instructions, not "0% coverage".
     */
    missingArtifact?: boolean;
    /** Path of the artifact that produced this report (for the footer). */
    artifactPath?: string;
  };
}

/**
 * Source of a single file, sent on demand so the UI can render an
 * annotated source viewer (covered / uncovered / partial gutters)
 * without bundling the project's files.
 */
export interface CoverageSource {
  relPath: string;
  /** File contents, or `null` when unreadable / out of bounds. */
  content: string | null;
  /** Echoed back so the UI can colour gutters without a second lookup. */
  uncoveredLines: number[];
  partialBranchLines: number[];
  error?: string;
}

/** Streaming line from an in-flight `run_coverage` job. */
export interface CoverageRunProgressMessage {
  stream: "stdout" | "stderr";
  line: string;
  timestamp: number;
}

/** Final outcome of a `run_coverage` job. */
export interface CoverageRunResultMessage {
  success: boolean;
  exitCode: number | null;
  durationMs: number;
  /** Command that ran (echoed for the transcript footer). */
  command: string;
  runner?: string;
  summary: string;
  errorTail?: string;
}

/** A single test case result, normalised across reporters. */
export interface TestCaseResult {
  name: string;
  suite?: string;
  status: "passed" | "failed" | "skipped";
  durationMs: number;
  message?: string;
  filePath?: string;
}

/** Aggregate test-run results — a stream distinct from coverage. */
export interface TestRunSummary {
  generatedAt: number;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  /** Failed cases first, then slowest — capped for transport. */
  cases: TestCaseResult[];
  source: "junit" | "tap" | "json" | "unknown";
  scanState: {
    state: "idle" | "parsing" | "error";
    lastRunAt: number;
    error?: string;
    missingArtifact?: boolean;
  };
}

/** A route registered by a call: `app.get("/users", listUsers)`. */
export interface FunctionRouteInfo {
  method: HttpMethod;
  /** The path as it is written in the call, without any prefix. */
  path: string;
  /**
   * The global prefix the application was built with, when the source
   * says so: `micro({ globalPrefix: "/api" })`.
   */
  prefix?: string;
  /** Which of the two ways of building such an application this is. */
  api: "micro" | "createMicroAPI";
  /** What the route is registered on, as written: `app`, `server.Route`. */
  app: string;
  /** The handler's name, or `(inline)` for a function written in the call. */
  handler: string;
  filePath: string;
  /** Line of the call, counted from 1. */
  line: number;
  /** Names of the middleware given in the call. */
  middleware: string[];
  /** The schema given to `validateBody()` in the call, when there is one. */
  body?: string;
}

/** A call that registers a route and that the scan could not turn into one. */
export interface UnreadFunctionRouteInfo {
  /** The call as written, on one line. */
  call: string;
  filePath: string;
  line: number;
}

/**
 * What the agent reads from an ExpressoTS v5 application's `describe()`.
 * Kept structural, so the agent needs no dependency on core.
 */
export interface AppDescriptionInput {
  version: number;
  modules: Array<{
    name: string;
    controllers: string[];
    providers: string[];
    imports: string[];
    source?: { file: string; line: number };
  }>;
  routes: Array<{
    method: string;
    path: string;
    controller: string;
    handler: string;
    guards?: string[];
    interceptors?: string[];
    public?: boolean;
    source?: { file: string; line: number };
  }>;
  providers: Array<{
    token: string;
    kind: "class" | "value" | "factory";
    scope: string;
    module: string;
  }>;
  edges: Array<{ from: string; to: string }>;
  middleware: string[];
  authenticator?: string;
  listeners?: Array<{ event: string; listener: string; priority: number }>;
}
