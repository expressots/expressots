/**
 * Imported first by every program of the CLI, for what it does on import: it
 * has `process.exit()` end the process on every version of Node.
 *
 * On Node 24 and later `process.exit()` waits for V8's worker threads, and one
 * that compiles with Sparkplug or Maglev can wait for a garbage collection
 * which only the main thread runs: the process never ends. The CLI needs
 * `process.exit()`: an application it has loaded can keep the process running.
 *
 * https://github.com/nodejs/node/issues/64274: no longer needed from Node
 * 26.15.1 on. Node 24 had no release with the repair on 2026-12-28; once one
 * has it, name it here. Remove this file when the CLI needs these versions.
 */

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

/** Whether `process.exit()` can hang on this version of Node. */
export function exitCanHang({ node, bun }: NodeJS.ProcessVersions): boolean {
	const [major, minor, patch] = node.split(".").map(Number);
	if (bun || major < 24) return false;
	if (major !== 26) return major < 26;
	return minor < 15 || (minor === 15 && patch < 1);
}

// `process.exit()` runs this before it waits. V8 starts no more of these
// compiles, and the collection those that run may wait for happens here. Set
// at the start instead, the two flags make `check` a sixth slower on Node 24.
// They hold for this process alone, not for what it starts.
if (exitCanHang(process.versions)) {
	process.on("exit", () => {
		setFlagsFromString("--no-concurrent-sparkplug");
		setFlagsFromString("--no-maglev");
		// Only a context made after this flag has the function.
		setFlagsFromString("--expose-gc");
		(runInNewContext("gc") as () => void)();
	});
}
