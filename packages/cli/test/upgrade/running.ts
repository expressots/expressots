/**
 * v4 projects as their users have them: in git, installed as built, and run
 * from what `tsc` writes. For the tests that change files or start servers.
 */

import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import * as ts from "typescript";
import {
	spawnSync,
	within,
} from "../../../../scripts/test-support/child-process";
import type { UpgradeResult } from "../../src/upgrade/findings";
import { isPidAlive, waitForPidsToExit } from "../../src/utils/process-tree";
import { CLI, FIXTURES, installAt5, project } from "./project";

const TELL_PORT = path.join(__dirname, "tell-port.cjs");
/**
 * How long one process may take, in milliseconds. The slowest, `upgrade --write`,
 * took 54 seconds on a machine with far more work than cores.
 */
export const LIMIT = 90_000;
/**
 * How long one test may take, all its processes together. The slowest measured
 * took 72 seconds on that machine. A process that hangs fails its test at `LIMIT`.
 */
export const TEST_LIMIT = 300_000;
/** How long an application may take until it listens, in milliseconds. */
const START_LIMIT = 60_000;
/** How long it may take to stop. */
const STOP_LIMIT = 30_000;
/** Who commits, on a machine where git has no name for that. */
const IDENTITY = {
	GIT_AUTHOR_NAME: "t",
	GIT_AUTHOR_EMAIL: "t@example.com",
	GIT_COMMITTER_NAME: "t",
	GIT_COMMITTER_EMAIL: "t@example.com",
};

export function git(root: string, ...args: Array<string>): string {
	const { status, stdout, stderr } = spawnSync("git", args, {
		cwd: root,
		encoding: "utf8",
		timeout: LIMIT,
		env: { ...process.env, ...IDENTITY },
	});
	if (status !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);
	return stdout;
}

/** A project with everything committed. */
export function committed(
	files: Record<string, string>,
	fixture?: string,
): string {
	const root = project(
		{ ".gitignore": "node_modules\ndist\n.env\n", ...files },
		fixture && path.join(FIXTURES, fixture),
		undefined,
		true,
	);
	git(root, "init", "-q");
	git(root, "add", "-A");
	git(root, "commit", "-qm", "v4");
	return root;
}

/** `expressots upgrade` as a user runs it. */
export function cli(
	root: string,
	...args: Array<string>
): { status: number | null; json: UpgradeResult & { error?: Failure } } {
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		[CLI, "upgrade", ...args, "--json"],
		{ cwd: root, encoding: "utf8", timeout: LIMIT },
	);
	if (!stdout) throw new Error(stderr);
	const json = JSON.parse(stdout);
	if (args.includes("--write") && !json.error) install(root, json);
	return { status, json };
}

/** The `npm install` that a written move asks for. */
function install(root: string, json: UpgradeResult): void {
	const { dependencies = {} } = JSON.parse(
		fs.readFileSync(path.join(root, "package.json"), "utf8"),
	);
	const core = String(dependencies["@expressots/core"]);
	if (json.notes?.[0].startsWith("Install before anything else"))
		installAt5(root, "core");
	else if (core.startsWith("npm:@expressots/compat@^5"))
		installAt5(root, "compat");
}

interface Failure {
	message: string;
	fix: string;
}

/** Compile a project into `dist`, with its own settings or some others. */
export function build(
	root: string,
	settings: ts.CompilerOptions = {},
): Array<string> {
	const { options, fileNames } = ts.parseJsonConfigFileContent(
		ts.readConfigFile(path.join(root, "tsconfig.json"), ts.sys.readFile)
			.config,
		ts.sys,
		root,
	);
	const program = ts.createProgram(fileNames, {
		...options,
		...settings,
		outDir: path.join(root, "dist"),
		rootDir: root,
	});
	const { diagnostics } = program.emit();
	return [...ts.getPreEmitDiagnostics(program), ...diagnostics].map(
		({ file, messageText }) =>
			`${file?.fileName}: ${ts.flattenDiagnosticMessageText(messageText, " ")}`,
	);
}

export interface Sent {
	method?: string;
	path: string;
	headers?: Record<string, string>;
	body?: string;
}

export interface Answer {
	status: number;
	/** Without its charset, which says nothing a client decides on. */
	type: string | undefined;
	headers: Record<string, string>;
	body: unknown;
}

/**
 * Start `main.ts` as built, and stop it with SIGTERM once `use` is done.
 *
 * The application takes a free port itself and tells which. A port chosen here
 * would be free until it listens, and the server of another test could get it:
 * the requests would go there, and fail when that one stops.
 */
