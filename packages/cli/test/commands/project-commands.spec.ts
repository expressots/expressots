/**
 * Tests for `dev`, `build`, `prod` (and the underlying `runCommand`).
 *
 * `runCommand` shells out to `tsx` / `npx tsc` / `node` via `safeSpawn`
 * (which is `cross-spawn`), and `clearScreen` shells out to
 * `cls` / `clear` via the raw `child_process.spawn`. We route both
 * through a single `spawnMock` so each test can assert on the full
 * spawn history. We also mock the `Compiler` singleton to return a
 * fixed `ExpressoConfig`. Each test runs in an isolated temp dir.
 */

import { EventEmitter } from "events";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const spawnMock = jest.fn();

jest.mock("cross-spawn", () => {
	const fn = (...args: unknown[]) => spawnMock(...args);
	(fn as unknown as { sync: jest.Mock }).sync = jest.fn();
	return fn;
});

jest.mock("child_process", () => {
	const actual = jest.requireActual("child_process");
	return {
		...actual,
		spawn: (...args: unknown[]) => spawnMock(...args),
	};
});

const loadConfigMock = jest.fn();

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: {
		loadConfig: () => loadConfigMock(),
	},
}));

import {
	buildCommand,
	devCommand,
	prodCommand,
	runCommand,
} from "../../src/commands/project.commands";

let originalCwd: string;
let tmpDir: string;

function makeFakeChildProcess(exitCode: number = 0) {
	const child = new EventEmitter() as EventEmitter & {
		stdout?: EventEmitter;
		stderr?: EventEmitter;
	};
	child.stdout = new EventEmitter();
	child.stderr = new EventEmitter();
	setImmediate(() => child.emit("close", exitCode));
	return child;
}

beforeEach(() => {
	originalCwd = process.cwd();
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-proj-"));
	process.chdir(tmpDir);
	spawnMock.mockReset();
	loadConfigMock.mockReset();
	loadConfigMock.mockResolvedValue({
		opinionated: true,
		entryPoint: "main",
		sourceRoot: "src",
		scaffoldPattern: "kebab-case",
	});
});

afterEach(() => {
	process.chdir(originalCwd);
	try {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	} catch {
		// best-effort
	}
});

/** Stand in for a build: `prod` looks for the file it starts. */
function builtWith(...files: Array<string>): void {
	for (const file of files) {
		fs.mkdirSync(path.dirname(path.join(tmpDir, file)), {
			recursive: true,
		});
		fs.writeFileSync(path.join(tmpDir, file), "");
	}
}

describe("command module shape", () => {
	it("devCommand exposes name and builder options", () => {
		expect(devCommand.command).toBe("dev");
		expect(devCommand.describe).toMatch(/development/i);
		expect(devCommand.builder).toBeDefined();
	});

	it("buildCommand exposes name", () => {
		expect(buildCommand.command).toBe("build");
		expect(buildCommand.describe).toMatch(/build/i);
	});

	it("prodCommand exposes name", () => {
		expect(prodCommand.command).toBe("prod");
		expect(prodCommand.describe).toMatch(/production/i);
	});
});

describe("runCommand: dev", () => {
	beforeEach(() => {
		fs.writeFileSync(
			path.join(tmpDir, "tsconfig.build.json"),
			JSON.stringify({ compilerOptions: { outDir: "./dist" } }),
		);
	});

	it("invokes the tsx watch subcommand and the entrypoint", async () => {
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		await runCommand({ command: "dev" });

		expect(spawnMock).toHaveBeenCalledTimes(1);
		const [cmd, args] = spawnMock.mock.calls[0] as [string, string[]];
		// cross-spawn handles the Windows `.cmd` shim resolution
		// internally, so the command we forward is always the bare name.
		expect(cmd).toBe("tsx");
		// The `watch` subcommand (not the root `--watch` flag) must be the
		// first arg so the watch-specific flags below are recognised.
		expect(args[0]).toBe("watch");
		expect(args.some((a) => a.endsWith("./src/main.ts"))).toBe(true);
	});

	it("makes no folder for a build", async () => {
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		await runCommand({ command: "dev" });

		expect(fs.existsSync(path.join(tmpDir, "dist"))).toBe(false);
	});

	it("keeps logs across reloads and excludes generated/output files", async () => {
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		await runCommand({ command: "dev" });

		const args = spawnMock.mock.calls[0][1] as string[];
		expect(args).toContain("--clear-screen=false");
		expect(args).toContain("--exclude");
		expect(args).toContain("**/*.generated.*");
		expect(args).toContain("**/dist/**");
	});

	it("does not force polling unless EXPRESSOTS_WATCH_POLL is set", async () => {
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		await runCommand({ command: "dev" });

		const opts = spawnMock.mock.calls[0][2] as { env?: NodeJS.ProcessEnv };
		// No env override object is passed, so the child inherits the
		// parent environment untouched.
		expect(opts.env).toBeUndefined();
	});

	it("enables chokidar polling when EXPRESSOTS_WATCH_POLL is set", async () => {
		process.env.EXPRESSOTS_WATCH_POLL = "1";
		process.env.EXPRESSOTS_WATCH_INTERVAL = "500";
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		try {
			await runCommand({ command: "dev" });
		} finally {
			delete process.env.EXPRESSOTS_WATCH_POLL;
			delete process.env.EXPRESSOTS_WATCH_INTERVAL;
		}

		const opts = spawnMock.mock.calls[0][2] as { env?: NodeJS.ProcessEnv };
		expect(opts.env?.CHOKIDAR_USEPOLLING).toBe("1");
		expect(opts.env?.CHOKIDAR_INTERVAL).toBe("500");
	});

	it("does not preload tsconfig-paths/register (tsx resolves paths natively)", async () => {
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		await runCommand({ command: "dev" });

		const args = spawnMock.mock.calls[0][1] as string[];
		expect(args).not.toContain("-r");
		expect(args).not.toContain("tsconfig-paths/register");
	});
});

