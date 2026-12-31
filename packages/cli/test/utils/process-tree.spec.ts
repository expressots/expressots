import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { isPidAlive, stopProcessTree } from "../../src/utils/process-tree";

jest.setTimeout(30_000);

// There is no request to end on Windows: taskkill ends the tree at once.
const posix = process.platform === "win32" ? it.skip : it;

/** What a process does on SIGTERM: start another, and tell which. */
const LATE_CHILD = `
const { spawn } = require("node:child_process");
process.on("SIGTERM", () => {
	const late = spawn(process.execPath, ["-e", "setTimeout(() => {}, 25000)"], { stdio: "ignore" });
	console.log(late.pid);
	AFTER
});
setInterval(() => {}, 1000);
console.log("ready");
`;

async function started(after: string): Promise<{
	child: ChildProcess;
	late: Promise<number>;
}> {
	const child = spawn(
		process.execPath,
		["-e", LATE_CHILD.replace("AFTER", after)],
		{ stdio: ["ignore", "pipe", "inherit"] },
	);
	await once(child.stdout!, "data");
	const late = once(child.stdout!, "data").then(([pid]) => Number(pid));
	return { child, late };
}

describe("stopProcessTree()", () => {
	posix.each([
		["ends after a moment", "setTimeout(() => process.exit(), 700);"],
		["does not end by itself", ""],
	])(
		"stops what a process starts while it is stopped, where that %s",
		async (_, after) => {
			const { child, late } = await started(after);
			let pid = 0;
			try {
				await stopProcessTree(child.pid!, 1500);
				pid = await late;
				expect([child.pid!, pid].filter(isPidAlive)).toEqual([]);
			} finally {
				child.kill("SIGKILL");
				if (pid && isPidAlive(pid)) process.kill(pid, "SIGKILL");
			}
		},
	);
});
