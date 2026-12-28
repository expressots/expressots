// Time limits for the processes that the packages' tests start. Jest's own
// limit cannot end `spawnSync` or `execFileSync`, because they block its
// worker: a process that stays alive would hold up the whole run, and nothing
// would name the test. Here it fails that test, with what it had written.

import * as real from "node:child_process";

/** In milliseconds: far more than any of these processes takes on a slow machine. */
const LIMIT = 120_000;

const late = (
  what: string,
  limit: number,
  stdout: unknown,
  stderr: unknown,
): Error =>
  new Error(
    `Still running after ${limit / 1000} s, and killed: ${what.slice(0, 2000)}\n` +
      `Its stdout:\n${stdout ?? ""}\nIts stderr:\n${stderr ?? ""}`,
  );

/** Node's `spawnSync`, but a process that outlives `timeout` is an error. */
export const spawnSync = ((
  command: string,
  args: ReadonlyArray<string>,
  options: real.SpawnSyncOptions = {},
) => {
  const timeout = options.timeout ?? LIMIT;
  const result = real.spawnSync(command, args, {
    ...options,
    timeout,
    killSignal: "SIGKILL",
  });
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
    throw late(
      [command, ...args].join(" "),
      timeout,
      result.stdout,
      result.stderr,
    );
  return result;
}) as typeof real.spawnSync;

/** Node's `execFileSync`, with the same limit. */
export const execFileSync = ((
  file: string,
  args: ReadonlyArray<string>,
  options: real.ExecFileSyncOptions = {},
) => {
  const timeout = options.timeout ?? LIMIT;
  try {
    return real.execFileSync(file, args, {
      ...options,
      timeout,
      killSignal: "SIGKILL",
    });
  } catch (error) {
    const { code, stdout, stderr } = error as NodeJS.ErrnoException &
      Partial<real.SpawnSyncReturns<string | Buffer>>;
    if (code !== "ETIMEDOUT") throw error;
    throw late([file, ...args].join(" "), timeout, stdout, stderr);
  }
}) as typeof real.execFileSync;

/**
 * Wait for something a running process does, such as its end. When that takes
 * longer than `limit`, the process is killed, and this rejects.
 *
 * Call it right after `spawn`, to have all that the process writes. Keep
 * `limit` below the test's own, which would come first and say less.
 */
export function within<T>(
  child: real.ChildProcess,
  limit: number,
  awaited: Promise<T>,
): Promise<T> {
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk) => (stdout += String(chunk)));
  child.stderr?.on("data", (chunk) => (stderr += String(chunk)));
  let timer: NodeJS.Timeout;
  const limited = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(late(child.spawnargs.join(" "), limit, stdout, stderr));
    }, limit);
  });
  const first = Promise.race([awaited, limited]).finally(() =>
    clearTimeout(timer),
  );
  // It may be awaited later than it rejects.
  first.catch(() => undefined);
  return first;
}