describe("runCommand: runtime selection (#941)", () => {
	const envBefore = process.env.EXPRESSOTS_RUNTIME;
	const crossSpawn = jest.requireMock("cross-spawn") as { sync: jest.Mock };

	beforeEach(() => {
		fs.writeFileSync(
			path.join(tmpDir, "tsconfig.build.json"),
			JSON.stringify({ compilerOptions: { outDir: "./dist" } }),
		);
		delete process.env.EXPRESSOTS_RUNTIME;
		crossSpawn.sync.mockReset();
		spawnMock.mockReturnValue(makeFakeChildProcess(0));
	});

	afterEach(() => {
		if (envBefore === undefined) delete process.env.EXPRESSOTS_RUNTIME;
		else process.env.EXPRESSOTS_RUNTIME = envBefore;
	});

	function launched(): [string, string[]] {
		// prod clears the screen first; the app launch is the last spawn.
		const call = spawnMock.mock.calls[spawnMock.mock.calls.length - 1];
		return [call[0] as string, call[1] as string[]];
	}

	it("dev runs bun --watch when the project uses Bun and bun is installed", async () => {
		fs.writeFileSync(path.join(tmpDir, "bun.lock"), "{}");
		crossSpawn.sync.mockReturnValue({ status: 0 });

		await runCommand({ command: "dev" });

		const [cmd, args] = launched();
		expect(cmd).toBe("bun");
		expect(args).toEqual(["--watch", "--no-clear-screen", "./src/main.ts"]);
	});

	it("dev keeps tsx when the project uses Bun but bun is not installed", async () => {
		fs.writeFileSync(path.join(tmpDir, "bun.lock"), "{}");
		crossSpawn.sync.mockReturnValue({ status: 1 });

		await runCommand({ command: "dev" });

		expect(launched()[0]).toBe("tsx");
	});

	it("prod runs the compiled entrypoint with bun for a Bun project", async () => {
		fs.writeFileSync(path.join(tmpDir, "bun.lock"), "{}");
		crossSpawn.sync.mockReturnValue({ status: 0 });

		builtWith("dist/src/main.js");
		await runCommand({ command: "prod" });

		const [cmd, args] = launched();
		expect(cmd).toBe("bun");
		expect(args).toHaveLength(1);
		expect(args[0]).toContain("./dist/src/main.js");
	});

	it("--runtime node overrides a Bun project for dev", async () => {
		fs.writeFileSync(path.join(tmpDir, "bun.lock"), "{}");
		crossSpawn.sync.mockReturnValue({ status: 0 });

		await runCommand({ command: "dev", runtime: "node" });

		expect(launched()[0]).toBe("tsx");
	});

	it("--runtime node overrides a Bun project for prod", async () => {
		fs.writeFileSync(path.join(tmpDir, "bun.lock"), "{}");
		crossSpawn.sync.mockReturnValue({ status: 0 });

		builtWith("dist/src/main.js");
		await runCommand({ command: "prod", runtime: "node" });

		expect(launched()[0]).toBe("node");
	});

	it("EXPRESSOTS_RUNTIME=bun selects bun without a Bun lockfile", async () => {
		process.env.EXPRESSOTS_RUNTIME = "bun";

		await runCommand({ command: "dev" });
		expect(launched()[0]).toBe("bun");
		// Explicit choice: no availability probe.
		expect(crossSpawn.sync).not.toHaveBeenCalled();
	});
});

