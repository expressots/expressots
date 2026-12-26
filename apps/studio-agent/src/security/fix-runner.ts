/**
 * Spawn a fix command (`npm install pkg@ver`, `npm audit fix`, or
 * `npm audit fix --force`) in the host project's cwd and stream its
 * output back to the engine line-by-line.
 *
 * The runner is intentionally policy-free: it neither decides what
 * command to run (that's the fix-resolver's job) nor what to do with
 * the result (the engine triggers a rescan). It just owns the time
 * limit, buffer caps, and line splitting.
 *
 * **Safety constraints**
 *   - Only commands matching a small allow-list of fix kinds run. The
 *     command string from the WS message is never forwarded to the
 *     shell verbatim; the runner re-builds the argv from a vetted
 *     `kind` enum + optional `pkg@version` tuple. Name and version have
 *     to be what npm allows (`package-spec.ts`), on every system: on
 *     Windows the argv goes through a shell.
 *   - 10 min hard timeout. `npm install` over a slow network can easily
 *     take a few minutes; anything beyond that is a hung process.
 *   - 4 MB stdout / 256 KB stderr caps so a runaway can't OOM the agent.
 *   - It is not ended when the agent stops: npm cut short can leave
 *     `node_modules` or the lockfile half written. It finishes alone.
 */

import { runCommand } from "../run-command.js";
import { refusedPackageSpec } from "./package-spec.js";

/** Lifecycle states surfaced to the UI for the "fix in progress" banner. */
export type FixState = "running" | "success" | "error";

/** Caller-supplied identifier echoed in progress/result frames. */
export type FixTargetId = string;

/** The discrete kinds of fix invocations the runner will accept. */
export type FixCommandKind =
  | "install" // npm install <pkg>@<version>
  | "audit-fix" // npm audit fix
  | "audit-fix-force"; // npm audit fix --force

/** Parameters describing the fix command to spawn. */
export interface FixRunInput {
  /** Host project root the command runs in. */
  cwd: string;
  kind: FixCommandKind;
  /** Required for `kind: 'install'`. */
  package?: string;
  /** Required for `kind: 'install'`. */
  version?: string;
  /** Identifier echoed back via progress/result frames. */
  targetId: FixTargetId;
}

/** Final state of a completed (or failed) fix command. */
export interface FixRunResult {
  state: FixState;
  exitCode: number | null;
  command: string;
  durationMs: number;
  stdoutTail: string;
  stderrTail: string;
}

/** Callback invoked for each output line of an in-flight fix command. */
export type FixProgressHandler = (
  line: string,
  stream: "stdout" | "stderr",
) => void;

/** Hard cap for an in-flight fix command (10 min). */
const FIX_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_STDOUT_BYTES = 4 * 1024 * 1024;
const MAX_STDERR_BYTES = 256 * 1024;

/**
 * Build the argv for `kind`. Returns `null` for an invalid input so
 * callers can fail fast without spawning anything.
 */
export function buildFixArgs(
  input: FixRunInput,
): { cmd: string; args: string[]; pretty: string } | null {
  switch (input.kind) {
    case "install": {
      // What passes needs no quoting, in a shell or without one.
      if (refusedPackageSpec(input.package, input.version)) return null;
      const spec = `${input.package}@${input.version}`;
      return {
        cmd: "npm",
        args: ["install", spec],
        pretty: `npm install ${spec}`,
      };
    }
    case "audit-fix":
      return { cmd: "npm", args: ["audit", "fix"], pretty: "npm audit fix" };
    case "audit-fix-force":
      return {
        cmd: "npm",
        args: ["audit", "fix", "--force"],
        pretty: "npm audit fix --force",
      };
    default:
      return null;
  }
}

/** The project folders in which a fix runs. An agent before this one may have started it. */
const fixing = new Set<string>();

/** Whether a fix runs in the project folder, from this or an earlier agent. */
export function isFixRunning(cwd: string): boolean {
  return fixing.has(cwd);
}

