/**
 * Spawn a test runner with coverage enabled and stream its output back
 * line-by-line. Generic and policy-free: the caller supplies a vetted
 * argv (from `framework-adapters`), this owns the time limit, buffer
 * caps, and line splitting. Modelled on the security fix-runner.
 */

import { runCommand } from '../run-command.js';

/** Hard cap for a test run (10 min — slow suites + cold caches). */
const RUN_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_STDOUT_BYTES = 4 * 1024 * 1024;
const MAX_STDERR_BYTES = 512 * 1024;

/** Command specification for an active coverage run. */
export interface CoverageRunInput {
  cwd: string;
  cmd: string;
  args: string[];
  pretty: string;
  /**
   * Run through the OS shell. Used only for a developer-configured
   * custom command string (`coverage.command`); vetted adapters leave
   * this unset and only opt into a shell on Windows.
   */
  shell?: boolean;
}

/** Final state of a completed (or failed) coverage run. */
export interface CoverageRunResult {
  state: 'success' | 'error';
  exitCode: number | null;
  command: string;
  durationMs: number;
  stdoutTail: string;
  stderrTail: string;
}

/** Callback invoked for each output line of an in-flight coverage run. */
export type RunProgressHandler = (line: string, stream: 'stdout' | 'stderr') => void;

/**
 * Spawn the command, stream progress through `onProgress`, and resolve
 * once the child exits or the timeout fires. Never throws — spawn
 * failures resolve as `state: 'error'`. Once `signal` aborts, the run ends
 * with all it started, and resolves the same way.
 */
export async function runCoverageCommand(
  input: CoverageRunInput,
  onProgress: RunProgressHandler,
  signal?: AbortSignal,
): Promise<CoverageRunResult> {
  const started = Date.now();
  let stdoutBytes = 0;
  let stderrBytes = 0;
  let stdoutTail = '';
  let stderrTail = '';
  let pendingOut = '';
  let pendingErr = '';

  const { code, error } = await runCommand({
    cmd: input.cmd,
    args: input.args,
    cwd: input.cwd,
    // npx / node resolve differently on Windows; the shell flag lets
    // the OS find the right binary. Vetted adapters pass only
    // constant args; `input.shell` is set solely for a developer's
    // own configured command string.
    shell: input.shell ?? process.platform === 'win32',
    limitMs: RUN_TIMEOUT_MS,
    signal,
    onStdout: (chunk) => {
      stdoutBytes += chunk.length;
      const text = chunk.toString('utf-8');
      if (stdoutBytes <= MAX_STDOUT_BYTES) {
        stdoutTail += text;
        if (stdoutTail.length > MAX_STDOUT_BYTES) {
          stdoutTail = stdoutTail.slice(-MAX_STDOUT_BYTES);
        }
      }
      pendingOut += text;
      pendingOut = flushLines(pendingOut, (line) => onProgress(line, 'stdout'));
    },
    onStderr: (chunk) => {
      stderrBytes += chunk.length;
      const text = chunk.toString('utf-8');
      if (stderrBytes <= MAX_STDERR_BYTES) {
        stderrTail += text;
        if (stderrTail.length > MAX_STDERR_BYTES) {
          stderrTail = stderrTail.slice(-MAX_STDERR_BYTES);
        }
      }
      pendingErr += text;
      pendingErr = flushLines(pendingErr, (line) => onProgress(line, 'stderr'));
    },
  });

  if (!signal?.aborted) {
    if (pendingOut.trim().length > 0) onProgress(pendingOut.trim(), 'stdout');
    if (pendingErr.trim().length > 0) onProgress(pendingErr.trim(), 'stderr');
  }
  return {
    state: code === 0 ? 'success' : 'error',
    exitCode: code,
    command: input.pretty,
    durationMs: Date.now() - started,
    stdoutTail,
    stderrTail: stderrTail || (error?.message ?? ''),
  };
}

/** Split on newlines, emit complete lines, return the partial remainder. */
function flushLines(buffer: string, onLine: (line: string) => void): string {
  let start = 0;
  for (let i = 0; i < buffer.length; i++) {
    const ch = buffer.charCodeAt(i);
    if (ch !== 10 && ch !== 13) continue;
    const line = buffer.slice(start, i);
    if (line.length > 0) onLine(line);
    if (ch === 13 && buffer.charCodeAt(i + 1) === 10) i++;
    start = i + 1;
  }
  return buffer.slice(start);
}
