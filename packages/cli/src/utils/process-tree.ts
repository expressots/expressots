/**
 * A process together with the processes it started.
 *
 * The CLI rarely starts an application directly. It starts a launcher
 * (`tsx`, a package manager, on Windows a `.cmd` file run by the command
 * interpreter), and the launcher starts the application. Signalling the
 * launcher is then not enough: `tsx --watch` exits at once and leaves the
 * server finishing its shutdown, a launcher that is killed outright never
 * passes the signal on, and ending the Windows command interpreter does
 * not end what it ran.
 */

import { safeSpawnSync } from "./safe-spawn";

/** How often the processes are listed again while they end. */
const LOOK_AGAIN_MS = 200;

/**
 * The PIDs of every process started, directly or through others, by
 * `rootPid`.
 *
 * Empty on Windows (there is no `ps`) and when the lookup fails; callers
 * treat that as "nothing more is known".
 */
export function getDescendantPids(rootPid: number): Array<number> {
	if (process.platform === "win32" || !rootPid || rootPid < 0) {
		return [];
	}

	try {
		const res = safeSpawnSync("ps", ["-A", "-o", "pid=,ppid="], {
			encoding: "utf-8",
		});
		const out = res.stdout ? String(res.stdout) : "";

		const childrenByParent = new Map<number, Array<number>>();
		for (const line of out.split("\n")) {
			const match = line.trim().match(/^(\d+)\s+(\d+)$/);
			if (!match) continue;
			const pid = Number(match[1]);
			const ppid = Number(match[2]);
			const siblings = childrenByParent.get(ppid) ?? [];
			siblings.push(pid);
			childrenByParent.set(ppid, siblings);
		}

		const descendants: Array<number> = [];
		const stack = [rootPid];
		while (stack.length > 0) {
			const current = stack.pop() as number;
			for (const child of childrenByParent.get(current) ?? []) {
				descendants.push(child);
				stack.push(child);
			}
		}
		return descendants;
	} catch {
		return [];
	}
}

/**
 * Check whether a process is still alive. `process.kill(pid, 0)` sends no
 * signal but performs the permission/existence check: ESRCH means gone,
 * EPERM means alive but owned by another user.
 */
export function isPidAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === "EPERM";
	}
}

/**
 * Resolve once every PID in `pids` has exited, or once `timeoutMs` elapses.
 */
export function waitForPidsToExit(
	pids: Array<number>,
	timeoutMs: number,
): Promise<void> {
	return new Promise((resolve) => {
		if (pids.length === 0) {
			resolve();
			return;
		}
		const deadline = Date.now() + timeoutMs;
		const poll = (): void => {
			if (Date.now() >= deadline || !pids.some(isPidAlive)) {
				resolve();
				return;
			}
			setTimeout(poll, 50);
		};
		poll();
	});
}

function signal(pids: Array<number>, name: NodeJS.Signals): void {
	for (const pid of pids) {
		try {
			process.kill(pid, name);
		} catch {
			// Already gone, or not ours to signal.
		}
	}
}

/**
 * Stop a process and everything it started, and resolve when they are
 * gone.
 *
 * Each process is asked to end first and given `graceMs` to do so. What
 * is still running after that is ended without being asked, so a process
 * that ignores the request does not outlive the call. On Windows there is
 * no request a console program reliably receives, so the whole tree is
 * ended at once.
 *
 * @param rootPid - The process the CLI started.
 * @param graceMs - How long the processes get to end by themselves.
 */
export async function stopProcessTree(
	rootPid: number,
	graceMs = 2000,
): Promise<void> {
	if (!rootPid || rootPid < 0) return;

	if (process.platform === "win32") {
		// /T: with the processes it started. /F: without asking.
		safeSpawnSync("taskkill", ["/PID", String(rootPid), "/T", "/F"], {
			stdio: "ignore",
		});
		await waitForPidsToExit([rootPid], graceMs);
		return;
	}

	// Listed before anything is signalled: once the launcher is gone, the
	// processes it started no longer lead back to it.
	const tree = new Set([rootPid, ...getDescendantPids(rootPid)]);
	signal([...tree], "SIGTERM");

	// A process can start another until it ends, so they are looked for again.
	const deadline = Date.now() + graceMs;
	let remaining = [...tree].filter(isPidAlive);
	while (remaining.length > 0 && Date.now() < deadline) {
		const late = remaining
			.flatMap(getDescendantPids)
			.filter((pid) => !tree.has(pid));
		for (const pid of late) tree.add(pid);
		signal(late, "SIGTERM");
		await waitForPidsToExit([...tree], LOOK_AGAIN_MS);
		remaining = [...tree].filter(isPidAlive);
	}
	if (remaining.length === 0) return;
	const last = [
		...new Set([...remaining, ...remaining.flatMap(getDescendantPids)]),
	];
	signal(last, "SIGKILL");
	await waitForPidsToExit(last, 1000);
}
