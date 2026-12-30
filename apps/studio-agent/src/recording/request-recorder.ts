/**
 * Request/Response recorder for ExpressoTS Studio
 * Stores request/response pairs for replay functionality
 */

import * as fs from "fs";
import * as path from "path";
import { randomUUID } from "crypto";
import { ensureStudioDirIgnored } from "../access/studio-dir.js";
import {
  redactCookies,
  redactHeaders,
  redactQuery,
  redactTypedBody,
  redactUrl,
} from "../access/redaction.js";
import { keptTrace } from "../instrumentation/kept-attributes.js";
import type {
  BodyLeftOut,
  RecordedRequest,
  RecordedResponse,
  RecordedExchange,
  TraceInfo,
  HttpMethod,
} from "../types/index.js";

/**
 * Minimal structural types for the slice of `node:sqlite` we use. Declaring
 * them locally (instead of importing from `@types/node`) keeps the recorder
 * independent of the installed `@types/node` version and avoids a hard
 * module-resolution dependency on `node:sqlite` types at build time.
 */
interface SqliteStatement {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}
interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

interface SqliteCountRow {
  count: number;
}

interface SqliteAvgRow {
  avg: number | null;
}

interface SqlitePathCountRow {
  path: string;
  count: number;
}

interface SqliteMethodCountRow {
  method: string;
  count: number;
}

interface SqliteRequestRow {
  id: string;
  trace_id: string | null;
  timestamp: number;
  method: string;
  path: string;
  url: string;
  headers: string;
  query: string;
  body: string | null;
  cookies: string | null;
  body_left_out: string | null;
}

interface SqliteResponseRow {
  id: string;
  request_id: string;
  trace_id: string | null;
  timestamp: number;
  status_code: number;
  status_message: string;
  headers: string;
  body: string | null;
  duration: number;
  body_left_out: string | null;
}

interface SqliteTraceRow {
  trace_id: string;
  request_id: string | null;
  data: string;
  timestamp: number;
}

interface SqliteExchangeRow extends SqliteRequestRow {
  res_id: string | null;
  res_timestamp: number | null;
  status_code: number | null;
  status_message: string | null;
  res_headers: string | null;
  res_body: string | null;
  res_body_left_out: string | null;
  duration: number | null;
  trace_data: string | null;
}

/** The stored reason, when there is one. */
function leftOut(reason: string | null): { bodyLeftOut?: BodyLeftOut } {
  return reason ? { bodyLeftOut: reason as BodyLeftOut } : {};
}

interface NodeSqliteModule {
  DatabaseSync: new (path: string) => SqliteDatabase;
}

/**
 * Lazily load Node's built-in `node:sqlite` (added in Node 22.5, unflagged
 * since 22.13). Returns `null` when unavailable so the caller can disable
 * recording gracefully instead of crashing on older runtimes.
 *
 * On Node 22.x the module emits a one-time `ExperimentalWarning` at load
 * time. Because the agent runs inside the host app's process, we suppress
 * only that single warning for the duration of the import and restore the
 * original `process.emitWarning` immediately after, leaving every other
 * warning untouched. The warning is already gone on Node >=24.15.
 */
export async function loadNodeSqlite(): Promise<NodeSqliteModule | null> {
  const original = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...args: unknown[]) => {
    const name =
      typeof warning === "string"
        ? (args[0] as string | undefined)
        : warning?.name;
    const text = typeof warning === "string" ? warning : warning?.message;
    if (name === "ExperimentalWarning" && /SQLite/i.test(String(text))) {
      return;
    }
    return (original as (...a: unknown[]) => void)(warning, ...args);
  }) as typeof process.emitWarning;

  try {
    // Non-literal specifier so TypeScript treats this as a dynamic import
    // (`Promise<any>`) and does not require `node:sqlite` to be present in
    // the resolved `@types/node`.
    const specifier = "node:sqlite";
    const mod = (await import(specifier)) as NodeSqliteModule;
    return mod && typeof mod.DatabaseSync === "function" ? mod : null;
  } catch {
    return null;
  } finally {
    process.emitWarning = original;
  }
}

/**
 * Whether SQLite refused because another program has the database locked
 * (`SQLITE_BUSY`, `SQLITE_LOCKED`; the low byte of the extended codes).
 * It refuses at once: nothing here waits for a lock, on the request's time.
 */
