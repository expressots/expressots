import type { WSMessage, WSMessageType } from "../types";

/**
 * Why the agent did not do what `event` asked for, until a message of the
 * type `clearedBy` arrives: after a message, given what it was before.
 */
const errorAfter =
  (event: string, clearedBy: WSMessageType) =>
  (before: string | null, message: WSMessage): string | null => {
    if (message.type === clearedBy) return null;
    if (message.type !== "error") return before;
    const data = (message.data ?? {}) as Record<string, unknown>;
    return data.event === event && typeof data.error === "string"
      ? data.error
      : before;
  };

/** Why the last scan failed. New routes come from a scan that worked. */
export const scanErrorAfter = errorAfter("rescan", "routes");

/** Why recording could not be turned on. */
export const recordingErrorAfter = errorAfter(
  "set_recording",
  "recording_state",
);
