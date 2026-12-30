import type { WSMessage, WSMessageType } from "../types";

/**
 * Why the agent did not do what one of the `events` asked for, until a message of the
 * type `clearedBy` arrives: after a message, given what it was before.
 */
const errorAfter =
  (events: string[], clearedBy: WSMessageType) =>
  (before: string | null, message: WSMessage): string | null => {
    if (message.type === clearedBy) return null;
    if (message.type !== "error") return before;
    const data = (message.data ?? {}) as Record<string, unknown>;
    return events.includes(String(data.event)) &&
      typeof data.error === "string"
      ? data.error
      : before;
  };

/** Why the last scan failed. New routes come from a scan that worked. */
export const scanErrorAfter = errorAfter(["rescan"], "routes");

/** Why recording could not be turned on, or records nothing at present. */
export const recordingErrorAfter = errorAfter(
  ["set_recording", "recording"],
  "recording_state",
);