export function isLocked(error: unknown): boolean {
  const { errcode } = (error ?? {}) as { errcode?: unknown };
  if (typeof errcode !== "number") return false;
  return [5, 6].includes(errcode & 0xff);
}

/** Why a Node without `node:sqlite` records nothing, and what helps. */
export const RECORDING_NEEDS_SQLITE =
  "Requests are recorded with the SQLite that is built into Node.js, and " +
  `the Node.js this application runs on (${process.version}) does not offer it. ` +
  "To record, start the application with Node.js 24 or later, or with 22.13 " +
  "or a later 22. The rest of Studio works without it.";

/**
 * The `user_version` of a database that was compacted under today's rules
 * for credentials. Raise it when the rules change, so that what an earlier
 * version has recorded and deleted since is compacted away once.
 */
const COMPACTED = 3;

/** The most requests recorded between two clean-ups. */
const CLEANUP_INTERVAL = 50;

/**
 * Persists request/response/trace exchanges to a local SQLite database
 * so the Studio UI can browse, search, and replay recorded traffic.
 *
 * Backed by Node's built-in `node:sqlite` (Node >= 22.13). On older
 * runtimes the recorder degrades gracefully: writes become no-ops and
 * reads return empty results, while the rest of Studio keeps working.
 * Storage is bounded; once the exchange count exceeds `maxExchanges`,
 * the oldest entries are deleted, in batches: up to 50 more, or 5 % of the
 * limit when that is less, are stored in between.
 *
 * Lifecycle: construct, `await initialize()`, check `isAvailable()`,
 * and `close()` on shutdown.
 */
export class RequestRecorder {
  private db: SqliteDatabase | null = null;
  private dbPath: string;
  private maxExchanges: number;
  private opening: Promise<void> | null = null;
  /** Requests still to come before the next {@link cleanup}. */
  private untilCleanup: number = 0;

  /**
   * Create a recorder.
   *
   * @param dbPath - Path to the SQLite database file. The parent
   *   directory is created on `initialize()`. Default: ".studio/studio.db".
   * @param maxExchanges - Maximum number of recorded requests to keep
   *   before the oldest are evicted, give or take a batch. Default: 1000.
   */
  constructor(
    dbPath: string = ".studio/studio.db",
    maxExchanges: number = 1000,
  ) {
    this.dbPath = dbPath;
    this.maxExchanges = maxExchanges;
  }

  /**
   * Whether the SQLite backend is available and ready. When `false`,
   * recording is a no-op and reads return empty results (e.g. on Node
   * 20, where `node:sqlite` does not exist).
   */
  isAvailable(): boolean {
    return this.db !== null;
  }

  /**
   * Open the database, once for all who call this at the same time. Without
   * `node:sqlite` the recorder stays disabled and the rest of Studio
   * continues to work.
   *
   * @throws When the database cannot be opened. It is closed then, and the
   *   next call tries again.
   */
  initialize(): Promise<void> {
    this.opening ??= this.open().catch((error: unknown) => {
      this.opening = null;
      try {
        this.close();
      } finally {
        this.db = null;
      }
      throw error;
    });
    return this.opening;
  }