/**
 * Spawn the fix command, stream line-by-line progress through
 * `onProgress`, and resolve with the captured tails once the child
 * exits or the timeout fires. Once `signal` aborts, there is no more
 * progress, and the command does not hold the application open.
 */
export async function runFix(
  input: FixRunInput,
  onProgress: FixProgressHandler,
  signal?: AbortSignal,
): Promise<FixRunResult> {
  const argv = buildFixArgs(input);
  if (!argv) {
    return {
      state: "error",
      exitCode: null,
      command: "",
      durationMs: 0,
      stdoutTail: "",
      stderrTail:
        (input.kind === "install" &&
          refusedPackageSpec(input.package, input.version)) ||
        "Unknown kind of fix command.",
    };
  }

  const started = Date.now();
  let stdoutBytes = 0;
  let stderrBytes = 0;
  let stdoutTail = "";
  let stderrTail = "";

  // Line buffer: hold partial lines across chunk boundaries so the UI
  // never sees a half-formed log entry. Flush on newline.
  let pendingOut = "";
  let pendingErr = "";

  fixing.add(input.cwd);
  const { code, error } = await runCommand({
    cmd: argv.cmd,
    args: argv.args,
    cwd: input.cwd,
    // npm on Windows is `npm.cmd`; the shell flag lets the OS resolve it.
    shell: process.platform === "win32",
    limitMs: FIX_TIMEOUT_MS,
    signal,
    finishes: true,
    onStdout: (chunk) => {
      stdoutBytes += chunk.length;
      const text = chunk.toString("utf-8");
      if (stdoutBytes <= MAX_STDOUT_BYTES) {
        stdoutTail += text;
        if (stdoutTail.length > MAX_STDOUT_BYTES) {
          stdoutTail = stdoutTail.slice(-MAX_STDOUT_BYTES);
        }
      }
      pendingOut += text;
      pendingOut = flushLines(pendingOut, (line) => onProgress(line, "stdout"));
    },
    onStderr: (chunk) => {
      stderrBytes += chunk.length;
      const text = chunk.toString("utf-8");
      if (stderrBytes <= MAX_STDERR_BYTES) {
        stderrTail += text;
        if (stderrTail.length > MAX_STDERR_BYTES) {
          stderrTail = stderrTail.slice(-MAX_STDERR_BYTES);
        }
      }
      pendingErr += text;
      pendingErr = flushLines(pendingErr, (line) => onProgress(line, "stderr"));
    },
  });
  fixing.delete(input.cwd);

  if (!signal?.aborted) {
    // Flush any trailing partial line.
    if (pendingOut.trim().length > 0) onProgress(pendingOut.trim(), "stdout");
    if (pendingErr.trim().length > 0) onProgress(pendingErr.trim(), "stderr");
  }
  return {
    // npm install exits 0 on success. npm audit fix exits 0 on full
    // remediation; non-zero when issues remain (which from the
    // user's POV may still be progress). We treat any non-zero exit
    // as `error` so the UI surfaces it, but the rescan that follows
    // will accurately show the new state.
    state: code === 0 ? "success" : "error",
    exitCode: code,
    command: argv.pretty,
    durationMs: Date.now() - started,
    stdoutTail,
    stderrTail: stderrTail || (error?.message ?? ""),
  };
}

/**
 * Split `buffer` on newlines, hand each complete line to `onLine`, and
 * return whatever partial line remains for next time.
 */
function flushLines(buffer: string, onLine: (line: string) => void): string {
  let start = 0;
  for (let i = 0; i < buffer.length; i++) {
    const ch = buffer.charCodeAt(i);
    if (ch !== 10 && ch !== 13) continue; // \n or \r
    const line = buffer.slice(start, i);
    if (line.length > 0) onLine(line);
    // Skip CRLF as a unit.
    if (ch === 13 && buffer.charCodeAt(i + 1) === 10) i++;
    start = i + 1;
  }
  return buffer.slice(start);
}
