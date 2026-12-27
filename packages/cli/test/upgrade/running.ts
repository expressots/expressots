/**
 * v4 projects as their users have them: in git, installed as built, and run
 * from what `tsc` writes. For the tests that change files or start servers.
 */

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import * as ts from "typescript";
import type { UpgradeResult } from "../../src/upgrade/findings";
import { CLI, FIXTURES, installAt5, project } from "./project";

export function git(root: string, ...args: Array<string>): string {
	const { status, stdout, stderr } = spawnSync(
		"git",
		["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
		{ cwd: root, encoding: "utf8" },
	);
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
		{ cwd: root, encoding: "utf8" },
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

const freePort = (): Promise<number> =>
	new Promise((resolve) => {
		const server = createServer().listen(0, () => {
			const { port } = server.address() as AddressInfo;
			server.close(() => resolve(port));
		});
	});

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

/** Start `main.ts` as built, and stop it with SIGTERM once `use` is done. */
async function running<T>(
	root: string,
	use: (port: number) => Promise<T>,
): Promise<{ result: T; status: number | null; output: string }> {
	const port = await freePort();
	const server = spawn(process.execPath, ["dist/src/main.js"], {
		cwd: root,
		env: {
			...process.env,
			NODE_ENV: "production",
			PORT: String(port),
			// v4 requires cors and helmet from its own folder, which is a
			// link here and no part of the project.
			NODE_PATH: path.join(root, "node_modules"),
		},
	});
	const ended = once(server, "close");
	let output = "";
	server.stdout.on("data", (text) => (output += text));
	server.stderr.on("data", (text) => (output += text));
	let result: T;
	try {
		await listening(server, port, () => output);
		result = await use(port);
	} finally {
		server.kill();
	}
	const [status] = await ended;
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

async function listening(
	server: ChildProcess,
	port: number,
	output: () => string,
): Promise<void> {
	for (let tries = 0; tries < 200 && server.exitCode === null; tries++) {
		try {
			await fetch(`http://127.0.0.1:${port}/`);
			return;
		} catch {
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	}
	throw new Error(`The application did not start:\n${output()}`);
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