  private async open(): Promise<void> {
    const sqlite = await loadNodeSqlite();
    if (!sqlite) {
      // An older Node, or a build without node:sqlite. Recording is optional;
      // every other Studio feature works without it.
      return;
    }

    // Ensure directory exists
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    ensureStudioDirIgnored(dir);

    this.db = new sqlite.DatabaseSync(this.dbPath);
    this.db.exec("PRAGMA journal_mode = WAL");
    // Without this every write waits for the disk, on the request's time.
    // With WAL the file stays sound; a power cut can lose the last writes.
    this.db.exec("PRAGMA synchronous = NORMAL");

    // Create tables
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS requests (
        id TEXT PRIMARY KEY,
        trace_id TEXT,
        timestamp INTEGER NOT NULL,
        method TEXT NOT NULL,
        path TEXT NOT NULL,
        url TEXT NOT NULL,
        headers TEXT NOT NULL,
        query TEXT NOT NULL,
        body TEXT,
        cookies TEXT,
        body_left_out TEXT
      );

      CREATE TABLE IF NOT EXISTS responses (
        id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL,
        trace_id TEXT,
        timestamp INTEGER NOT NULL,
        status_code INTEGER NOT NULL,
        status_message TEXT NOT NULL,
        headers TEXT NOT NULL,
        body TEXT,
        duration INTEGER NOT NULL,
        body_left_out TEXT,
        FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS traces (
        trace_id TEXT PRIMARY KEY,
        request_id TEXT,
        data TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_requests_timestamp ON requests(timestamp);
      CREATE INDEX IF NOT EXISTS idx_requests_trace_id ON requests(trace_id);
      CREATE INDEX IF NOT EXISTS idx_requests_path ON requests(path);
      CREATE INDEX IF NOT EXISTS idx_responses_request_id ON responses(request_id);
      -- A deleted request takes its trace along; without this, SQLite reads
      -- every stored trace to find it.
      CREATE INDEX IF NOT EXISTS idx_traces_request_id ON traces(request_id);
    `);
    this.addLeftOutColumn("requests");
    this.addLeftOutColumn("responses");
  }

  /**
   * Record an incoming HTTP request.
   *
   * @param method - HTTP method of the request.
   * @param path - Request path (without host), e.g. "/users/1".
   * @param url - Original URL as received by Express.
   * @param headers - Request headers.
   * @param query - Parsed query string parameters.
   * @param body - Parsed request body, when present.
   * @param cookies - Parsed cookies, when present.
   * @param traceId - OpenTelemetry trace id to correlate with spans.
   * @returns The recorded request, including its generated id. When the
   *   SQLite backend is unavailable, the record is returned in-memory
   *   without being persisted.
   */
  recordRequest(
    method: HttpMethod,
    path: string,
    url: string,
    headers: Record<string, string>,
    query: Record<string, string>,
    body?: unknown,
    cookies?: Record<string, string>,
    traceId?: string,
  ): RecordedRequest {
    const id = randomUUID();
    const timestamp = Date.now();

    const request: RecordedRequest = {
      id,
      traceId: traceId || "",
      timestamp,
      method,
      path,
      url,
      headers,
      query,
      body,
      cookies,
    };

    // Recording disabled / SQLite unavailable: return the in-memory record
    // without persisting so callers depending on the id still work.
    if (!this.db) return request;

    const stmt = this.db.prepare(`
      INSERT INTO requests (id, trace_id, timestamp, method, path, url, headers, query, body, cookies)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      traceId || null,
      timestamp,
      method,
      path,
      url,
      JSON.stringify(headers),
      JSON.stringify(query),
      body === undefined ? null : JSON.stringify(body),
      cookies ? JSON.stringify(cookies) : null,
    );

    if (this.untilCleanup > 0) this.untilCleanup--;
    else {
      try {
        this.cleanup();
      } catch {
        // The request is stored all the same. The next one tries again.
        this.untilCleanup = 0;
      }
    }

    return request;
  }

  /**
   * Record the response paired with a previously recorded request.
   *
   * @param requestId - Id returned by the matching `recordRequest()` call.
   * @param statusCode - HTTP status code.
   * @param statusMessage - HTTP status message.
   * @param headers - Response headers.
   * @param body - Parsed response body, when present.
   * @param duration - Request handling time in milliseconds.
   * @param traceId - OpenTelemetry trace id to correlate with spans.
   * @param bodyLeftOut - Why the body that was sent is not recorded.
   * @returns The recorded response, including its generated id. Returned
   *   in-memory without persisting when the SQLite backend is unavailable.
   */
  recordResponse(
    requestId: string,
    statusCode: number,
    statusMessage: string,
    headers: Record<string, string>,
    body?: unknown,
    duration?: number,
    traceId?: string,
    bodyLeftOut?: BodyLeftOut,
  ): RecordedResponse {
    const id = randomUUID();
    const timestamp = Date.now();

    const response: RecordedResponse = {
      id,
      requestId,
      traceId: traceId || "",
      timestamp,
      statusCode,
      statusMessage,
      headers,
      body,
      duration: duration || 0,
      ...(bodyLeftOut && { bodyLeftOut }),
    };

    if (!this.db) return response;

    const stmt = this.db.prepare(`
      INSERT INTO responses (id, request_id, trace_id, timestamp, status_code, status_message, headers, body, duration, body_left_out)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      requestId,
      traceId || null,
      timestamp,
      statusCode,
      statusMessage,
      JSON.stringify(headers),
      body === undefined ? null : JSON.stringify(body),
      duration || 0,
      bodyLeftOut ?? null,
    );

    return response;
  }

  /**
   * Record (or replace) the OpenTelemetry trace for a trace id. Nothing is
   * stored when its request is not, or is no longer: it would never be
   * shown, nor deleted.
   *
   * @param traceId - Trace id; an existing row with the same id is replaced.
   * @param trace - Complete trace (root span plus children).
   * @param requestId - Recorded request the trace belongs to, and is
   *   deleted with. Default: the request recorded with this trace id.
   */
  recordTrace(traceId: string, trace: TraceInfo, requestId?: string): void {
    if (!this.db) return;

    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO traces (trace_id, request_id, data, timestamp)
      SELECT ?, id, ?, ? FROM requests
      WHERE id = COALESCE(?, (SELECT id FROM requests WHERE trace_id = ?))
    `);

    stmt.run(
      traceId,
      JSON.stringify(trace),
      Date.now(),
      requestId || null,
      traceId,
    );
  }

  /**
   * Get a single recorded exchange by its request id.
   *
   * @param requestId - Id of the recorded request.
   * @returns The request with its response and trace (when recorded), or
   *   null when the id is unknown or the backend is unavailable. A
   *   placeholder response with status 0 is returned when no response
   *   was recorded for the request.
   */
  getExchange(requestId: string): RecordedExchange | null {
    if (!this.db) return null;

    const requestStmt = this.db.prepare("SELECT * FROM requests WHERE id = ?");
    const requestRow = requestStmt.get(requestId) as
      SqliteRequestRow | undefined;
    if (!requestRow) return null;

    const responseStmt = this.db.prepare(
      "SELECT * FROM responses WHERE request_id = ?",
    );
    const responseRow = responseStmt.get(requestId) as
      SqliteResponseRow | undefined;

    const traceStmt = this.db.prepare(
      "SELECT * FROM traces WHERE request_id = ? OR trace_id = ?",
    );
    const traceRow = traceStmt.get(requestId, requestRow.trace_id ?? "") as
      SqliteTraceRow | undefined;

    return {
      id: requestRow.id,
      request: {
        id: requestRow.id,
        traceId: requestRow.trace_id || "",
        timestamp: requestRow.timestamp,
        method: requestRow.method as HttpMethod,
        path: requestRow.path,
        url: requestRow.url,
        headers: JSON.parse(requestRow.headers),
        query: JSON.parse(requestRow.query),
        body: requestRow.body ? JSON.parse(requestRow.body) : undefined,
        cookies: requestRow.cookies
          ? JSON.parse(requestRow.cookies)
          : undefined,
        ...leftOut(requestRow.body_left_out),
      },
      response: responseRow
        ? {
            id: responseRow.id,
            requestId: responseRow.request_id,
            traceId: responseRow.trace_id || "",
            timestamp: responseRow.timestamp,
            statusCode: responseRow.status_code,
            statusMessage: responseRow.status_message,
            headers: JSON.parse(responseRow.headers),
            body: responseRow.body ? JSON.parse(responseRow.body) : undefined,
            duration: responseRow.duration,
            ...leftOut(responseRow.body_left_out),
          }
        : {
            id: "",
            requestId: requestRow.id,
            traceId: "",
            timestamp: 0,
            statusCode: 0,
            statusMessage: "No response recorded",
            headers: {},
            duration: 0,
          },
      trace: traceRow ? JSON.parse(traceRow.data) : undefined,
    };
  }

  /**
   * Get recorded exchanges ordered newest first.
   *
   * @param limit - Maximum number of exchanges to return. Default: 100.
   * @param offset - Number of exchanges to skip (for pagination). Default: 0.
   * @returns The matching exchanges, or an empty array when the backend
   *   is unavailable.
   */
  getRecentExchanges(
    limit: number = 100,
    offset: number = 0,
  ): RecordedExchange[] {
    if (!this.db) return [];

    const stmt = this.db.prepare(`
      SELECT r.*, 
             res.id as res_id, res.timestamp as res_timestamp, 
             res.status_code, res.status_message, 
             res.headers as res_headers, res.body as res_body, res.duration,
             res.body_left_out as res_body_left_out,
             t.data as trace_data
      FROM requests r
      LEFT JOIN responses res ON r.id = res.request_id
      LEFT JOIN traces t ON r.trace_id = t.trace_id
      ORDER BY r.timestamp DESC
      LIMIT ? OFFSET ?
    `);

    const rows = stmt.all(limit, offset) as SqliteExchangeRow[];

    return rows.map((row) => this.mapExchangeRow(row));
  }

  /**
   * Map a joined SQLite row to a recorded exchange, coalescing nullable
   * LEFT JOIN columns from responses/traces.
   */
  private mapExchangeRow(row: SqliteExchangeRow): RecordedExchange {
    return {
      id: row.id,
      request: {
        id: row.id,
        traceId: row.trace_id || "",
        timestamp: row.timestamp,
        method: row.method as HttpMethod,
        path: row.path,
        url: row.url,
        headers: JSON.parse(row.headers),
        query: JSON.parse(row.query),
        body: row.body ? JSON.parse(row.body) : undefined,
        cookies: row.cookies ? JSON.parse(row.cookies) : undefined,
        ...leftOut(row.body_left_out),
      },
      response: row.res_id
        ? {
            id: row.res_id,
            requestId: row.id,
            traceId: row.trace_id || "",
            timestamp: row.res_timestamp ?? 0,
            statusCode: row.status_code ?? 0,
            statusMessage: row.status_message ?? "",
            headers: JSON.parse(row.res_headers ?? "{}"),
            body: row.res_body ? JSON.parse(row.res_body) : undefined,
            duration: row.duration ?? 0,
            ...leftOut(row.res_body_left_out),
          }
        : {
            id: "",
            requestId: row.id,
            traceId: "",
            timestamp: 0,
            statusCode: 0,
            statusMessage: "No response recorded",
            headers: {},
            duration: 0,
          },
      trace: row.trace_data ? JSON.parse(row.trace_data) : undefined,
    };
  }

  /**
   * Search recorded exchanges by path substring, optionally filtered by
   * method.
   *
   * @param query - Substring matched against the recorded request path.
   * @param method - Optional HTTP method filter.
   * @param limit - Maximum number of results. Default: 100.
   * @returns Matching exchanges ordered newest first, or an empty array
   *   when the backend is unavailable.
   */
  searchExchanges(
    query: string,
    method?: HttpMethod,
    limit: number = 100,
  ): RecordedExchange[] {
    if (!this.db) return [];

    let sql = `
      SELECT r.*, 
             res.id as res_id, res.timestamp as res_timestamp, 
             res.status_code, res.status_message, 
             res.headers as res_headers, res.body as res_body, res.duration,
             res.body_left_out as res_body_left_out,
             t.data as trace_data
      FROM requests r
      LEFT JOIN responses res ON r.id = res.request_id
      LEFT JOIN traces t ON r.trace_id = t.trace_id
      WHERE r.path LIKE ?
    `;

    const params: Array<string | number> = [`%${query}%`];

    if (method) {
      sql += " AND r.method = ?";
      params.push(method);
    }

    sql += " ORDER BY r.timestamp DESC LIMIT ?";
    params.push(limit);

    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...params) as SqliteExchangeRow[];

    return rows.map((row) => this.mapExchangeRow(row));
  }

