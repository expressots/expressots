/**
 * Writing the upgrade, so that no one can lose work: git has every file as
 * it was, each file is replaced whole, and whatever goes wrong puts all of
 * them back.
 */

import {
	chmodSync,
	existsSync,
	lstatSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { buildCheckCommand, buildV5LoadCommand } from "../check/cli";
import {
	type CheckOutcome,
	noCheckRuns,
	runCheck,
	supportsCheckRuns,
} from "../check/run-check";
import { stopProcessTree } from "../utils/process-tree";
import { resolveRuntime } from "../utils/runtime";
import { safeSpawnSync } from "../utils/safe-spawn";
import { oldMicro } from "./project";
import { UpgradeError } from "./upgrade-error";

/** One file to write. */
export interface FileWrite {
	/** From the project's root, with `/`. */
	path: string;
	/** What it held when it was read; nothing for a new file. */
	before?: string;
	after: string;
	/**
	 * What takes the place of `after` once `check` has passed: code that needs
	 * the packages package.json names now, which are not installed yet.
	 */
	last?: string;
}

export interface WritePlan {
	root: string;
	files: ReadonlyArray<FileWrite>;
	/** The entry point, which `check` runs while the project has v4 code. None once it is v5. */
	v4?: {
		sourceRoot: string;
		entryPoint: string;
		/** Whether `configContainer()` lists no module: v4 does not start then, so there is nothing to check. */
		isEmpty?: boolean;
		/** Whether v4 keeps some modules, behind the v5 application. */
		stays: boolean;
	};
	/** Whether the project is on both versions already. */
	wasMixed?: boolean;
	/** The file that exports the v5 application. */
	app: string;
	/** The new file that loads `.env`. */
	env?: string;
	/** Whether the new code imports `@expressots/micro`. */
	needsMicro: boolean;
}

/** A check while it runs, for the signal that stops it. */
interface CheckProcess {
	pid?: number;
	/** Ends this process once the check is gone. */
	stopping?: Promise<never>;
}

const NOTHING = "Nothing was changed.";
const CHECK_TIMEOUT_MS = 60_000;
/** Windows takes 32,767 characters on a command line. */
const PATHS_AT_ONCE = 100;
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/** Write the plan and check the result, or leave every file as it was. */
export async function write(plan: WritePlan): Promise<void> {
	const { root } = plan;
	for (const file of plan.files) inPlace(root, file);
	inGit(
		root,
		plan.files.filter(({ before }) => before !== undefined),
	);
	if (plan.needsMicro) hasMicro(root);

	const files = new Files(root, plan.files);
	const last = new Files(
		root,
		plan.files.flatMap(({ path, after, last }) =>
			last === undefined ? [] : [{ path, before: after, after: last }],
		),
	);
	const undo = (): Array<string> => [...last.restore(), ...files.restore()];
	/** The check that runs, and what waits for its end after a signal. */
	const run: CheckProcess = {};
	const stop = (signal: NodeJS.Signals): void => {
		if (run.stopping) return;
		const kept = undo();
		process.stderr.write(
			`Stopped by ${signal}. ${restored(kept).message}\n`,
		);
		run.stopping = stopProcessTree(run.pid ?? -1).then(() =>
			process.exit(130),
		);
	};
	const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
	for (const signal of signals) process.on(signal, stop);
	try {
		const before = await checks(
			plan,
			plan.v4 !== undefined && !plan.v4.isEmpty,
			!plan.v4 || plan.wasMixed === true,
			run,
		);
		if (!before.ok)
			throw new UpgradeError(
				`expressots check fails before the upgrade: ${failure(before)} ${NOTHING}`,
				`${before.error?.fix ?? "Run expressots check, and correct what it names."} Then run upgrade --write again.`,
			);
		files.write();
		// A check run of main.ts ends in v4's half, before serve().
		const after = await checks(plan, plan.v4?.stays === true, true, run);
		if (after.ok) {
			try {
				last.write();
			} catch (error) {
				const kept = undo();
				if (kept.length === 0) throw error;
				const { message, fix } = restored(kept);
				throw new UpgradeError(
					`${error instanceof Error ? error.message : String(error)} ${message}`,
					fix ?? "git restore puts them back.",
				);
			}
			return;
		}
		const { message, fix } = restored(files.restore());
		throw new UpgradeError(
			`The upgraded application does not pass expressots check: ${failure(after)} ${message}`,
			[
				after.error?.fix,
				fix,
				"Correct it in the v4 code, and run upgrade --write again.",
			]
				.filter(Boolean)
				.join(" "),
		);
	} finally {
		for (const signal of signals) process.off(signal, stop);
	}
}

/** The new text of each file, and the way back. */
export class Files {
	private readonly done: Array<{
		file: string;
		path: string;
		before?: Buffer;
		after: Buffer;
	}> = [];

	constructor(
		private readonly root: string,
		private readonly files: ReadonlyArray<FileWrite>,
	) {}

	write(): void {
		const ready: Array<{ temporary: string; write: () => void }> = [];
		try {
			// All of them to the disk first: a full disk or a folder that
			// cannot be written stops it here, with nothing changed.
			for (const { path, before, after } of this.files) {
				const file = join(this.root, path);
				const old =
					before === undefined
						? undefined
						: unchanged(file, path, before);
				const text = Buffer.from(after);
				const now =
					old && hasBom(old) ? Buffer.concat([BOM, text]) : text;
				const temporary = beside(
					file,
					now,
					old && lstatSync(file).mode,
				);
				ready.push({
					temporary,
					write: () => {
						// It may have been saved in an editor since.
						if (before !== undefined) unchanged(file, path, before);
						else if (existsSync(file)) throw changed(path);
						renameSync(temporary, file);
						this.done.push({ file, path, before: old, after: now });
					},
				});
			}
			for (const { write } of ready) write();
		} catch (error) {
			const { message, fix } = restored(this.restore());
			const why = error instanceof Error ? error.message : String(error);
			throw new UpgradeError(
				`The files could not be written: ${why} ${message}`,
				[
					error instanceof UpgradeError
						? error.fix
						: "Correct what the message names, and run upgrade --write again.",
					fix,
				]
					.filter(Boolean)
					.join(" "),
			);
		} finally {
			for (const { temporary } of ready)
				rmSync(temporary, { force: true });
		}
	}

	/**
	 * Put every file back as it was. Gives those that were left: someone
	 * changed them after they were written, and that is their work.
	 */
	restore(): Array<string> {
		const left: Array<string> = [];
		for (const { file, path, before, after } of this.done
			.splice(0)
			.reverse())
			try {
				if (!readFileSync(file).equals(after)) left.push(path);
				else if (before === undefined) rmSync(file);
				else
					renameSync(
						beside(file, before, lstatSync(file).mode),
						file,
					);
			} catch {
				left.push(path);
			}
		return left;
	}
}

function restored(left: ReadonlyArray<string>): {
	message: string;
	fix?: string;
} {
	return left.length === 0
		? { message: "Every file is as it was." }
		: {
				message: `Every other file is as it was; ${left.join(", ")} could not be put back, or changed meanwhile.`,
				fix: `git has the v4 text: git restore -- ${left.join(" ")}.`,
			};
}

/** A file next to another, so that a rename puts it in its place at once. */
function beside(file: string, text: Buffer, mode?: number): string {
	const temporary = join(
		dirname(file),
		`.${basename(file)}.upgrade-${process.pid}`,
	);
	try {
		writeFileSync(temporary, text, { flag: "wx", flush: true });
		if (mode !== undefined) chmodSync(temporary, mode);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST")
			rmSync(temporary, { force: true });
		throw error;
	}
	return temporary;
}

const hasBom = (bytes: Buffer): boolean => bytes.subarray(0, 3).equals(BOM);

/** What a file holds, if that is what upgrade read. */
function unchanged(file: string, path: string, before: string): Buffer {
	const bytes = readFileSync(file);
	const text = hasBom(bytes) ? bytes.subarray(3) : bytes;
	if (!text.equals(Buffer.from(before))) throw changed(path);
	return bytes;
}

function changed(path: string): UpgradeError {
	return new UpgradeError(
		`${path} is not what upgrade read: it changed meanwhile, or is not UTF-8.`,
		"Save and commit it as UTF-8, and run upgrade --write again.",
	);
}

// ── Before anything is written ─────────────────────────────────────────

/** A link would be replaced by a file, or lead to one outside the project. */
function inPlace(root: string, { path, before }: FileWrite): void {
	const file = join(root, path);
	const own = realpathSync(root);
	const real = before === undefined ? dirname(file) : file;
	if (
		realpathSync(real) !==
			resolve(own, before === undefined ? dirname(path) : path) ||
		(before !== undefined && !lstatSync(file).isFile())
	)
		throw new UpgradeError(
			`${path} is a link, or in a folder that is one, so writing it would change another place. ${NOTHING}`,
			"Put the file itself there, or leave it out of the project.",
		);
}

/** git must have each file as it is: it is the way back if the machine stops midway. */
function inGit(root: string, files: ReadonlyArray<FileWrite>): void {
	const git = (...args: Array<string>): string | undefined => {
		const { status, stdout } = safeSpawnSync(
			"git",
			["--no-optional-locks", "--literal-pathspecs", ...args],
			{ cwd: root, maxBuffer: 1 << 28 },
		);
		return status === 0 ? String(stdout) : undefined;
	};
	const prefix = git("rev-parse", "--show-prefix")?.trim();
	if (prefix === undefined)
		throw new UpgradeError(
			`This project is not in git, so a write could not be undone. ${NOTHING}`,
			"git init, commit the project, and run upgrade --write again.",
		);
	const open = new Set<string>();
	for (let at = 0; at < files.length; at += PATHS_AT_ONCE) {
		const paths = files
			.slice(at, at + PATHS_AT_ONCE)
			.map(({ path }) => path);
		// `H` is a file git tracks and watches: not one it was told to ignore.
		const tracked = new Set(
			(git("ls-files", "-v", "-z", "--", ...paths) ?? "")
				.split("\0")
				.filter((entry) => entry.startsWith("H "))
				.map((entry) => entry.slice(2)),
		);
		for (const path of paths) if (!tracked.has(path)) open.add(path);
		const status = git(
			"status",
			"--porcelain",
			"-z",
			"--no-renames",
			"--",
			...paths,
		);
		if (status === undefined) paths.forEach((path) => open.add(path));
		for (const entry of (status ?? "").split("\0").filter(Boolean))
			open.add(entry.slice(3 + prefix.length));
	}
	if (open.size === 0) return;
	const shown = [...open].sort();
	throw new UpgradeError(
		`git does not have these files as they are now, and upgrade would change them: ${shown.slice(0, 10).join(", ")}${shown.length > 10 ? ` and ${shown.length - 10} more` : ""}. ${NOTHING}`,
		"Commit them, and run upgrade --write again. If an earlier upgrade --write was cut off, undo it instead: git restore ., and delete the new src/env.ts.",
	);
}

function hasMicro(root: string): void {
	try {
		require.resolve("@expressots/micro/package.json", { paths: [root] });
	} catch {
		throw new UpgradeError(
			`The upgraded code imports @expressots/micro, which is not installed here, so it cannot be checked. ${NOTHING}`,
			"Install @expressots/micro at the version of @expressots/core, commit, and run upgrade --write again.",
		);
	}
	const old = oldMicro(root);
	if (old)
		throw new UpgradeError(
			`${old.message} ${NOTHING}`,
			`${old.fix}, commit, and run upgrade --write again.`,
		);
}

// ── expressots check ───────────────────────────────────────────────────

/** `expressots check` of each half the project has now, up to the first that fails. */
async function checks(
	plan: WritePlan,
	hasV4: boolean,
	hasV5: boolean,
	run: CheckProcess,
): Promise<CheckOutcome> {
	const v5 = hasV5 ? await check(plan, false, run) : undefined;
	return hasV4 && v5?.ok !== false ? check(plan, true, run) : v5!;
}

/** `expressots check`, on the project as it is now. It opens no port. */
async function check(
	plan: WritePlan,
	isV4: boolean,
	run: CheckProcess,
): Promise<CheckOutcome> {
	const { root, v4, app, env } = plan;
	const runtime = resolveRuntime(undefined);
	const v5 = buildV5LoadCommand(runtime, `./${app}`, "check", root);
	let { args } = v5;
	if (isV4) {
		if (!supportsCheckRuns(root)) {
			const { summary, fix } = noCheckRuns(root);
			throw new UpgradeError(`${summary} ${NOTHING}`, fix);
		}
		args = buildCheckCommand(runtime, v4!.sourceRoot, v4!.entryPoint).args;
	} else if (env && existsSync(join(root, env)))
		// v5's check does not run main.ts, which loads .env first.
		args = [
			runtime === "bun" ? "--preload" : "--import",
			`./${env}`,
			...args,
		];
	const outcome = await runCheck({
		command: v5.command,
		args,
		cwd: root,
		timeoutMs: CHECK_TIMEOUT_MS,
		showOutput: false,
		onStart: (pid) => (run.pid = pid),
	});
	run.pid = undefined;
	// Stopped by a signal: this process ends here, once the check has.
	await run.stopping;
	return outcome;
}

function failure({ error }: CheckOutcome): string {
	if (!error) return "it gives no reason.";
	const code = error.code ? `${error.code}: ` : "";
	const summary = error.summary.replace(/\.?$/, ".");
	const output = error.output ? ` Last output: ${error.output}` : "";
	return `${code}${summary}${output}`;
}
