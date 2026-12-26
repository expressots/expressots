import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scanErrorAfter } from "../lib/agent-error";
import type { WSMessage } from "../types";
import { Header } from "./Header";

const socket = vi.hoisted(() => ({ scanError: null as string | null }));
vi.mock("../contexts/socket-context", () => ({ useSocket: () => socket }));

const message = (type: string, data: unknown): WSMessage =>
  ({ type, timestamp: 1, data }) as WSMessage;
const failed = (event: string): WSMessage =>
  message("error", { event, success: false, error: "The scan failed." });

describe("Header", () => {
  beforeEach(() => {
    socket.scanError = null;
  });

  it("says that a scan failed, until one works", () => {
    expect(renderToStaticMarkup(<Header />)).not.toContain("alert");

    socket.scanError = scanErrorAfter(null, failed("rescan"));
    const html = renderToStaticMarkup(<Header />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("The scan failed.");

    expect(scanErrorAfter(socket.scanError, message("metrics", {}))).toBe(
      "The scan failed.",
    );
    expect(scanErrorAfter(socket.scanError, message("routes", []))).toBeNull();
  });

  it("does not take the failure of another message for one of a scan", () => {
    expect(scanErrorAfter(null, failed("get_stats"))).toBeNull();
    expect(scanErrorAfter(null, message("error", undefined))).toBeNull();
  });
});