  /**
   * Get aggregate statistics over all recorded traffic.
   *
   * @returns Total request and error counts, average duration, and
   *   request counts grouped by path (top 20) and by method. All zeros
   *   and empty maps when the backend is unavailable.
   */
  getStats(): {
    totalRequests: number;
    totalErrors: number;
    avgDuration: number;
    requestsByPath: Record<string, number>;
    requestsByMethod: Record<string, number>;
  } {
    if (!this.db) {
      return {
        totalRequests: 0,
        totalErrors: 0,
        avgDuration: 0,
        requestsByPath: {},
        requestsByMethod: {},
      };
    }

    const totalStmt = this.db.prepare("SELECT COUNT(*) as count FROM requests");
    const totalRow = totalStmt.get() as SqliteCountRow;

    const errorStmt = this.db.prepare(
      "SELECT COUNT(*) as count FROM responses WHERE status_code >= 400",
    );
    const errorRow = errorStmt.get() as SqliteCountRow;

    const avgStmt = this.db.prepare(
      "SELECT AVG(duration) as avg FROM responses",
    );
    const avgRow = avgStmt.get() as SqliteAvgRow;

    const pathStmt = this.db.prepare(
      "SELECT path, COUNT(*) as count FROM requests GROUP BY path ORDER BY count DESC LIMIT 20",
    );
    const pathRows = pathStmt.all() as SqlitePathCountRow[];

    const methodStmt = this.db.prepare(
      "SELECT method, COUNT(*) as count FROM requests GROUP BY method",
    );
    const methodRows = methodStmt.all() as SqliteMethodCountRow[];

    const requestsByPath: Record<string, number> = {};
    for (const row of pathRows) {
      requestsByPath[row.path] = row.count;
    }

    const requestsByMethod: Record<string, number> = {};
    for (const row of methodRows) {
      requestsByMethod[row.method] = row.count;
    }

    return {
      totalRequests: totalRow.count,
      totalErrors: errorRow.count,
      avgDuration: avgRow.avg || 0,
      requestsByPath,
      requestsByMethod,
    };
  }

