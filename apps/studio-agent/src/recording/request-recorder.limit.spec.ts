// How many exchanges the recorder keeps, and that finding the old ones does
// not read the whole database. Needs `node:sqlite` (Node >= 22.5); on older
// runtimes the recorder is disabled and these tests skip.

import { describe, it, expect, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { RequestRecorder } from "./request-recorder.js";
import type { TraceInfo } from "../types/index.js";

interface Database {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...params: unknown[]): Array<{ detail: string }>;
  };
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function recorderOf(limit: number): Promise<RequestRecorder> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-recorder-"));
  const recorder = new RequestRecorder(path.join(dir, "studio.db"), limit);
  await recorder.initialize();
  cleanups.push(() => {
    recorder.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return recorder;
}

const databaseOf = (recorder: RequestRecorder): Database =>
  (recorder as unknown as { db: Database }).db;

const rows = (recorder: RequestRecorder, table: string): number =>
  databaseOf(recorder).prepare(`SELECT 1 FROM ${table}`).all().length;

function record(recorder: RequestRecorder, path: string): string {
  const request = recorder.recordRequest(
    "GET",
    path,
    path,
    {},
    {},
    undefined,
    undefined,
    `trace-${path}`,
  );
  recorder.recordResponse(request.id, 200, "OK", {});
  recorder.recordTrace(`trace-${path}`, {
    traceId: `trace-${path}`,
  } as TraceInfo);
  return request.id;
}

describe("RequestRecorder's limit", () => {
  it.each([
    [200, 10],
    [1000, 50],
    [2000, 50],
    [10, 0],
  ])(
    "keeps the newest %i, and at most %i more between two clean-ups",
    async (limit, more) => {
      const recorder = await recorderOf(limit);
      if (!recorder.isAvailable()) return;
      let most = 0;
      const total = limit + 2 * more + 7;
      // Filling up to the limit is one transaction, so that the time of this
      // test is not the disk's. Everything beyond is stored as in a real run.
      databaseOf(recorder).exec("BEGIN");
      for (let i = 0; i < total; i++) {
        if (i === limit) databaseOf(recorder).exec("COMMIT");
        record(recorder, `/${i}`);
        if (i >= limit) most = Math.max(most, rows(recorder, "requests"));
      }

      expect(most).toBe(limit + more);
      const stored = rows(recorder, "requests");
      expect(stored).toBeGreaterThanOrEqual(limit);
      expect(rows(recorder, "responses")).toBe(stored);
      expect(rows(recorder, "traces")).toBe(stored);
      const kept = recorder.getRecentExchanges(limit);
      expect(new Set(kept.map(({ request }) => request.path))).toEqual(
        new Set(
          Array.from({ length: limit }, (_, i) => `/${total - limit + i}`),
        ),
      );
    },
    30_000,
  );

  it("finds the response and the trace of a deleted request by an index", async () => {
    const recorder = await recorderOf(10);
    if (!recorder.isAvailable()) return;
    for (const table of ["responses", "traces"]) {
      const [plan] = databaseOf(recorder)
        .prepare(
          `EXPLAIN QUERY PLAN SELECT 1 FROM ${table} WHERE request_id = ?`,
        )
        .all("x");
      expect(plan.detail).toMatch(/^SEARCH .* INDEX/);
    }
  });

  it("does not store a trace whose request is gone", async () => {
    const recorder = await recorderOf(10);
    if (!recorder.isAvailable()) return;
    const id = record(recorder, "/kept");
    recorder.recordTrace("unknown", { traceId: "unknown" } as TraceInfo);
    recorder.recordTrace("gone", { traceId: "gone" } as TraceInfo, "gone");

    expect(rows(recorder, "traces")).toBe(1);
    expect(recorder.getExchange(id)?.trace?.traceId).toBe("trace-/kept");
  });
});
