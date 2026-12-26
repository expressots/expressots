/**
 * The log format asked for through the environment.
 *
 * `EXPRESSOTS_LOG=json` makes the framework write one JSON object per
 * line in any environment, the format it uses by default in production.
 * `EXPRESSOTS_LOG=text` makes it write readable lines, in production too,
 * where the default is JSON: the banner, the start lines and the log.
 *
 * It is meant for whoever runs the process: a person piping output into
 * a tool, a CI job, a coding agent. Nothing in the project has to change.
 *
 * It wins over the logger's configuration, because it is the more recent
 * and more specific instruction: the configuration says what the project
 * usually wants, the variable says what this run wants.
 *
 * @returns `"json"` or `"text"` when asked for, otherwise `undefined`
 *   (no preference).
 * @public API
 */
export function logFormatFromEnv(): "json" | "text" | undefined {
  const asked = process.env.EXPRESSOTS_LOG?.trim().toLowerCase();
  return asked === "json" || asked === "text" ? asked : undefined;
}