  /**
   * Delete a recorded exchange. Associated responses and traces are
   * removed via cascade.
   *
   * @param requestId - Id of the recorded request to delete.
   */
  deleteExchange(requestId: string): void {
    if (!this.db) return;

    const stmt = this.db.prepare("DELETE FROM requests WHERE id = ?");
    stmt.run(requestId);
  }

  /** Delete every recorded request, response, and trace. */
  clearAll(): void {
    if (!this.db) return;

    this.db.exec("DELETE FROM traces");
    this.db.exec("DELETE FROM responses");
    this.db.exec("DELETE FROM requests");
  }

  /**
   * Cleanup old entries if exceeding max. Up to {@link CLEANUP_INTERVAL}
   * requests, or a twentieth of the limit when that is less, are recorded
   * between two runs, so at most that many are stored beyond the limit.
   */
  private cleanup(): void {
    if (!this.db) return;
    this.untilCleanup = Math.min(
      CLEANUP_INTERVAL,
      Math.floor(this.maxExchanges / 20),
    );

    const countStmt = this.db.prepare("SELECT COUNT(*) as count FROM requests");
    const row = countStmt.get() as SqliteCountRow;

    if (row.count > this.maxExchanges) {
      const deleteCount = row.count - this.maxExchanges;
      const deleteStmt = this.db.prepare(`
        DELETE FROM requests WHERE id IN (
          SELECT id FROM requests ORDER BY timestamp ASC LIMIT ?
        )
      `);
      deleteStmt.run(deleteCount);
    }
  }

