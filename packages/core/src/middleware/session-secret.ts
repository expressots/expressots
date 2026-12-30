import { startupWarning } from "../diagnostics/dev-warning.js";
import { FrameworkError } from "../diagnostics/framework-error.js";
import type { SessionConfig } from "./middleware-config.js";

const isEmpty = (secret: unknown): boolean =>
  secret === undefined ||
  secret === null ||
  (typeof secret === "string" && secret.trim() === "");

const NEW_SECRET = `node -p "crypto.randomBytes(32).toString('hex')"`;

const REQUESTED_BY = "this.Middleware.session(), or a preset with session";

/**
 * What signs a session of the type `cookie` or `store`, for its package: the
 * secrets, of which the first signs and every one is accepted, or the object
 * in `keys`, such as a Keygrip, as it is.
 *
 * Without one to sign with, the start is refused (EXP4023). An empty one
 * further on in a list is left out, and a warning at every start says so. The
 * type `store` starts without `secret`, with a warning: express-session then
 * signs with the secret of cookie-parser, or refuses each request.
 *
 * @param config - What `session()` was given.
 * @internal
 */
export function sessionSecrets(
  config: SessionConfig,
): Array<string> | object | undefined {
  const option =
    config.type === "cookie" && config.keys != null ? "keys" : "secret";
  const value: unknown = config[option];
  if (option === "keys" && typeof value === "object" && !Array.isArray(value)) {
    return value as object;
  }
  if (config.type === "store" && value === undefined) {
    startupWarning(
      "EXP4023",
      () => ({
        summary: 'Sessions of the type "store" have no `secret`.',
        details: {
          requestedBy: REQUESTED_BY,
          why: "express-session then signs with the secret of cookie-parser. Without that one too, it answers every request with an error.",
          fix: `set \`secret\` in session(), to a long random value: ${NEW_SECRET}. An application that signs with the secret of cookie-parser gives that one, which keeps its sessions.`,
        },
      }),
      "secret:missing",
    );
    return undefined;
  }
  const secrets: Array<unknown> = Array.isArray(value) ? value : [value];

  if (secrets.length === 0 || isEmpty(secrets[0])) {
    const what = !Array.isArray(value)
      ? `\`${option}\` is ${value === undefined || value === null ? "missing" : "empty"}`
      : secrets.length === 0
        ? `the list \`${option}\` is empty`
        : `entry 1 of the list \`${option}\` is empty`;

    throw new FrameworkError(
      `Sessions of the type "${config.type}" need a secret, and ${what}.`,
      "EXP4023",
      {
        requestedBy: REQUESTED_BY,
        why: "the secret signs the session cookie, which shows that the application made it. An environment variable that is not set gives undefined or an empty string.",
        fix: `set the variable that ${option} reads, such as SESSION_SECRET, to a long random value: ${NEW_SECRET}.`,
      },
    );
  }

  const usable = secrets.filter((secret) => !isEmpty(secret));
  if (usable.length < secrets.length) {
    const position = secrets.findIndex(isEmpty) + 1;
    startupWarning(
      "EXP4023",
      () => ({
        summary: `Entry ${position} of the list \`${option}\` of session() is empty, and is not used.`,
        details: {
          requestedBy: REQUESTED_BY,
          why: "an environment variable that is not set gives undefined or an empty string. The other secrets of the list are used.",
          fix: `set the variable that the entry reads, or leave an old secret that is no longer set out of \`${option}\`.`,
        },
      }),
      `${option}:${position}`,
    );
  }
  return usable as Array<string>;
}
