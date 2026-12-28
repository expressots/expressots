/**
 * `check` and `inspect` in a v5 preview project: the loader imports the
 * app file, never main.ts, and reports what createApp() knows.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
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
jest.setTimeout(190_000);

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
	it("prints routes with what they validate and the guards that run, `public` only without any", () => {
		const lines = formatV5Report({
			routes: [
				{
					method: "GET",
					path: "/health",
					controller: "Health",
					handler: "check",
					validates: [],
					guards: [],
					interceptors: [],
					public: false,
				},
				{
					method: "GET",
					path: "/me",
					controller: "Users",
					handler: "me",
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
			"Routes (3, 1 public)",
			"  GET   /health  Health.check  public",
			"  GET   /me      Users.me      requireAuth",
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

	it("knows v5 by its core, without `preview` in the config", () => {
		const config = path.join(dir, "expressots.config.ts");
		const text = fs.readFileSync(config, "utf8");
		fs.writeFileSync(config, text.replace(`, preview: "v5"`, ""));
		fs.writeFileSync(
			path.join(dir, "package.json"),
			`{"name":"v5-check","private":true,"dependencies":{"@expressots/core":"^5.0.0"}}`,
		);
		const result = run("check", "--json");
		expect(JSON.parse(result.stdout.trim())).toMatchObject({
			ok: true,
			modules: 1,
			routes: 2,
		});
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
			// Nothing guards the POST either.
			public: 2,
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
		expect(printed).toContain(
			"Fix: add guards, or mark the route { public: true }.",
		);

		// v5 takes an unset NODE_ENV for production; the check does not.
		const unset = { env: { NODE_ENV: undefined } };
		const quiet = runIn(unset, "check");
		expect(
			(quiet.stdout + quiet.stderr).split(warnings[0].summary),
		).toHaveLength(2);
		expect(
			JSON.parse(runIn(unset, "check", "--json").stdout).warnings,
		).toEqual(warnings);

		for (const env of [
			{ EXPRESSOTS_DEV_WARNINGS: "off" },
			{ NODE_ENV: "production" },
		]) {
			const off = runIn({ env }, "check", "--json");
			expect(off.status).toBe(0);
			expect(JSON.parse(off.stdout)).not.toHaveProperty("warnings");
		}
	}, 370_000);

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
			"GET /api/users (Users.create) can never answer a request.",
		);
		expect(result.stderr).toContain("Delete one, or change its path.");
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
		expect(text.stdout).toContain("Routes (2, 2 public)");
		expect(text.stdout).toMatch(
			/GET\s+\/api\/users\s+Users\.list\s+public/,
		);

		const json = run("inspect", "--json");
		const description = JSON.parse(json.stdout.trim());
		expect(description.version).toBe(1);
		expect(description.routes).toHaveLength(2);
	});

	it("check, inspect and openapi say who can call a route as a request finds it", () => {
		// Every combination of guards on the application, the controller
		// and the route, and of `public`.
		const flags = [false, true];
		const all = flags.flatMap((onApp) =>
			flags.flatMap((onController) =>
				flags.flatMap((onRoute) =>
					flags.map((isPublic) => ({
						onApp,
						onController,
						onRoute,
						isPublic,
					})),
				),
			),
		);
		const say = (on: boolean) => (on ? "[requireAuth()]" : "[]");
		for (const onApp of flags) {
			const mine = all.filter((c) => c.onApp === onApp);
			const controllers = flags.map((onController) => {
				const routes = mine
					.filter((c) => c.onController === onController)
					.map(
						(c, i) =>
							`@GET("/r${i}", { public: ${c.isPublic}, guards: ${say(c.onRoute)} }) r${i}() { return "x"; }`,
					);
				const name = onController ? "Guarded" : "Open";
				return `@controller("/${name}", { guards: ${say(onController)} }) class ${name} { ${routes.join(" ")} }`;
			});
			fs.writeFileSync(
				path.join(dir, "src", "app.ts"),
				`import { GET, controller, createApp, createModule, requireAuth } from "@expressots/core/next";
class Nobody { authenticate() { return undefined; } }
${controllers.join("\n")}
export const app = createApp([createModule([Open, Guarded])], { authenticate: Nobody, guards: ${say(onApp)} });
`,
			);
			fs.writeFileSync(
				path.join(dir, "src", "ask.ts"),
				`import { app } from "./app";
void (async () => {
	const status: Record<string, number> = {};
	for (const { path } of app.describe().routes)
		status[path] = (await app.handler(new Request("http://a.test" + path), {}, { waitUntil() {}, passThroughOnException() {} })).status;
	console.log(JSON.stringify(status));
})();
`,
			);
			const asked = spawnSync(
				process.execPath,
				[require.resolve("tsx/cli"), path.join(dir, "src", "ask.ts")],
				{ cwd: dir, encoding: "utf8", timeout: 60_000 },
			);
			expect(asked.stderr).toBe("");
			const status = JSON.parse(asked.stdout) as Record<string, number>;

			const text = run("inspect").stdout;
			const { routes } = JSON.parse(run("inspect", "--json").stdout) as {
				routes: Array<{ path: string; guards: Array<string> }>;
			};
			run("openapi", "--out", "openapi.json");
			const document = JSON.parse(
				fs.readFileSync(path.join(dir, "openapi.json"), "utf8"),
			) as {
				paths: Record<string, { get: Record<string, unknown> }>;
			};
			const open = Object.values(status).filter((s) => s === 200).length;

			expect(Object.keys(status)).toHaveLength(8);
			expect(JSON.parse(run("check", "--json").stdout)).toMatchObject({
				routes: 8,
				public: open,
			});
			expect(text).toContain(`Routes (8, ${open} public)`);
			for (const { path: at, guards } of routes) {
				const isOpen = status[at] === 200;
				const said = new RegExp(`GET +${at} +\\S+ +(.+)`).exec(text);
				expect({
					at,
					status: status[at],
					describe: guards.length === 0,
					inspect: said?.[1],
					openapi: document.paths[at].get["x-guarded"] === undefined,
				}).toEqual({
					at,
					status: isOpen ? 200 : 401,
					describe: isOpen,
					inspect: isOpen ? "public" : guards.join(", "),
					openapi: isOpen,
				});
			}
			// Each combination is there, not only as many as there are.
			expect(open).toBe(
				mine.filter(
					(c) =>
						!c.onController && !c.onRoute && (c.isPublic || !onApp),
				).length,
			);
		}
	}, 610_000);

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