  /**
   * Set the body of a request that was recorded before its body was
   * known. The agent's middleware runs ahead of the application's body
   * parser, so the parsed body only exists once the request has been
   * handled.
   *
   * @param requestId - Id returned by the matching `recordRequest()` call.
   * @param body - Parsed request body.
   */
  updateRequestBody(requestId: string, body: unknown): void {
    if (!this.db) return;
    this.db
      .prepare("UPDATE requests SET body = ? WHERE id = ?")
      .run(body === undefined ? null : JSON.stringify(body), requestId);
  }

  /** Keep why the body of a recorded request is not recorded. */
  updateRequestLeftOut(requestId: string, reason: BodyLeftOut): void {
    this.db
      ?.prepare("UPDATE requests SET body_left_out = ? WHERE id = ?")
      .run(reason, requestId);
  }

  /** A database of an earlier version has no such column yet. */
  private addLeftOutColumn(table: "requests" | "responses"): void {
    const missing = (): boolean =>
      !(
        this.db!.prepare(`PRAGMA table_info(${table})`).all() as Array<{
          name: string;
        }>
      ).some(({ name }) => name === "body_left_out");
    if (!missing()) return;
    try {
      this.db!.exec(`ALTER TABLE ${table} ADD COLUMN body_left_out TEXT`);
    } catch (error) {
      // Another application with the same database may have been first.
      if (missing()) throw error;
    }
  }

