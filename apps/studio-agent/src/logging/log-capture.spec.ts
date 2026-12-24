// The agent cleans every captured line before it is kept or sent.

import { describe, it, expect, afterEach, vi } from "vitest";
import { redactText } from "../access/redaction.js";
import { LogCapture, type LogEntry } from "./log-capture.js";

let capture: LogCapture | undefined;
afterEach(() => {
  capture?.uninstall();
  vi.restoreAllMocks();
});

describe("LogCapture", () => {
  it("blanks the address in a line, not what the terminal shows", () => {
    const terminal = vi.spyOn(console, "info").mockReturnValue(undefined);
    const sent: LogEntry[] = [];
    capture = new LogCapture(10, redactText);
    capture.install();
    capture.onLog((entry) => sent.push(entry));

    console.info("GET \u001b[32m/reset?token=SECRET\u001b[0m", {
      url: "/reset?token=SECRET",
    });

    const message =
      "GET /reset?token=[REDACTED] { url: '/reset?token=[REDACTED]' }";
    expect(sent.map((entry) => entry.message)).toEqual([message]);
    expect(capture.getBuffer().map((entry) => entry.message)).toEqual([
      message,
    ]);
    expect(terminal.mock.calls[0][0]).toContain("token=SECRET");
  });
});
