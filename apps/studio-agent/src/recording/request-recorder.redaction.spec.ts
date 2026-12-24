// The recorder scrubs credentials out of exchanges stored by a version that
// did not redact. Needs `node:sqlite` (Node >= 22.5); on older runtimes the
// recorder is disabled, so these tests have nothing to exercise and skip.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { RequestRecorder } from "./request-recorder.js";
import { REDACTED } from "../access/redaction.js";

describe("RequestRecorder.redactStoredCredentials", () => {
  let dir: string;
  let recorder: RequestRecorder;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-recorder-"));
    recorder = new RequestRecorder(path.join(dir, "studio.db"));
    await recorder.initialize();
  });

  afterEach(() => {
    recorder.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Store one exchange exactly as an unpatched agent would have. */
  function recordUnredacted(): string {
    const request = recorder.recordRequest(
      "POST",
      "/login",
      "/login",
      {
        authorization: "Bearer SECRET-TOKEN",
        "content-type": "application/json",
      },
      {},
      { user: "alice", password: "SECRET-PASSWORD" },
      { session: "SECRET-SESSION" },
    );
    recorder.recordResponse(
      request.id,
      200,
      "OK",
      {
        "set-cookie": "session=SECRET-SESSION; HttpOnly",
        "content-type": "application/json",
      },
      { user: { id: 1 }, access_token: "SECRET-JWT" },
    );
    return request.id;
  }

  it("replaces stored credentials and keeps the rest of the exchange", (ctx) => {
    if (!recorder.isAvailable()) return ctx.skip();
    const id = recordUnredacted();

    expect(recorder.redactStoredCredentials()).toBe(2);

    const exchange = recorder.getExchange(id);
    expect(exchange?.request.headers).toEqual({
      authorization: REDACTED,
      "content-type": "application/json",
    });
    expect(exchange?.request.cookies).toEqual({ session: REDACTED });
    expect(exchange?.request.body).toEqual({
      user: "alice",
      password: REDACTED,
    });
    expect(exchange?.response?.body).toEqual({
      user: { id: 1 },
      access_token: REDACTED,
    });
    expect(exchange?.response?.headers).toEqual({
      "set-cookie": REDACTED,
      "content-type": "application/json",
    });
  });

  it("replaces the credentials of stored queries, and those in stored traces", (ctx) => {
    if (!recorder.isAvailable()) return ctx.skip();
    const span = {
      traceId: "t1",
      spanId: "s1",
      name: "GET",
      kind: "SERVER" as const,
      startTime: 1,
      endTime: 2,
      duration: 1,
      status: "OK" as const,
      attributes: {
        "http.target": "/reset?token=SECRET-QUERY",
        "url.query": "token=SECRET-QUERY",
        "http.status_code": 200,
      },
      events: [],
    };
    const { id } = recorder.recordRequest(
      "GET",
      "/reset",
      "/reset?token=SECRET-QUERY&page=2",
      { referer: "http://app.test/reset?token=SECRET-QUERY" },
      { token: "SECRET-QUERY", page: "2" },
      undefined,
      undefined,
      "t1",
    );
    recorder.recordTrace("t1", {
      traceId: "t1",
      rootSpan: span,
      spans: [span],
      startTime: 1,
      endTime: 2,
      duration: 1,
    });

    expect(recorder.redactStoredCredentials()).toBe(2);
    expect(recorder.redactStoredCredentials()).toBe(0);

    const exchange = recorder.getExchange(id);
    expect(exchange?.request).toMatchObject({
      url: `/reset?token=${REDACTED}&page=2`,
      query: { token: REDACTED, page: "2" },
      headers: { referer: `http://app.test/reset?token=${REDACTED}` },
    });
    expect(exchange?.trace?.spans[0].attributes).toEqual({
      "http.target": "/reset",
      "http.status_code": 200,
    });
    expect(JSON.stringify(exchange)).not.toContain("SECRET-");
  });

  it("replaces the credentials of stored forms", (ctx) => {
    if (!recorder.isAvailable()) return ctx.skip();
    const headers = { "content-type": "application/x-www-form-urlencoded" };
    const { id } = recorder.recordRequest(
      "POST",
      "/login",
      "/login",
      headers,
      {},
      "user=ada&password=SECRET-FORM",
    );
    recorder.recordResponse(id, 200, "OK", headers, "access_token=SECRET-FORM");

    expect(recorder.redactStoredCredentials()).toBe(2);
    expect(recorder.redactStoredCredentials()).toBe(0);

    const exchange = recorder.getExchange(id);
    expect(exchange?.request.body).toBe(`user=ada&password=${REDACTED}`);
    expect(exchange?.response?.body).toBe(`access_token=${REDACTED}`);
  });

  it("changes nothing on a second run", (ctx) => {
    if (!recorder.isAvailable()) return ctx.skip();
    recordUnredacted();
    recorder.redactStoredCredentials();

    expect(recorder.redactStoredCredentials()).toBe(0);
  });

  it.each([
    ["stored", () => undefined],
    ["deleted since", (id: string) => recorder.deleteExchange(id)],
    [
      "deleted since the previous rules",
      (id: string) => {
        recorder.deleteExchange(id);
        const { db } = recorder as unknown as {
          db: { exec(sql: string): void };
        };
        db.exec("PRAGMA user_version = 1");
      },
    ],
  ])("leaves no trace of credentials %s in the database files", (_, then) => {
    if (!recorder.isAvailable()) return;
    then(recordUnredacted());

    recorder.redactStoredCredentials();
    recorder.close();

    const onDisk = fs
      .readdirSync(dir)
      .map((file) => fs.readFileSync(path.join(dir, file)).toString("latin1"))
      .join("");
    expect(onDisk).not.toContain("SECRET-TOKEN");
    expect(onDisk).not.toContain("SECRET-SESSION");
    expect(onDisk).not.toContain("SECRET-PASSWORD");
    expect(onDisk).not.toContain("SECRET-JWT");
  });
});