  /**
   * Remove credentials from exchanges that are already stored.
   *
   * New exchanges are redacted before they reach the recorder; this
   * covers the ones written by a version that did not redact, or redacted
   * less. Values in headers, cookies, queries, JSON bodies and forms are replaced
   * in place, stored traces lose the attributes that are not kept any more,
   * then the database is compacted so the previous values do not linger in
   * the write-ahead log or in freed pages; that also happens once for a
   * database of an earlier version. Safe to call on every start: once everything is
   * redacted it changes nothing.
   *
   * @returns The number of request, response and trace rows rewritten.
   */
  redactStoredCredentials(): number {
    const db = this.db;
    if (!db) return 0;

    const parse = <T>(json: string | null | undefined): T | undefined => {
      if (!json) return undefined;
      try {
        return JSON.parse(json) as T;
      } catch {
        return undefined;
      }
    };

    let rewritten = 0;

    // A stored body is JSON text, a string when it was not JSON.
    const cleanBody = (
      json: string | null,
      headers: Record<string, unknown> | undefined,
    ): string | null => {
      const body = parse<unknown>(json);
      return body === undefined
        ? json
        : JSON.stringify(redactTypedBody(body, headers));
    };

    const requests = db
      .prepare("SELECT id, url, query, headers, cookies, body FROM requests")
      .all() as Array<{
      id: string;
      url: string;
      query: string;
      headers: string;
      cookies: string | null;
      body: string | null;
    }>;
    const updateRequest = db.prepare(
      "UPDATE requests SET url = ?, query = ?, headers = ?, cookies = ?, body = ? WHERE id = ?",
    );
    for (const row of requests) {
      const headers = parse<Record<string, unknown>>(row.headers);
      const cookies = parse<Record<string, string>>(row.cookies);
      const nextHeaders = headers
        ? JSON.stringify(redactHeaders(headers))
        : row.headers;
      const nextCookies = cookies
        ? JSON.stringify(redactCookies(cookies))
        : row.cookies;
      const nextBody = cleanBody(row.body, headers);
      const nextUrl = redactUrl(row.url);
      const query = parse<Record<string, unknown>>(row.query);
      const nextQuery = query ? JSON.stringify(redactQuery(query)) : row.query;
      if (
        nextUrl !== row.url ||
        nextQuery !== row.query ||
        nextHeaders !== row.headers ||
        nextCookies !== row.cookies ||
        nextBody !== row.body
      ) {
        updateRequest.run(
          nextUrl,
          nextQuery,
          nextHeaders,
          nextCookies,
          nextBody,
          row.id,
        );
        rewritten++;
      }
    }

    const responses = db
      .prepare("SELECT id, headers, body FROM responses")
      .all() as Array<{ id: string; headers: string; body: string | null }>;
    const updateResponse = db.prepare(
      "UPDATE responses SET headers = ?, body = ? WHERE id = ?",
    );
    for (const row of responses) {
      const headers = parse<Record<string, unknown>>(row.headers);
      const nextHeaders = headers
        ? JSON.stringify(redactHeaders(headers))
        : row.headers;
      const nextBody = cleanBody(row.body, headers);
      if (nextHeaders !== row.headers || nextBody !== row.body) {
        updateResponse.run(nextHeaders, nextBody, row.id);
        rewritten++;
      }
    }

    const traces = db
      .prepare("SELECT trace_id, data FROM traces")
      .all() as Array<Pick<SqliteTraceRow, "trace_id" | "data">>;
    const updateTrace = db.prepare(
      "UPDATE traces SET data = ? WHERE trace_id = ?",
    );
    for (const row of traces) {
      const trace = parse<TraceInfo>(row.data);
      const nextData = trace ? JSON.stringify(keptTrace(trace)) : row.data;
      if (nextData !== row.data) {
        updateTrace.run(nextData, row.trace_id);
        rewritten++;
      }
    }

    const { user_version: compacted } = db
      .prepare("PRAGMA user_version")
      .get() as { user_version: number };
    if (rewritten > 0 || compacted < COMPACTED) {
      try {
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
        db.exec("VACUUM");
        db.exec(`PRAGMA user_version = ${COMPACTED}`);
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch {
        // Compaction is best-effort; the rows themselves are already clean.
      }
    }

    return rewritten;
  }

  /**
   * Close the database connection. The recorder can be re-initialized
   * afterwards by calling `initialize()` again.
   */
  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.opening = null;
    }
  }
}
