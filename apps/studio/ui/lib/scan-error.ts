import type { WSMessage } from "../types";

/**
 * Why the last scan that was asked for failed, or `null`: after a message of
 * the agent, given what it was before. New routes come from a scan that worked.
 */
export function scanErrorAfter(
  before: string | null,
  message: WSMessage,
): string | null {
  if (message.type === "routes") return null;
  if (message.type !== "error") return before;
  const { event, error } = (message.data ?? {}) as Record<string, unknown>;
  return event === "rescan" && typeof error === "string" ? error : before;
}
