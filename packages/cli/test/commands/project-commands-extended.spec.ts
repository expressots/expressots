/**
 * Extended tests for project.commands (tsconfig resolution, path aliases, container dev).
 */

import { EventEmitter } from "events";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const spawnMock = jest.fn();

jest.mock("cross-spawn", () => {
	const fn = (...args: unknown[]) => spawnMock(...args);
	(fn as unknown as { sync: jest.Mock }).sync = jest.fn(
		(...args: unknown[]) => spawnMock(...args),
	);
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

import { devCommand, runCommand } from "../../src/commands/project.commands";
import { envFileArgs } from "../../src/dev/env-file";

let originalCwd: string;
let tmpDir: string;

function makeFakeChildProcess(exitCode: number = 0) {
	const child = new EventEmitter() as EventEmitter & {
		stdout?: EventEmitter;
		stderr?: EventEmitter;
		pid?: number;
	};
	child.stdout = new EventEmitter();
	child.stderr = new EventEmitter();
	child.pid = 4242;
	setImmediate(() => child.emit("close", exitCode));
	return child;
}

beforeEach(() => {
	originalCwd = process.cwd();
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-proj-ext-"));
	process.chdir(tmpDir);
	spawnMock.mockReset();
	loadConfigMock.mockReset();
	loadConfigMock.mockResolvedValue({
		opinionated: true,
		entryPoint: "main",
		sourceRoot: "api",
		scaffoldPattern: "kebab-case",
	});
	jest.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
	process.chdir(originalCwd);
	jest.restoreAllMocks();
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("runCommand extended", () => {
	beforeEach(() => {
		fs.writeFileSync(
			path.join(tmpDir, "tsconfig.build.json"),
			`{
  // project build config
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist"
  }
}`,
		);
		fs.writeFileSync(
			path.join(tmpDir, "tsconfig.base.json"),
			JSON.stringify({
				compilerOptions: {
					baseUrl: "./src",
					paths: { "@util/*": ["util/*"] },
				},
			}),
		);
		fs.writeFileSync(
			path.join(tmpDir, "package.json"),
			JSON.stringify({ name: "alias-test" }),
		);
	});

	it("uses custom sourceRoot for dev entrypoint", async () => {
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		await runCommand({ command: "dev" });

		const args = spawnMock.mock.calls[0][1] as string[];
		expect(args.some((a) => a.endsWith("./api/main.ts"))).toBe(true);
	});

	it("rewrites path aliases during build", async () => {
		spawnMock.mockImplementation(() => {
			const distDir = path.join(tmpDir, "dist", "api", "services");
			fs.mkdirSync(distDir, { recursive: true });
			fs.writeFileSync(
				path.join(distDir, "app.js"),
				'const x = require("@util/helper");',
			);
			return makeFakeChildProcess(0);
		});

		await runCommand({ command: "build" });

		const compiled = fs.readFileSync(
			path.join(tmpDir, "dist", "api", "services", "app.js"),
			"utf-8",
		);
		expect(compiled).not.toContain("@util/");
		expect(compiled).toContain("require(");
		expect(fs.existsSync(path.join(tmpDir, "dist", "package.json"))).toBe(
			true,
		);
	});

	it("uses custom sourceRoot for prod entrypoint", async () => {
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		fs.mkdirSync(path.join(tmpDir, "dist/api"), { recursive: true });
		fs.writeFileSync(path.join(tmpDir, "dist/api/main.js"), "");
		await runCommand({ command: "prod" });

		const nodeCall = spawnMock.mock.calls.find(([cmd]) => cmd === "node");
		expect(nodeCall).toBeDefined();
		const [, nodeArgs] = nodeCall as [string, string[]];
		expect(nodeArgs.some((a) => a.includes("./dist/api/main.js"))).toBe(
			true,
		);
	});

	it.each([
		["the source folder", "./api", "./dist/main.js"],
		["the project", "./", "./dist/api/main.js"],
	])(
		"prod starts the file the build made with %s as rootDir",
		async (_name, rootDir, expected) => {
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.build.json"),
				JSON.stringify({
					compilerOptions: { outDir: "./dist", rootDir },
				}),
			);
			spawnMock.mockImplementation(() => makeFakeChildProcess(0));

			const built = path.join(tmpDir, expected);
			fs.mkdirSync(path.dirname(built), { recursive: true });
			fs.writeFileSync(built, "");
			await runCommand({ command: "prod" });

			const nodeCall = spawnMock.mock.calls.find(
				([cmd]) => cmd === "node",
			) as [string, string[]];
			expect(nodeCall[1].map((one) => path.normalize(one))).toEqual([
				path.normalize(expected),
			]);
		},
	);

	it("ignores unknown commands after printing an error", async () => {
		await expect(runCommand({ command: "nope" })).resolves.toBeUndefined();
	});

	it("skips path-alias rewrite when opinionated mode is disabled", async () => {
		loadConfigMock.mockResolvedValue({
			opinionated: false,
			entryPoint: "main",
			sourceRoot: "src",
			scaffoldPattern: "kebab-case",
		});
		spawnMock.mockImplementation(() => {
			const distDir = path.join(tmpDir, "dist", "src");
			fs.mkdirSync(distDir, { recursive: true });
			fs.writeFileSync(
				path.join(distDir, "app.js"),
				'const x = require("@util/helper");',
			);
			return makeFakeChildProcess(0);
		});

		await runCommand({ command: "build" });

		const compiled = fs.readFileSync(
			path.join(tmpDir, "dist", "src", "app.js"),
			"utf-8",
		);
		expect(compiled).toContain("@util/helper");
	});
});

describe("devCommand container mode", () => {
	it("starts container dev when compose file exists and Docker is healthy", async () => {
		fs.writeFileSync(
			path.join(tmpDir, "docker-compose.development.yml"),
			"services:\n  app:\n    image: node\n",
		);
		fs.writeFileSync(
			path.join(tmpDir, "Dockerfile.development"),
			"FROM node:20\n",
		);

		spawnMock.mockImplementation((cmd: string, args?: string[]) => {
			if (cmd === "docker" && args?.[0] === "info") {
				return { status: 0, error: null, stdout: "", stderr: "" };
			}
			if (cmd === "docker" && args?.[0] === "compose") {
				return { status: 0, error: null, stdout: "", stderr: "" };
			}
			return makeFakeChildProcess(0);
		});

		await devCommand.handler?.({
			_: [],
			$0: "expressots",
			container: true,
			build: false,
			detach: true,
		});

		const composeCall = spawnMock.mock.calls.find(
			([cmd, args]) => cmd === "docker" && args?.[0] === "compose",
		);
		expect(composeCall).toBeDefined();
	});

	it("runs local dev when container flag is false", async () => {
		fs.writeFileSync(
			path.join(tmpDir, "tsconfig.build.json"),
			JSON.stringify({ compilerOptions: { outDir: "./dist" } }),
		);
		spawnMock.mockReturnValue(makeFakeChildProcess(0));

		await devCommand.handler?.({
			_: [],
			$0: "expressots",
			container: false,
		});

		expect(spawnMock).toHaveBeenCalled();
		const [cmd, args] = spawnMock.mock.calls[0] as [string, string[]];
		expect(cmd).toBe("tsx");
		expect(args[0]).toBe("watch");
	});

	const v5 = { "@expressots/core": "^5.0.0" };
	const v4 = { ...v5, "@expressots/adapter-express": "^5.0.0" };
	const compat = { "@expressots/core": "npm:@expressots/compat@^5.0.0" };

	it.each([
		["a project with preview", "v5", v4, undefined, "development"],
		[
			"a v5 project without preview",
			undefined,
			v5,
			undefined,
			"development",
		],
		["a v5 project without preview", undefined, v5, "", "development"],
		["a v5 project without preview", undefined, v5, "staging", "staging"],
		["a v4 project", undefined, v4, undefined, undefined],
		["a project on compat", undefined, compat, undefined, undefined],
		["an unknown project", undefined, {}, undefined, undefined],
	])(
		"starts %s (preview %p, packages %j) with NODE_ENV %p as %p",
		async (_name, preview, dependencies, given, expected) => {
			fs.writeFileSync(
				path.join(tmpDir, "package.json"),
				JSON.stringify({ dependencies }),
			);
			fs.mkdirSync(path.join(tmpDir, "node_modules/@expressots"), {
				recursive: true,
			});
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.build.json"),
				JSON.stringify({ compilerOptions: { outDir: "./dist" } }),
			);
			loadConfigMock.mockResolvedValue({
				opinionated: true,
				entryPoint: "main",
				sourceRoot: "src",
				preview,
			});
			const saved = process.env.NODE_ENV;
			if (given === undefined) delete process.env.NODE_ENV;
			else process.env.NODE_ENV = given;
			let seen: string | undefined;
			spawnMock.mockImplementation((_cmd, _args, options) => {
				seen = (options?.env ?? process.env).NODE_ENV;
				return makeFakeChildProcess(0);
			});
			try {
				await devCommand.handler?.({ _: [], $0: "expressots" });
			} finally {
				process.env.NODE_ENV = saved;
			}
			expect(spawnMock).toHaveBeenCalledTimes(1);
			expect(seen).toBe(expected);
		},
	);

	describe(".env", () => {
		const names = ["NODE_ENV", "FROM_FILE", "FROM_BOTH"];
		const saved = names.map((name) => [name, process.env[name]] as const);

		beforeEach(() => {
			for (const name of names) delete process.env[name];
			fs.writeFileSync(
				path.join(tmpDir, "tsconfig.build.json"),
				JSON.stringify({ compilerOptions: { outDir: "./dist" } }),
			);
		});

		afterEach(() => {
			for (const [name, value] of saved) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
		});

		/** What an application started by `dev` has in its environment. */
		async function startDev(
			dependencies: Record<string, string>,
			preview?: string,
		): Promise<Record<string, string>> {
			fs.writeFileSync(
				path.join(tmpDir, "package.json"),
				JSON.stringify({ dependencies }),
			);
			fs.mkdirSync(path.join(tmpDir, "node_modules/@expressots"), {
				recursive: true,
			});
			loadConfigMock.mockResolvedValue({
				opinionated: true,
				entryPoint: "main",
				sourceRoot: "src",
				preview,
			});
			spawnMock.mockImplementation(() => makeFakeChildProcess(0));
			await devCommand.handler?.({
				_: [],
				$0: "expressots",
				runtime: "node",
			});
			const [, args] = spawnMock.mock.calls[0] as [string, string[]];
			// Node itself reads the file, with the flags that tsx passes on.
			const flags = args.filter((arg) => arg.startsWith("--env-file"));
			const { status, stdout } = jest
				.requireActual<typeof import("child_process")>("child_process")
				.spawnSync(
					process.execPath,
					[...flags, "-p", "JSON.stringify(process.env)"],
					{
						encoding: "utf8",
						env: process.env,
						timeout: 60_000,
						killSignal: "SIGKILL",
					},
				);
			expect(status).toBe(0);
			return JSON.parse(stdout.slice(stdout.indexOf("{")));
		}

		const writeEnv = (text: string): void =>
			fs.writeFileSync(path.join(tmpDir, ".env"), text);

		it("reaches a v5 application, and the shell wins", async () => {
			writeEnv("FROM_FILE=file\nFROM_BOTH=file\n");
			process.env.FROM_BOTH = "shell";

			expect(await startDev(v5)).toMatchObject({
				FROM_FILE: "file",
				FROM_BOTH: "shell",
				NODE_ENV: "development",
			});
		}, 70_000);

		it.each([
			[undefined, "staging"],
			["test", "test"],
			["", "development"],
		])(
			"with NODE_ENV=staging and %p in the shell gives %p",
			async (given, expected) => {
				writeEnv("NODE_ENV=staging\n");
				if (given !== undefined) process.env.NODE_ENV = given;

				expect((await startDev(v5)).NODE_ENV).toBe(expected);
			},
			70_000,
		);

		it("may be missing", async () => {
			expect((await startDev(v5)).NODE_ENV).toBe("development");
		}, 70_000);

		it.each([
			["a v4 project", v4, undefined, undefined],
			["a project on compat", compat, undefined, undefined],
			["a v4 project with a part on v5", v4, "v5", "development"],
		])(
			"is left to %s",
			async (_name, dependencies, preview, nodeEnv) => {
				writeEnv("FROM_FILE=file\nNODE_ENV=staging\n");

				const env = await startDev(dependencies, preview);

				expect(env.FROM_FILE).toBeUndefined();
				expect(env.NODE_ENV).toBe(nodeEnv);
			},
			70_000,
		);

		it("is read by every Node 22, with a file or without", () => {
			expect(envFileArgs("22.8.0")).toEqual([]);
			writeEnv("");
			expect(envFileArgs("22.8.0")).toEqual(["--env-file=.env"]);
			for (const version of ["22.9.0", "24.0.0"])
				expect(envFileArgs(version)).toEqual([
					"--env-file-if-exists=.env",
				]);
		});
	});
});
