/**
 * Small v5 projects in temporary folders, checked as `expressots check` does.
 */

import { spawn } from "node:child_process";
import { within } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export const CLI = path.resolve(__dirname, "../../bin/cli.js");
export const LOADER = path.resolve(__dirname, "../../bin/check/v5-loader.js");
export const CORE = path.resolve(__dirname, "../../../core");
export const TSX = path.resolve(
	__dirname,
	"../../node_modules/tsx/dist/cli.mjs",
);
export const TEMPLATE = path.resolve(
	__dirname,
	"../../../../templates/v5-preview",
);

const dirs: Array<string> = [];
afterAll(() => {
	for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

export function folder(files: Record<string, string>): string {
	// The real path: a stack trace has it, and on a Mac /tmp is a link.
	const dir = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "expressots-mistakes-")),
	);
	dirs.push(dir);
	for (const [file, text] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
		fs.writeFileSync(path.join(dir, file), text);
	}
	return dir;
}

export function link(dir: string): void {
	fs.mkdirSync(path.join(dir, "node_modules/@expressots"), {
		recursive: true,
	});
	for (const [target, name] of [
		[CORE, "@expressots/core"],
		[fs.realpathSync(path.join(CORE, "node_modules/zod")), "zod"],
	])
		// "junction" makes a directory link on Windows without admin rights.
		fs.symlinkSync(
			target,
			path.join(dir, "node_modules", name),
			"junction",
		);
}

export const MODES = ["standard", "legacy"] as const;
export type Mode = (typeof MODES)[number];

export const CONFIG = `export default { sourceRoot: "src", preview: "v5" };\n`;
export const tsconfig = (mode: Mode): string =>
	JSON.stringify({
		compilerOptions: {
			target: "ES2022",
			module: "Node16",
			moduleResolution: "Node16",
			experimentalDecorators: mode === "legacy",
		},
	});

/** A project with this code in `src/app.ts`, below one line of imports. */
export function project(mode: Mode, code: string): string {
	const dir = folder({
		"package.json": `{"name":"v5-mistakes","private":true}`,
		"expressots.config.ts": CONFIG,
		"tsconfig.json": tsconfig(mode),
		"src/app.ts": `import { GET, POST, combineModules, controller, createApp, createModule, inject, onEvent, provide, provideSingleton, token } from "@expressots/core";\n${code}`,
	});
	link(dir);
	return dir;
}

export interface Outcome {
	ok: boolean;
	error?: {
		code?: string;
		summary: string;
		message: string;
		requestedBy?: string;
		why?: string;
		fix?: string;
		half?: string;
	};
	warnings?: Array<Record<string, string>>;
	routes?: number;
}

export function run(
	args: Array<string>,
	cwd: string,
	env: NodeJS.ProcessEnv = {},
): Promise<{ status: number | null; stdout: string; stderr: string }> {
	const child = spawn(process.execPath, args, {
		cwd,
		env: { ...process.env, NODE_ENV: "development", ...env },
	});
	let stdout = "";
	let stderr = "";
	child.stdout.on("data", (data) => (stdout += data));
	child.stderr.on("data", (data) => (stderr += data));
	return within(
		child,
		80_000,
		new Promise((done) =>
			child.on("close", (status) => done({ status, stdout, stderr })),
		),
	);
}

/** What the loader reports, and what it prints for a person. */
export async function check(
	dir: string,
	env: NodeJS.ProcessEnv = {},
): Promise<{ outcome: Outcome; printed: string }> {
	const result = path.join(dir, "result.json");
	const { stdout, stderr } = await run(
		[TSX, LOADER, "./src/app.ts", "check"],
		dir,
		{ ...env, EXPRESSOTS_CHECK_RESULT: result },
	);
	const printed = stdout + stderr;
	if (!fs.existsSync(result)) throw new Error(printed);
	return {
		outcome: JSON.parse(fs.readFileSync(result, "utf8")) as Outcome,
		printed,
	};
}

/** The same application in both modes at once. */
export const inBothModes = (code: string) =>
	Promise.all(MODES.map((mode) => check(project(mode, code))));
