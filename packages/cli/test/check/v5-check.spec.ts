/**
 * `check` and `inspect` in a v5 preview project: the loader imports the
 * app file, never main.ts, and reports what createApp() knows.
 */

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	buildV5LoadCommand,
	describeV5Failure,
	describeV5Pass,
	v5AppFile,
} from "../../src/check/cli";
import { describeFailure, findApp } from "../../src/check/v5-loader";
import { formatV5Report } from "../../src/inspect/v5-report";

// The end-to-end tests below start the CLI, and through it tsx, once or
// twice each: on a busy machine that takes longer than Jest's 5 seconds.
jest.setTimeout(90_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");
const CORE = path.resolve(__dirname, "../../../core");
const BIN = path.resolve(__dirname, "../../node_modules/.bin");

const app = { describe: () => ({}), handler: () => undefined };

describe("findApp", () => {
	it("finds the one exported application, named or default", () => {
		expect(findApp({ app }, "src/app.ts")).toBe(app);
		expect(findApp({ default: app, app }, "src/app.ts")).toBe(app);
		// A CommonJS module imported with import(): exports under default.
		expect(findApp({ default: { app, other: 1 } }, "src/app.ts")).toBe(app);
	});

	it("explains a file with no application, or two", () => {
		expect(findApp({ x: 1 }, "src/app.ts")).toMatchObject({
			name: "CheckError",
			summary: expect.stringContaining(
				"src/app.ts exports no application",
			),
		});
		const other = { describe: () => ({}), handler: () => undefined };
		expect(findApp({ a: app, b: other }, "src/app.ts")).toMatchObject({
			summary: expect.stringContaining("exports 2 applications (a, b)"),
		});
	});
});

describe("describeFailure", () => {
	it("keeps a framework error's code and details", () => {
		const error = Object.assign(
			new Error("A needs B, but nothing provides it."),
			{
				name: "FrameworkError",
				code: "EXP1001",
				details: {
					requestedBy: "A",
					dependencyChain: ["A", "B"],
					fix: "Mark B",
				},
			},
		);
		expect(describeFailure(error)).toEqual({
			name: "FrameworkError",
			summary: "A needs B, but nothing provides it.",
			message: "A needs B, but nothing provides it.",
			code: "EXP1001",
			requestedBy: "A",
			dependencyChain: ["A", "B"],
			fix: "Mark B",
		});
		expect(describeFailure("text")).toEqual({
			name: "Error",
			summary: "text",
			message: "text",
		});
	});
});

describe("v5 check helpers", () => {
	it("loads <sourceRoot>/app.ts unless --app names a file", () => {
		expect(v5AppFile("src")).toBe("./src/app.ts");
		expect(v5AppFile("src", "./src/server.ts")).toBe("./src/server.ts");
	});

	it("runs the loader with tsx, or Bun", () => {
		const node = buildV5LoadCommand(
			"node",
			"./src/app.ts",
			"check",
			os.tmpdir(),
		);
		expect(node.command).toBe("tsx");
		expect(node.args.slice(1)).toEqual(["./src/app.ts", "check"]);
		expect(path.basename(node.args[0])).toBe("v5-loader.js");
		expect(
			buildV5LoadCommand("bun", "./src/app.ts", "inspect").command,
		).toBe("bun");
	});

	it("passes the project's .env, only when there is one", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-env-"));
		const sub = path.join(root, "src");
		const flags = (runtime: "node" | "bun", cwd: string) =>
			buildV5LoadCommand(runtime, "./app.ts", "check", cwd).args.slice(
				0,
				-3,
			);
		try {
			fs.mkdirSync(sub);
			fs.writeFileSync(path.join(root, "expressots.config.ts"), "");
			expect(flags("node", root)).toEqual([]);
			expect(flags("bun", sub)).toEqual([]);

			fs.writeFileSync(path.join(root, ".env"), "");
			// Not the .env of the folder the command runs in: `dev` reads
			// the project's.
			fs.writeFileSync(path.join(sub, ".env"), "");
			const above = `--env-file=${path.join("..", ".env")}`;
			expect(flags("node", root)).toEqual(["--env-file=.env"]);
			expect(flags("node", sub)).toEqual([above]);
			// Bun reads the .env of the folder it runs in by itself.
			expect(flags("bun", root)).toEqual([]);
			expect(flags("bun", sub)).toEqual([above]);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it("says what passed, and prints a failure once", () => {
		expect(
			describeV5Pass({
				ok: true,
				durationMs: 12,
				modules: 1,
				controllers: 2,
				routes: 3,
				public: 1,
				providers: 4,
			}),
		).toBe(
			"Check passed in 12 ms: 1 module, 2 controllers, 3 routes (1 public), 4 providers.",
		);
		expect(
			describeV5Failure({
				ok: false,
				error: {
					name: "FrameworkError",
					code: "EXP1009",
					summary: "GET /a is answered by both A.x and B.y.",
					message:
						"GET /a is answered by both A.x and B.y.\n  Code: EXP1009",
				},
			}),
		).toEqual([
			"Check failed: GET /a is answered by both A.x and B.y.\n  Code: EXP1009",
		]);
		expect(
			describeV5Failure({
				ok: false,
				error: {
					name: "Error",
					code: "EXP1",
					summary: "x",
					message: "x",
				},
			}),
		).toEqual(["Check failed: EXP1 x"]);
	});
});

describe("formatV5Report", () => {
	it("prints routes with what they validate, their guards, and the public ones", () => {
		const lines = formatV5Report({
			routes: [
				{
					method: "GET",
					path: "/health",
					controller: "Health",
					handler: "check",
					validates: [],
					guards: ["requireAuth"],
					interceptors: [],
					public: true,
				},
				{
					method: "POST",
					path: "/users",
					controller: "Users",
					handler: "create",
					validates: ["body"],
					guards: ["requireAuth"],
					interceptors: ["Timing"],
					public: false,
				},
			],
			providers: [
				{ token: "Repo", scope: "application", module: "provide" },
			],
			modules: [
				{
					name: "UserModule",
					controllers: ["Users"],
					providers: [],
					imports: [],
				},
				{
					name: "createApp",
					controllers: [],
					providers: [],
					imports: ["UserModule"],
				},
			],
			listeners: [
				{ event: "Created", listener: "OnCreated", priority: 0 },
			],
			middleware: [],
			authenticator: "Tokens",
		});
		expect(lines).toEqual([
			"Routes (2, 1 public)",
			"  GET   /health  Health.check  public",
			"  POST  /users   Users.create  body · requireAuth · Timing",
			"Providers (1)",
			"  Repo  application  provide",
			"Modules (1)",
			"  UserModule  Users",
			"Events",
			"  Created -> OnCreated (0)",
			"Authenticator: Tokens",
		]);
	});
});

describe("expressots check and inspect in a v5 project", () => {
	let dir: string;

	const APP = `import { GET, POST, controller, createApp, createModule, inject, provideSingleton } from "@expressots/core/next";
import { z } from "zod";

@provideSingleton()
export class Repo {
    list(): Array<string> { return []; }
}

@controller("/users")
export class Users {
    private readonly repo = inject(Repo);
    @GET("/", { public: true })
    list(): Array<string> { return this.repo.list(); }
    @POST("/", { body: z.object({ name: z.string() }) })
    create({ body }: { body: { name: string } }): { name: string } { return body; }
}

export const app = createApp(createModule([Users]), { prefix: "/api" });
`;

	const run = (...args: Array<string>) => runIn({}, ...args);

	const runIn = (
		{ cwd = dir, env = {} }: { cwd?: string; env?: NodeJS.ProcessEnv },
		...args: Array<string>
	) =>
		spawnSync(process.execPath, [CLI, ...args], {
			cwd,
			encoding: "utf8",
			env: {
				...process.env,
				...env,
				PATH: `${BIN}${path.delimiter}${process.env.PATH ?? ""}`,
			},
			timeout: 60_000,
		});

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-v5-check-"));
		fs.mkdirSync(path.join(dir, "src"));
		fs.mkdirSync(path.join(dir, "node_modules", "@expressots"), {
			recursive: true,
		});
		// "junction" makes a directory link on Windows without admin rights.
		fs.symlinkSync(
			CORE,
			path.join(dir, "node_modules", "@expressots", "core"),
			"junction",
		);
		fs.symlinkSync(
			fs.realpathSync(path.join(CORE, "node_modules", "zod")),
			path.join(dir, "node_modules", "zod"),
			"junction",
		);
		fs.writeFileSync(
			path.join(dir, "package.json"),
			`{"name":"v5-check","private":true}`,
		);
		fs.writeFileSync(
			path.join(dir, "tsconfig.json"),
			`{"compilerOptions":{"target":"ES2022","module":"node16","moduleResolution":"node16","strict":true}}`,
		);
		fs.writeFileSync(
			path.join(dir, "expressots.config.ts"),
			`export default { entryPoint: "main", sourceRoot: "src", scaffoldPattern: "kebab-case", opinionated: true, preview: "v5" };\n`,
		);
		fs.writeFileSync(path.join(dir, "src", "app.ts"), APP);
		// main.ts would listen: the check must never run it.
		fs.writeFileSync(
			path.join(dir, "src", "main.ts"),
			`throw new Error("main.ts ran");\n`,
		);
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("passes, with the counts, without running main.ts", () => {
		const result = run("check", "--json");
		expect(result.stderr).not.toContain("main.ts ran");
		const outcome = JSON.parse(result.stdout.trim());
		expect(outcome).toMatchObject({
			ok: true,
			modules: 1,
			controllers: 1,
			routes: 2,
			public: 1,
			// Repo, and the EventEmitter createApp() always provides.
			providers: 2,
		});
		expect(result.status).toBe(0);
	});

	it("runs no provider's bootstrap(), and its help says so", () => {
		const file = path.join(dir, "src", "app.ts");
		fs.writeFileSync(
			file,
			fs
				.readFileSync(file, "utf8")
				.replace(
					"export class Repo {",
					`export class Repo {\n    bootstrap(): void { throw new Error("wrong password"); }`,
				),
		);
		expect(run("check").status).toBe(0);
		expect(run("check", "--help").stdout).toContain(
			"Not covered: no provider's bootstrap() runs",
		);
	});

	it("warns of a controller in a file nobody imports, and passes", () => {
		expect(JSON.parse(run("check", "--json").stdout)).not.toHaveProperty(
			"warnings",
		);
		fs.writeFileSync(
			path.join(dir, "src", "report.controller.ts"),
			`import { GET, controller } from "@expressots/core/next";

@controller("/reports")
export class ReportController {
    @GET("/") list(): number { return 1; }
}
`,
		);
		const json = run("check", "--json");
		expect(json.status).toBe(0);
		const outcome = JSON.parse(json.stdout);
		expect(outcome).toMatchObject({
			ok: true,
			controllers: 1,
			warnings: [
				{
					code: "EXP4002",
					fix: expect.stringContaining("Add ReportController to"),
					controllers: [
						{
							name: "ReportController",
							file: "src/report.controller.ts",
						},
					],
				},
			],
		});
		expect(outcome).not.toHaveProperty("listed");

		const text = run("check");
		expect(text.status).toBe(0);
		expect(text.stdout).toContain("Check passed");
		expect(text.stdout).toContain(
			"Warning: ReportController is in no module of this application",
		);
		expect(text.stdout).toContain("src/report.controller.ts:");
		expect(text.stdout).toMatch(/ {2}Fix: .+\n {2}Code: EXP4002\n/);
	});

	it("has the application's own warning in --json, and prints it once without", () => {
		const file = path.join(dir, "src", "app.ts");
		fs.writeFileSync(
			file,
			fs
				.readFileSync(file, "utf8")
				.replace(
					"export const app",
					`@provideSingleton()
class Auth {
    authenticate(): undefined { return undefined; }
}

export const app`,
				)
				.replace(
					`{ prefix: "/api" }`,
					`{ prefix: "/api", authenticate: Auth }`,
				),
		);
		const json = run("check", "--json");
		expect(json.status).toBe(0);
		expect(json.stdout.trim().split("\n")).toHaveLength(1);
		const { warnings } = JSON.parse(json.stdout);
		expect(warnings).toEqual([
			{
				summary:
					"These routes change data and no guard protects them: POST /api/users.",
				why: expect.any(String),
				fix: expect.stringContaining("Add guards to the route"),
			},
		]);

		// createApp() decides for itself when to print it: the two must agree.
		const text = run("check");
		expect(text.status).toBe(0);
		const printed = text.stdout + text.stderr;
		expect(printed.split(warnings[0].summary)).toHaveLength(2);
		// The first letter apart: it says "Fix: add guards ...".
		expect(printed).toContain(warnings[0].fix.slice(1));

		for (const env of [
			{ EXPRESSOTS_DEV_WARNINGS: "off" },
			{ NODE_ENV: "production" },
		]) {
			const off = runIn({ env }, "check", "--json");
			expect(off.status).toBe(0);
			expect(JSON.parse(off.stdout)).not.toHaveProperty("warnings");
		}
	});

	it("counts a controller listed beside modules, and does not warn of it", () => {
		fs.writeFileSync(
			path.join(dir, "src", "health.controller.ts"),
			`import { GET, controller } from "@expressots/core/next";

@controller("/health")
export class HealthController {
    @GET("/", { public: true }) check(): string { return "up"; }
}
`,
		);
		const file = path.join(dir, "src", "app.ts");
		fs.writeFileSync(
			file,
			`import { HealthController } from "./health.controller";\n${APP.replace(
				"createApp(createModule([Users])",
				"createApp([createModule([Users]), HealthController]",
			)}`,
		);
		const check = run("check", "--json");
		expect(check.status).toBe(0);
		const outcome = JSON.parse(check.stdout);
		expect(outcome).toMatchObject({ ok: true, modules: 2, controllers: 2 });
		expect(outcome).not.toHaveProperty("warnings");

		const { stdout } = run("inspect");
		expect(stdout).toContain("Modules (2)");
		expect(stdout).toMatch(/createApp\s+HealthController/);
		expect(stdout).toMatch(/GET\s+\/api\/health\s+HealthController\.check/);
	});

	it("fails with EXP1001 and its chain when nothing provides a dependency", () => {
		const source = fs.readFileSync(path.join(dir, "src", "app.ts"), "utf8");
		fs.writeFileSync(
			path.join(dir, "src", "app.ts"),
			source.replace("@provideSingleton()\n", ""),
		);
		const result = run("check", "--json");
		expect(result.status).toBe(1);
		expect(JSON.parse(result.stdout.trim()).error).toMatchObject({
			code: "EXP1001",
			requestedBy: "Users",
			dependencyChain: ["Users", "Repo"],
		});
	});

	it("fails with EXP1009 when two routes answer the same request", () => {
		const source = fs.readFileSync(path.join(dir, "src", "app.ts"), "utf8");
		fs.writeFileSync(
			path.join(dir, "src", "app.ts"),
			source.replace(`@POST("/", {`, `@GET("/", {`),
		);
		const result = run("check");
		expect(result.status).toBe(1);
		expect(result.stderr).toContain(
			"Check failed: GET /api/users is answered by both Users.list and Users.create.",
		);
	});

	it("names the problem when the app file exports no application", () => {
		fs.writeFileSync(
			path.join(dir, "src", "server.ts"),
			`export const port = 3000;\n`,
		);
		const result = run("check", "--app", "./src/server.ts", "--json");
		expect(result.status).toBe(1);
		expect(JSON.parse(result.stdout.trim()).error.summary).toContain(
			"./src/server.ts exports no application",
		);
	});

	it("inspect prints describe(), and --json prints it unchanged", () => {
		const text = run("inspect");
		expect(text.status).toBe(0);
		expect(text.stdout).toContain("Routes (2, 1 public)");
		expect(text.stdout).toMatch(
			/GET\s+\/api\/users\s+Users\.list\s+public/,
		);

		const json = run("inspect", "--json");
		const description = JSON.parse(json.stdout.trim());
		expect(description.version).toBe(1);
		expect(description.routes).toHaveLength(2);
	});

	describe("with an app.ts that checks its environment", () => {
		const SECRET = "s3cret-from-dotenv";

		beforeEach(() => {
			fs.appendFileSync(
				path.join(dir, "src", "app.ts"),
				`if (!process.env.API_KEY) throw new Error("API_KEY is missing");
if (process.env.API_KEY === "${SECRET}-wrong") throw new Error("API_KEY is wrong");
`,
			);
		});

		const writeEnv = (value: string): void =>
			fs.writeFileSync(path.join(dir, ".env"), `API_KEY=${value}\n`);

		it.each([["check"], ["inspect"]])(
			"%s passes with a good .env, and prints none of it",
			(command) => {
				writeEnv(SECRET);
				for (const flags of [[], ["--json"]]) {
					const result = run(command, ...flags);
					expect(result.status).toBe(0);
					expect(result.stdout + result.stderr).not.toContain(SECRET);
				}
			},
		);

		it.each([["check"], ["inspect"]])(
			"%s fails on a wrong value in .env, without printing it",
			(command) => {
				writeEnv(`${SECRET}-wrong`);
				const result = run(command, "--json");
				expect(result.status).toBe(1);
				expect(JSON.parse(result.stdout.trim()).error.summary).toBe(
					"API_KEY is wrong",
				);
				expect(result.stdout + result.stderr).not.toContain(SECRET);
			},
		);

		it.each([["check"], ["inspect"]])(
			"%s without a .env reports the application's error alone",
			(command) => {
				const text = run(command);
				expect(text.status).toBe(1);
				expect(text.stderr.trim()).toBe(
					"Check failed: API_KEY is missing",
				);
				const json = run(command, "--json");
				expect(JSON.parse(json.stdout.trim()).error).toEqual({
					name: "Error",
					summary: "API_KEY is missing",
					message: "API_KEY is missing",
				});
				expect(json.stderr).toBe("");
			},
		);

		it("lets a variable already set win over .env", () => {
			writeEnv(`${SECRET}-wrong`);
			const result = runIn({ env: { API_KEY: "shell" } }, "check");
			expect(result.status).toBe(0);
		});

		it("reads the project's .env from a subfolder, with --app", () => {
			writeEnv(SECRET);
			const result = runIn(
				{ cwd: path.join(dir, "src") },
				"check",
				"--app",
				"./app.ts",
			);
			expect(result.stderr).toBe("");
			expect(result.status).toBe(0);
		});
	});
});