async function running<T>(
	root: string,
	use: (port: number) => Promise<T>,
): Promise<{ result: T; status: number | null; output: string }> {
	const server = spawn(
		process.execPath,
		["--require", TELL_PORT, "dist/src/main.js"],
		{
			cwd: root,
			stdio: ["ignore", "pipe", "pipe", "ipc"],
			env: {
				...process.env,
				NODE_ENV: "production",
				PORT: "0",
				// v4 requires cors and helmet from its own folder, which is a
				// link here and no part of the project.
				NODE_PATH: path.join(root, "node_modules"),
			},
		},
	);
	let late: NodeJS.Timeout | undefined;
	const ended = once(server, "close").finally(() => clearTimeout(late));
	let output = "";
	server.stdout!.on("data", (text) => (output += text));
	server.stderr!.on("data", (text) => (output += text));
	let result: T;
	try {
		const port = await portOf(server, () => output);
		// Its start is over once it answers.
		await (await fetch(`http://127.0.0.1:${port}/`)).text();
		result = await use(port);
	} finally {
		if (server.kill())
			late = setTimeout(() => server.kill("SIGKILL"), STOP_LIMIT);
	}
	const [status] = await ended;
	if (server.signalCode === "SIGKILL")
		throw new Error(
			`Still running ${STOP_LIMIT / 1000} s after SIGTERM, and killed. It wrote:\n${output}`,
		);
	return { result, status, output };
}

/** What the application says and exits with when it is told to stop. */
export const stopped = (root: string) => running(root, async () => undefined);

/** Send the requests in order to the application as built. */
export async function answers(
	root: string,
	requests: ReadonlyArray<Sent>,
): Promise<Array<Answer>> {
	const { result } = await running(root, async (port) => {
		const found: Array<Answer> = [];
		for (const { path: at, ...sent } of requests) {
			const response = await fetch(`http://127.0.0.1:${port}${at}`, {
				redirect: "manual",
				...sent,
			});
			const text = await response.text();
			const type = response.headers.get("content-type")?.split(";")[0];
			found.push({
				status: response.status,
				type,
				headers: Object.fromEntries(response.headers),
				body: type?.endsWith("json") ? JSON.parse(text) : text,
			});
		}
		return found;
	});
	return result;
}

/** The port the application listens on, from the application itself. */
function portOf(server: ChildProcess, output: () => string): Promise<number> {
	return new Promise((resolve, reject) => {
		const failed = (): void =>
			reject(new Error(`The application did not start:\n${output()}`));
		const timer = setTimeout(failed, START_LIMIT);
		server.once("message", (port) => {
			clearTimeout(timer);
			resolve(port as number);
		});
		// All of its output is there by then.
		server.once("close", () => {
			clearTimeout(timer);
			failed();
		});
	});
}

const HELD = "node_modules/.held";

/**
 * A file of a project that stops its check once `src/env.ts` is written, until
 * `stoppedInCheck` lets it go. What a module of the project imports runs there.
 */
export const HOLDS_CHECK = {
	"src/held.ts": `import { existsSync, writeFileSync } from "node:fs";
if (existsSync("src/env.ts")) {
    writeFileSync("${HELD}", String(process.pid));
    while (existsSync("${HELD}")) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    process.exit(1);
}
`,
};

/**
 * Send `upgrade --write` a signal while the check of what it wrote runs, in a
 * project with `HOLDS_CHECK`. Gives its exit status. The check has to be gone
 * by then.
 */
export async function stoppedInCheck(
	root: string,
	signal: NodeJS.Signals,
): Promise<number | null> {
	const held = path.join(root, HELD);
	const child = spawn(process.execPath, [CLI, "upgrade", "--write"], {
		cwd: root,
	});
	const ended = within(child, LIMIT, once(child, "close"));
	let isOver = false;
	const over = (): void => void (isOver = true);
	ended.then(over, over);
	const pid = (): number =>
		fs.existsSync(held) ? Number(fs.readFileSync(held, "utf8")) : 0;
	while (!pid() && !isOver)
		await new Promise((resolve) => setTimeout(resolve, 10));
	const application = pid();
	try {
		child.kill(signal);
		const [status] = await ended;
		if (!application)
			throw new Error(`It ended before its check, with ${status}.`);
		// Windows ends upgrade at once, without telling it.
		if (process.platform !== "win32" && isPidAlive(application))
			throw new Error("The application it checked still runs.");
		return status;
	} finally {
		fs.rmSync(held, { force: true });
		if (application) await waitForPidsToExit([application], LIMIT);
	}
}

/** The files of a project, and what is in them. */
export function tree(root: string): Record<string, string> {
	return Object.fromEntries(
		git(root, "ls-files", "-co", "--exclude-standard")
			.split("\n")
			.filter((file) => file && fs.existsSync(path.join(root, file)))
			.map((file) => [
				file,
				fs.readFileSync(path.join(root, file), "latin1"),
			]),
	);
}
