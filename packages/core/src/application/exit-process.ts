/**
 * A repair for Node's `process.exit()`, which can hang on Node 24 and later: it
 * waits for V8's worker threads, and one that compiles with Sparkplug or Maglev
 * can wait for a garbage collection that only the main thread runs.
 *
 * https://github.com/nodejs/node/issues/64274: no longer needed from Node
 * 26.15.1 on. Node 24 had no release with the repair on 2026-12-28; once one
 * has it, name it here. Remove this file when no supported version needs it.
 */

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

/** Whether `process.exit()` can hang on this version of Node. */
export function exitCanHang(
  versions: Partial<Record<string, string>>,
): boolean {
  const { node = "0", bun, deno } = versions;
  const [major, minor, patch] = node.split(".").map(Number);
  if (bun || deno || major < 24) return false;
  if (major !== 26) return major < 26;
  return minor < 15 || (minor === 15 && patch < 1);
}

/**
 * `process.exit()` that ends the process on every version of Node.
 *
 * V8 starts no more of these compiles, and the collection those that run may
 * wait for happens here. Nothing is set before, as a server that runs needs
 * them. Waiting for them instead is not enough: many can be queued.
 */
export function exitProcess(code?: number): never {
  if (exitCanHang(process.versions)) {
    setFlagsFromString("--no-concurrent-sparkplug");
    setFlagsFromString("--no-maglev");
    // Only a context made after this flag has the function.
    setFlagsFromString("--expose-gc");
    (runInNewContext("gc") as () => void)();
  }
  process.exit(code);
}