describe("runCommand: build", () => {
	beforeEach(() => {
		fs.writeFileSync(
			path.join(tmpDir, "tsconfig.build.json"),
			JSON.stringify({
				compilerOptions: {
					outDir: "./dist",
					baseUrl: "./src",
					paths: { "@util/*": ["util/*"] },
				},
			}),
		);
		fs.writeFileSync(
			path.join(tmpDir, "package.json"),
			JSON.stringify({ name: "x" }),
		);

		// Stub spawn to simulate tsc actually creating the out dir on
		// success; otherwise the post-build path-alias walker explodes.
		spawnMock.mockImplementation(() => {
			fs.mkdirSync(path.join(tmpDir, "dist"), { recursive: true });
			return makeFakeChildProcess(0);
		});
	});

	it("calls npx tsc -p tsconfig.build.json", async () => {
		await runCommand({ command: "build" });

		expect(spawnMock).toHaveBeenCalledTimes(1);
		const [cmd, args] = spawnMock.mock.calls[0] as [string, string[]];
		// cross-spawn handles the Windows `.cmd` shim resolution
		// internally, so the command we forward is always the bare name.
		expect(cmd).toBe("npx");
		expect(args).toEqual(["tsc", "-p", "tsconfig.build.json"]);
	});

	it("uses bunx tsc when bun.lock is present", async () => {
		fs.writeFileSync(path.join(tmpDir, "bun.lock"), "{}");
		spawnMock.mockImplementation(() => {
			fs.mkdirSync(path.join(tmpDir, "dist"), { recursive: true });
			return makeFakeChildProcess(0);
		});

		await runCommand({ command: "build" });

		const [cmd, args] = spawnMock.mock.calls[0] as [string, string[]];
		expect(cmd).toBe("bunx");
		expect(args).toEqual(["tsc", "-p", "tsconfig.build.json"]);
	});

	it("creates outDir if missing", async () => {
		await runCommand({ command: "build" });

		expect(fs.existsSync(path.join(tmpDir, "dist"))).toBe(true);
	});

	it("aborts build when tsconfig.build.json is missing", async () => {
		fs.unlinkSync(path.join(tmpDir, "tsconfig.build.json"));
		const exitSpy = jest.spyOn(process, "exit").mockImplementation(((
			code?: number,
		) => {
			throw new Error(`exit:${code}`);
		}) as never);

		await expect(runCommand({ command: "build" })).rejects.toThrow(
			/exit:1/,
		);

		exitSpy.mockRestore();
	});

	it("aborts build when tsconfig.build.json is malformed", async () => {
		fs.writeFileSync(path.join(tmpDir, "tsconfig.build.json"), "{not json");
		const exitSpy = jest.spyOn(process, "exit").mockImplementation(((
			code?: number,
		) => {
			throw new Error(`exit:${code}`);
		}) as never);

		await expect(runCommand({ command: "build" })).rejects.toThrow(
			/exit:1/,
		);

		exitSpy.mockRestore();
	});

	it("aborts build when outDir is missing in tsconfig", async () => {
		fs.writeFileSync(
			path.join(tmpDir, "tsconfig.build.json"),
			JSON.stringify({ compilerOptions: {} }),
		);
		const exitSpy = jest.spyOn(process, "exit").mockImplementation(((
			code?: number,
		) => {
			throw new Error(`exit:${code}`);
		}) as never);

		await expect(runCommand({ command: "build" })).rejects.toThrow(
			/exit:1/,
		);

		exitSpy.mockRestore();
	});
});

