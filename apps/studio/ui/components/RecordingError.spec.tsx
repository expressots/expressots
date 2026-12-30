import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { recordingErrorAfter, scanErrorAfter } from "../lib/agent-error";
import type { WSMessage } from "../types";
import { RecordingError } from "./RecordingError";

const socket = vi.hoisted(() => ({ recordingError: null as string | null }));
vi.mock("../contexts/socket-context", () => ({ useSocket: () => socket }));

const message = (type: string, data: unknown): WSMessage =>
  ({ type, timestamp: 1, data }) as WSMessage;

it("says why recording is refused, until the agent tells its state", () => {
  expect(renderToStaticMarkup(<RecordingError />)).toBe("");

  const refused = message("error", {
    event: "set_recording",
    success: false,
    error: "It needs Node.js 24.",
  });
  expect(scanErrorAfter(null, refused)).toBeNull();
  socket.recordingError = recordingErrorAfter(null, refused);
  const html = renderToStaticMarkup(<RecordingError />);
  expect(html).toContain('role="alert"');
  expect(html).toContain("It needs Node.js 24.");

  const { recordingError } = socket;
  expect(recordingErrorAfter(recordingError, message("routes", []))).toBe(
    "It needs Node.js 24.",
  );
  expect(
    recordingErrorAfter(
      recordingError,
      message("recording_state", { enabled: true }),
    ),
  ).toBeNull();
});

it("says why nothing is recorded, until it is again", () => {
  const locked = message("error", {
    event: "recording",
    success: false,
    error: "The database is locked.",
  });
  const error = recordingErrorAfter(null, locked);
  expect(error).toBe("The database is locked.");
  expect(
    recordingErrorAfter(error, message("recording_state", { enabled: true })),
  ).toBeNull();
});
