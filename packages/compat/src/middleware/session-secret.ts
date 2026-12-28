import { FrameworkError } from "@expressots/core-v5/diagnostics";
import type { SessionConfig } from "./middleware-config.js";

const isEmpty = (secret: unknown): boolean =>
  secret === undefined ||
  secret === null ||
  (typeof secret === "string" && secret.trim() === "");

/**
 * Refuse sessions whose cookies would be signed with nothing (EXP4023).
 *
 * @param config - What `session()` was given.
 * @internal
 */
export function refuseMissingSecret(config: SessionConfig): void {
  if (config.type !== "cookie" && config.type !== "store") return;

  const option =
    config.type === "cookie" && config.keys != null ? "keys" : "secret";
  const value: unknown = config[option];
  const secrets = Array.isArray(value) ? value : [value];
  const position = secrets.findIndex(isEmpty);
  if (secrets.length > 0 && position === -1) return;

  const what = !Array.isArray(value)
    ? `\`${option}\` is ${value === undefined || value === null ? "missing" : "empty"}`
    : secrets.length === 0
      ? `the list \`${option}\` is empty`
      : `entry ${position + 1} of the list \`${option}\` is empty`;

  throw new FrameworkError(
    `Sessions of the type "${config.type}" need a secret, and ${what}.`,
    "EXP4023",
    {
      requestedBy: "this.Middleware.session(), or a preset with session",
      why: "the secret signs the session cookie, which shows that the application made it. An environment variable that is not set gives undefined or an empty string.",
      fix: `set the variable that ${option} reads, such as SESSION_SECRET, to a long random value: node -p "crypto.randomBytes(32).toString('hex')". Leave an old secret that is no longer set out of the list.`,
    },
  );
}