describe("runCommand: prod", () => {
	beforeEach(() => {
		fs.writeFileSync(
			path.join(tmpDir, "tsconfig.build.json"),
			JSON.stringify({ compilerOptions: { outDir: "./dist" } }),
		);
	});

	it("invokes node on the compiled entrypoint", async () => {
		// First call clears the screen (cls/clear), second runs node.
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		builtWith("dist/src/main.js");
		await runCommand({ command: "prod" });

		// We expect at least one call where node is invoked with the
		// compiled entrypoint path.
		const nodeCall = spawnMock.mock.calls.find(([cmd]) => {
			return typeof cmd === "string" && /^node$/.test(cmd);
		});
		expect(nodeCall).toBeDefined();
		const [, nodeArgs] = nodeCall as [string, string[]];
		expect(nodeArgs.some((a) => a.includes("./dist/src/main.js"))).toBe(
			true,
		);
	});

	describe("NODE_ENV", () => {
		const before = process.env.NODE_ENV;

		afterEach(() => {
			if (before === undefined) delete process.env.NODE_ENV;
			else process.env.NODE_ENV = before;
		});

		it.each([
			[undefined, "production"],
			["", "production"],
			["development", "production"],
			["production", "production"],
			["staging", "staging"],
		])(
			"%p in the shell starts the app with %p",
			async (shell, expected) => {
				if (shell === undefined) delete process.env.NODE_ENV;
				else process.env.NODE_ENV = shell;
				spawnMock.mockReturnValue(makeFakeChildProcess(0));

				builtWith("dist/src/main.js");
				await runCommand({ command: "prod" });

				const call = spawnMock.mock.calls.find(
					([cmd]) => cmd === "node",
				);
				expect(call?.[2].env.NODE_ENV).toBe(expected);
				// The rest of the environment is still inherited. Windows spells
				// the variable "Path", and only process.env reads it in any case.
				const env = call?.[2].env as NodeJS.ProcessEnv;
				const pathKey = Object.keys(env).find(
					(key) => key.toUpperCase() === "PATH",
				);
				expect(pathKey && env[pathKey]).toBe(process.env.PATH);
			},
		);

		it("dev inherits the environment untouched", async () => {
			delete process.env.NODE_ENV;
			spawnMock.mockReturnValue(makeFakeChildProcess(0));

			await runCommand({ command: "dev", runtime: "node" });

			const call = spawnMock.mock.calls.find(([cmd]) => cmd === "tsx");
			expect(call?.[2].env).toBeUndefined();
		});
	});
});

describe("runCommand: the wrong place", () => {
	const setup = (rootDir?: string): void => {
		fs.writeFileSync(
			path.join(tmpDir, "tsconfig.build.json"),
			JSON.stringify({ compilerOptions: { outDir: "./dist", rootDir } }),
		);
	};
	/** What the command printed on stderr, and that it ended with 1. */
	const refused = async (command: string): Promise<string> => {
		const exit = jest.spyOn(process, "exit").mockImplementation(((
			code: number,
		) => {
			throw new Error(`exit ${code}`);
		}) as never);
		const stderr = jest.spyOn(console, "error").mockImplementation();
		const stdout = jest.spyOn(process.stdout, "write");
		try {
			await expect(runCommand({ command })).rejects.toThrow("exit 1");
			expect(spawnMock).not.toHaveBeenCalled();
			expect(stdout).not.toHaveBeenCalled();
			return stderr.mock.calls.flat().join("\n");
		} finally {
			for (const spy of [exit, stderr, stdout]) spy.mockRestore();
		}
	};

	it("prod without a build says to build, and makes no folder", async () => {
		setup();
		builtWith("src/main.ts");
		const text = await refused("prod");
		expect(text).toContain(path.normalize("dist/src/main.js"));
		expect(text).toMatch(/Fix: expressots build$/);
		expect(fs.existsSync(path.join(tmpDir, "dist"))).toBe(false);
	});

	it("prod without packages and build says to install first", async () => {
		setup();
		builtWith("src/main.ts");
		fs.writeFileSync(
			path.join(tmpDir, "package.json"),
			JSON.stringify({ dependencies: { "@expressots/core": "^5.0.0" } }),
		);
		expect(await refused("prod")).toMatch(/Fix: npm install$/);
	});

	it("prod names the entry point that has no source", async () => {
		setup();
		expect(await refused("prod")).toContain("src/main.ts does not exist");
	});

	it.each([
		["dist/main.js", undefined, `"rootDir": "./src"`],
		["dist/src/main.js", "./src", `"rootDir": "."`],
	])("prod finds the build in %s", async (file, rootDir, fix) => {
		setup(rootDir);
		builtWith("src/main.ts", file);
		expect(await refused("prod")).toContain(fix);
	});

	it.each(["dev", "build"])(
		"%s without node_modules says to install, and keeps the last build",
		async (command) => {
			setup();
			builtWith("dist/src/main.js");
			fs.writeFileSync(
				path.join(tmpDir, "package.json"),
				JSON.stringify({
					dependencies: { "@expressots/core": "^5.0.0" },
				}),
			);
			expect(await refused(command)).toMatch(/Fix: npm install$/);
			expect(fs.existsSync(path.join(tmpDir, "dist/src/main.js"))).toBe(
				true,
			);
		},
	);
});
