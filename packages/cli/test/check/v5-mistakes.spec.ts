/**
 * The wiring mistakes of a v5 project that core lets pass or does not name,
 * each made in a small application in both decorator modes, and what must
 * not be taken for one.
 */

import { spawn } from "node:child_process";
import { within } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	compatInPlaceOfCore,
	explainFailure,
	framesOf,
} from "../../src/check/v5-failure";
import {
	meantKey,
	statusMistakes,
	wiringMistakes,
	type Mistake,
} from "../../src/check/v5-mistakes";
import { ProjectSource } from "../../src/check/v5-source";

// Every test below starts tsx, or the CLI and through it tsx.
jest.setTimeout(90_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");
const LOADER = path.resolve(__dirname, "../../bin/check/v5-loader.js");
const CORE = path.resolve(__dirname, "../../../core");
const TSX = path.resolve(__dirname, "../../node_modules/tsx/dist/cli.mjs");
const TEMPLATE = path.resolve(__dirname, "../../../../templates/v5-preview");

const dirs: Array<string> = [];
afterAll(() => {
	for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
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

function link(dir: string): void {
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

const MODES = ["standard", "legacy"] as const;
type Mode = (typeof MODES)[number];

const CONFIG = `export default { sourceRoot: "src", preview: "v5" };\n`;
const tsconfig = (mode: Mode): string =>
	JSON.stringify({
		compilerOptions: {
			target: "ES2022",
			module: "Node16",
			moduleResolution: "Node16",
			experimentalDecorators: mode === "legacy",
		},
	});

/** A project with this code in `src/app.ts`, below one line of imports. */
function project(mode: Mode, code: string): string {
	const dir = folder({
		"package.json": `{"name":"v5-mistakes","private":true}`,
		"expressots.config.ts": CONFIG,
		"tsconfig.json": tsconfig(mode),
		"src/app.ts": `import { GET, POST, combineModules, controller, createApp, createModule, inject, onEvent, provide, provideSingleton, token } from "@expressots/core";\n${code}`,
	});
	link(dir);
	return dir;
}

interface Outcome {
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

function run(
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
async function check(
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
const inBothModes = (code: string) =>
	Promise.all(MODES.map((mode) => check(project(mode, code))));

describe("an application that is created and cannot work", () => {
	it("fails with every mistake in it, each with its place and its fix", async () => {
		const code = `
class Repo { list() { return [1]; } }
const DB = token<object>("DB");

class Forgotten {
	@GET("/", { public: true })
	get() { return 1; }
}

@provide()
class Service {
	constructor(private repo: Repo, readonly size = 3) {}
}

class Base {
	constructor(readonly repo: Repo) {}
}

@controller("/child")
class Child extends Base {
	@GET("/", { public: true, status: 99 })
	get() { return inject(Service); }
}

export const app = createApp([
	createModule([Repo, Forgotten, Service, Child, { provide: DB, useClas: Repo }] as never, { name: "Shop" }),
]);
`;
		for (const { outcome } of await inBothModes(code)) {
			expect(outcome.ok).toBe(false);
			expect(outcome.error).toMatchObject({
				code: "EXP1016",
				requestedBy: "src/app.ts:6",
				half: "v5",
			});
			const { message } = outcome.error!;
			expect(message.split("\n\n")).toHaveLength(5);
			for (const text of [
				"Forgotten has routes and no @controller(), so they answer 404.",
				'Fix: Write @controller("/path") above "class Forgotten".',
				"Shop provides DB without a class, a value or a factory.",
				'Fix: Write { provide: DB, useClass: ... } in place of "useClas".',
				"The constructor of Service asks for repo, and gets undefined.\n  Requested by: src/app.ts:12",
				'Fix: Remove the parameter "private repo: Repo", and write in the class: private readonly repo = inject(Repo);',
				"The constructor of Child, which Base has, asks for repo",
				"GET /child (Child.get) has the status 99, which no response can have.",
				"Code: EXP4006",
				"Code: EXP1002",
			])
				expect(message).toContain(text);
		}
	});

	it("passes with a warning for what may be meant", async () => {
		const code = `
const DB = token<Promise<number>>("DB");
const KEY = token<string>("KEY");

@controller("/empty")
class Empty {}

@controller("/probe")
class Probe {
	private readonly db = inject(DB);
	@GET("/", { public: true })
	async get() { return this.db; }
}

export const app = createApp([
	createModule([Empty, Probe,
		{ provide: DB, useFactory: async () => { throw new Error("no database"); } },
		{ provide: KEY, useValue: "key", scop: "request" },
	] as never, { name: "Shop" }),
]);
`;
		for (const { outcome, printed } of await inBothModes(code)) {
			expect(outcome).toMatchObject({ ok: true, routes: 1 });
			expect(outcome.warnings).toEqual([
				expect.objectContaining({
					code: "EXP1016",
					summary:
						"The factory of DB in Shop gives a promise, and so does inject(DB).",
				}),
				expect.objectContaining({
					summary:
						'Shop provides KEY with "scop", which does nothing.',
					fix: 'Write "scope" in place of "scop".',
				}),
				expect.objectContaining({
					summary:
						"Empty is a controller without a route, so it answers nothing.",
					file: "src/app.ts:6",
				}),
			]);
			expect(printed).toContain("Warning: The factory of DB in Shop");
		}
	});
});

describe("an application that is not created", () => {
	const probe = (field: string): string => `
@controller("/probe")
class Probe {
	private readonly it = inject(${field});
	@GET("/", { public: true })
	get() { return this.it; }
}
`;

	it.each([
		[
			"a parameter used in the constructor",
			`
class Repo { list() { return [1]; } }
@provideSingleton()
class Service { readonly n: number; constructor(repo: Repo) { this.n = repo.list().length; } }
${probe("Service as never")}
export const app = createApp([createModule([Probe])]);
`,
			{
				code: "EXP1002",
				summary:
					"The constructor of Service asks for repo, and gets undefined.",
				requestedBy: "src/app.ts:5",
			},
		],
		[
			"a constructor that throws",
			`
@provideSingleton()
class Service { constructor() { throw new Error("no licence key"); } }
${probe("Service")}
export const app = createApp([createModule([Probe])]);
`,
			{
				summary: "Service cannot be created: no licence key",
				requestedBy: "src/app.ts:4",
			},
		],
		[
			"a factory that throws",
			`
const DB = token<object>("DB");
${probe("DB")}
export const app = createApp([createModule([Probe,
	{ provide: DB, useFactory: () => { throw new Error("no url"); } },
])]);
`,
			{
				summary: "The factory of DB throws: no url",
				requestedBy: "src/app.ts:13",
			},
		],
		[
			"an injected provider without a way to make it",
			`
const DB = token<object>("DB");
${probe("DB")}
export const app = createApp([createModule([Probe, { provide: DB }] as never)]);
`,
			{
				code: "EXP1016",
				requestedBy: "src/app.ts:12",
				fix: "Write { provide: DB, useClass: ... }, or useValue or useFactory: () => ... .",
			},
		],
		[
			"a second list",
			`
class Service {}
${probe("Service")}
export const app = createApp([createModule([Service], [Probe] as never)]);
`,
			{
				code: "EXP4006",
				requestedBy: "src/app.ts:12",
				fix: "Write them in one list: createModule([UserController, UserService]).",
			},
		],
		[
			"an instance as authenticate",
			`
class Auth { async authenticate() { return null; } }
export const app = createApp([createModule([])], {
	authenticate: new Auth() as never,
});
`,
			{ code: "EXP1007", fix: "Write authenticate: Auth, without new." },
		],
		[
			"an instance as authenticate, whose field injects",
			`
class Tokens {}
class Auth { readonly tokens = inject(Tokens); async authenticate() { return null; } }
export const app = createApp([createModule([])], {
	authenticate: new Auth() as never,
});
`,
			{
				code: "EXP1007",
				requestedBy: "src/app.ts:6",
				fix: "Write authenticate: Auth, without new.",
			},
		],
	])("names %s", async (_, code, expected) => {
		for (const { outcome } of await inBothModes(code)) {
			expect(outcome.ok).toBe(false);
			expect(outcome.error).toMatchObject(expected);
		}
	});

	it("leaves an error alone that says all there is", async () => {
		const [{ outcome }] = await inBothModes(`
class Nowhere {}
throw new Error("not mine");
`);
		expect(outcome.error).toMatchObject({ summary: "not mine" });
		expect(outcome.error).not.toHaveProperty("fix");
	});
});

describe("what is no mistake", () => {
	it("values, factories, tokens and combined modules, and classes that only look wrong", async () => {
		const code = `
const URL_ = token<string>("URL");
const POOL = token<{ size: number }>("POOL");
const LATER = token<{ then?: undefined; at: number }>("LATER");
abstract class Clock { abstract now(): number; }
class SystemClock extends Clock { now() { return 1; } }
class Created { constructor(readonly id: string) {} }

@provideSingleton()
class Optional { constructor(readonly size?: number, readonly name = "x", ...rest: Array<string>) {} }

class Crud {
	@GET("/all", { public: true })
	list() { return []; }
}

@controller("/users")
class Users extends Crud {
	private readonly optional = inject(Optional);
	private readonly clock = inject(Clock);
	private readonly pool = inject(POOL);
	@GET("/", { public: true, status: 203 })
	first() { return []; }
	@POST("/", { public: true, status: 303 })
	add() { return [this.optional.size, this.clock.now(), this.pool.size]; }
}

@onEvent(Created)
@controller("/events")
class Listening {
	handle() {}
}

const Shared = createModule([
	{ provide: URL_, useValue: "x" },
	{ provide: Clock, useClass: SystemClock },
	{ provide: POOL, useFactory: () => ({ size: inject(URL_).length }), scope: "application" },
	{ provide: LATER, useValue: { at: 1 } },
	Optional,
] as never);
export const app = createApp([combineModules(Shared, createModule([Users, Listening]))]);
`;
		for (const { outcome, printed } of await inBothModes(code)) {
			expect(outcome.error?.message).toBeUndefined();
			expect(outcome).toMatchObject({ ok: true });
			expect(outcome).not.toHaveProperty("warnings");
			expect(printed).not.toContain("Warning");
		}
	});

	it("the starter, and all that generate adds to it", async () => {
		const env = {
			ADMIN_TOKEN: "a".repeat(40),
			MEMBER_TOKEN: "b".repeat(40),
		};
		const starter = (): string => {
			const dir = folder({});
			fs.cpSync(TEMPLATE, dir, {
				recursive: true,
				filter: (from) => path.basename(from) !== "node_modules",
			});
			link(dir);
			return dir;
		};
		const dir = starter();
		const plain = check(starter(), env);
		for (const [schematic, name] of [
			["service", "invoice"],
			["controller", "billing/report"],
			["usecase", "billing/pay"],
			["dto", "billing/pay"],
			["module", "stock"],
			["provider", "mailer"],
			["entity", "order"],
			["interceptor", "trace"],
			["event", "order-paid"],
			["handler", "order-paid"],
			["guard", "owner"],
		]) {
			const { status, stdout, stderr } = await run(
				[CLI, "generate", schematic, name],
				dir,
			);
			expect([schematic, status, stdout + stderr]).toEqual([
				schematic,
				0,
				expect.any(String),
			]);
		}
		const [before, after] = await Promise.all([plain, check(dir, env)]);
		for (const { outcome } of [before, after]) {
			expect(outcome).toMatchObject({ ok: true });
			expect(outcome).not.toHaveProperty("warnings");
		}
		expect(after.outcome.routes).toBeGreaterThan(before.outcome.routes!);
	});
});

describe("compat in the place of core", () => {
	const withCore = (name: string, declared: string, lock?: string) =>
		folder({
			"package.json": JSON.stringify({
				dependencies: { "@expressots/core": declared },
			}),
			"expressots.config.ts": CONFIG,
			"tsconfig.json": tsconfig("standard"),
			"src/app.ts": `import { createApp } from "@expressots/core";\nexport const app = createApp([]);\n`,
			"node_modules/@expressots/core/package.json": JSON.stringify({
				name,
				version: "5.0.0",
				main: "index.js",
			}),
			"node_modules/@expressots/core/index.js": "",
			...(lock && { [lock]: "" }),
		});

	it.each([
		[undefined, "npm install"],
		["pnpm-lock.yaml", "pnpm add"],
		["yarn.lock", "yarn add"],
		["bun.lock", "bun add"],
	])("with %s: the fix is %s", (lock, command) => {
		const dir = withCore("@expressots/compat", "^5.0.0", lock);
		expect(
			compatInPlaceOfCore(path.join(dir, "src/app.ts"), dir),
		).toMatchObject({
			code: "EXP4022",
			file: "node_modules/@expressots/core/package.json",
			fix: `Run ${command} "@expressots/core@^5.0.0".`,
		});
	});

	it("is said by check, with its code", async () => {
		const dir = withCore("@expressots/compat", "^5.0.0");
		const { status, stderr } = await run([CLI, "check"], dir, {
			PATH: `${path.resolve(__dirname, "../../node_modules/.bin")}${path.delimiter}${process.env.PATH}`,
		});
		expect(status).toBe(1);
		expect(stderr).toContain(
			"@expressots/compat 5.0.0 is installed under the name of @expressots/core.",
		);
		expect(stderr).toContain('npm install "@expressots/core@^5.0.0"');
		expect(stderr).toContain("Code: EXP4022");
	});

	it("is not said of an error of an application that did get v5", () => {
		const dir = withCore("@expressots/compat", "^5.0.0");
		const explain = (message: string) =>
			explainFailure(
				new Error(message),
				path.join(dir, "src/app.ts"),
				() => undefined,
				dir,
			);
		for (const message of [
			"HealthController needs Clock, and no module lists it",
			"Expected ';' but found 'is'",
			"no licence key",
		])
			expect(explain(message)).toBeUndefined();
		for (const message of [
			"(0 , import_core.createApp) is not a function",
			"The requested module '@expressots/core' does not provide an export named 'createApp'",
			`Package subpath './next' is not defined by "exports" in node_modules/@expressots/core/package.json`,
			"Cannot find module '@expressots/core/next'",
		])
			expect(explain(message)).toMatchObject({ code: "EXP4022" });
	});

	it("is meant where package.json says so, and core itself is right", () => {
		for (const [name, declared] of [
			["@expressots/compat", "npm:@expressots/compat@^5.0.0"],
			["@expressots/core", "^5.0.0"],
		]) {
			const dir = withCore(name, declared);
			expect(
				compatInPlaceOfCore(path.join(dir, "src/app.ts"), dir),
			).toBeUndefined();
		}
	});
});

describe("the parts", () => {
	it("knows the key someone meant, and no other", () => {
		const keys = ["useClass", "useValue", "useFactory"];
		for (const [written, meant] of [
			["useClas", "useClass"],
			["useclass", "useClass"],
			["usevalue", "useValue"],
			["useFactori", "useFactory"],
			["useExisting", undefined],
			["inject", undefined],
		] as const)
			expect([written, meantKey(written, keys)]).toEqual([
				written,
				meant,
			]);
	});

	it.each([200, 204, 303, 404, 599, undefined])(
		"status %s is right",
		(status) => {
			const route = {
				method: "GET",
				path: "/",
				controller: "Users",
				status,
			};
			expect(statusMistakes([route])).toEqual([]);
		},
	);

	it.each([0, 99, 101, 199, 600, 200.5, NaN, "200 OK"])(
		"status %s is wrong",
		(status) => {
			const route = {
				method: "GET",
				path: "/",
				controller: "Users",
				status,
			};
			expect(statusMistakes([route])).toMatchObject([
				{ level: "error", code: "EXP4006" },
			]);
		},
	);

	it("reads the frames of Node and of Bun, with files as paths and as URLs", () => {
		const file = path.resolve("/app/src/a.ts");
		const url = `file://${process.platform === "win32" ? "/" : ""}${file.replace(/\\/g, "/")}`;
		expect(
			framesOf(
				`Error: x (y:1:2)\n    at new Users (${file}:3:4)\n    at ${url}:5:6\n    at async main (${url}:7:8)`,
			),
		).toEqual([
			{ call: "new Users", file, line: 3, column: 4 },
			{ call: "", file, line: 5, column: 6 },
			{ call: "async main", file, line: 7, column: 8 },
		]);
	});

	it("looks up a class by its name as text, whatever is in it", () => {
		const dir = folder({
			"src/app.ts": "export class $Users {}\nexport class Orders {}\n",
		});
		const source = new ProjectSource(path.join(dir, "src"), dir);
		expect(source.classes("$Users")).toMatchObject([
			{ at: "src/app.ts:1" },
		]);
		// A static name can be any text.
		for (const name of ["Order.", "Orders\\", "Orders(", "[Orders", "\\w+"])
			expect([name, source.classes(name)]).toEqual([name, []]);
	});

	it("says nothing of an application it cannot read, or of no error", () => {
		const found: Array<Mistake> = wiringMistakes({}, () => undefined);
		expect(found).toEqual([]);
		const dir = folder({ "src/app.ts": "" });
		const file = path.join(dir, "src/app.ts");
		expect(
			explainFailure("text", file, () => undefined, dir),
		).toBeUndefined();
	});
});
