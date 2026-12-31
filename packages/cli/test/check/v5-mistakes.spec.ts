/**
 * The wiring mistakes of a v5 project that core lets pass or does not name,
 * each made in a small application in both decorator modes, and what must
 * not be taken for one.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import {
	compatInPlaceOfCore,
	compatInPlaceOfMicro,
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
import { RANGE_5 } from "../../src/utils/version";
import {
	CLI,
	CONFIG,
	TEMPLATE,
	check,
	folder,
	inBothModes,
	link,
	project,
	run,
	tsconfig,
} from "../support/v5-project";

// Every test below starts tsx, or the CLI and through it tsx.
jest.setTimeout(90_000);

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
		for (const [schematic, ...rest] of [
			["service", "invoice"],
			["controller", "billing/report"],
			["usecase", "billing/pay"],
			["dto", "billing/pay"],
			["module", "stock"],
			["provider", "mailer"],
			["entity", "order"],
			["interceptor", "trace"],
			["event", "order-paid"],
			["handler", "order-paid", "--event", "OrderPaid"],
			["guard", "owner"],
		]) {
			const { status, stdout, stderr } = await run(
				[CLI, "generate", schematic, ...rest],
				dir,
			);
			expect([schematic, status, stdout + stderr]).toEqual([
				schematic,
				0,
				expect.any(String),
			]);
		}
		// No module is above src/events, so generate says to list the handler
		// by hand, and until that is done it hears nothing.
		const generated = await check(dir, env);
		expect(generated.outcome.warnings).toEqual([
			expect.objectContaining({
				code: "EXP4002",
				summary:
					"OrderPaidHandler is in no module of this application, so it never hears OrderPaid.",
			}),
		]);
		const module = path.join(dir, "src/users/user.module.ts");
		fs.writeFileSync(
			module,
			`import { OrderPaidHandler } from "../events/order-paid.handler.js";\n${fs
				.readFileSync(module, "utf8")
				.replace(
					"createModule([",
					"createModule([OrderPaidHandler, ",
				)}`,
		);
		const [before, after] = await Promise.all([plain, check(dir, env)]);
		for (const { outcome } of [before, after]) {
			expect(outcome).toMatchObject({ ok: true });
			expect(outcome).not.toHaveProperty("warnings");
		}
		expect(after.outcome.routes).toBeGreaterThan(before.outcome.routes!);
	}, 1_050_000);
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
			fix: `Run ${command} "@expressots/core@${RANGE_5}".`,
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
		expect(stderr).toContain(`npm install "@expressots/core@${RANGE_5}"`);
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

describe("compat in the place of micro", () => {
	/** What core 5 does with micro, and all that is needed of it. */
	const CORE = `const { HttpError } = require("@expressots/micro");
exports.AppError = class extends HttpError {};
exports.createApp = () => ({
	handler() {},
	describe: () => ({ modules: [], routes: [], providers: [] }),
});
`;
	const manifest = (name: string, more = {}) =>
		JSON.stringify({ name, version: "5.0.0", main: "index.js", ...more });
	const NEXT = { exports: { ".": "./index.js", "./next": "./next.js" } };

	/** All v5, or with v4's API as core, which has v5 under `/next`. */
	const project = (
		isAlias: boolean,
		micro: string,
		lock: Record<string, string> = {},
	) =>
		folder({
			"package.json": JSON.stringify({
				dependencies: {
					"@expressots/core": isAlias
						? "npm:@expressots/compat@^5.0.0"
						: "^5.0.0",
					"@expressots/micro": `npm:${micro}@5.0.0`,
				},
			}),
			"expressots.config.ts": CONFIG,
			"tsconfig.json": tsconfig("standard"),
			"src/app.ts": `import { createApp } from "@expressots/core${isAlias ? "/next" : ""}";\nexport const app = createApp();\n`,
			...(isAlias
				? {
						"node_modules/@expressots/core/package.json": manifest(
							"@expressots/compat",
							NEXT,
						),
						"node_modules/@expressots/core/index.js": "",
						"node_modules/@expressots/core/next.js":
							'module.exports = require("@expressots/core-v5");',
						"node_modules/@expressots/core-v5/package.json":
							manifest("@expressots/core"),
						"node_modules/@expressots/core-v5/index.js": CORE,
					}
				: {
						"node_modules/@expressots/core/package.json":
							manifest("@expressots/core"),
						"node_modules/@expressots/core/index.js": CORE,
					}),
			"node_modules/@expressots/micro/package.json": manifest(micro),
			"node_modules/@expressots/micro/index.js":
				micro === "@expressots/micro"
					? "exports.HttpError = class extends Error {};"
					: "",
			...lock,
		});
	const env = {
		PATH: `${path.resolve(__dirname, "../../node_modules/.bin")}${path.delimiter}${process.env.PATH}`,
	};

	it.each([
		["all on v5", false],
		["with compat as core", true],
	])("is said by check in a project %s", async (_, isAlias) => {
		const wrong = project(isAlias, "@expressots/compat");
		const right = project(isAlias, "@expressots/micro");
		const [bad, good] = await Promise.all([
			check(wrong, env),
			run([CLI, "check"], right, env),
		]);
		expect(bad.outcome.ok).toBe(false);
		expect(bad.outcome.error).toMatchObject({
			code: "EXP4022",
			summary:
				"@expressots/compat 5.0.0 is installed under the name of @expressots/micro.",
			requestedBy: "node_modules/@expressots/micro/package.json",
			fix: 'Run npm install "@expressots/micro@^5.0.0".',
		});
		expect(good.status).toBe(0);
		expect(good.stdout + good.stderr).not.toMatch(/micro|EXP\d/);
	});

	it.each([
		["pnpm-lock.yaml", "pnpm add"],
		["yarn.lock", "yarn add"],
		["bun.lock", "bun add"],
	])("with %s: the fix is %s", (lock, command) => {
		const dir = project(false, "@expressots/compat", { [lock]: "" });
		expect(compatInPlaceOfMicro(path.join(dir, "src"), dir)?.fix).toBe(
			`Run ${command} "@expressots/micro@^5.0.0".`,
		);
	});

	it("names the manager of the packageManager field, for core too", () => {
		const dir = project(false, "@expressots/compat");
		const file = path.join(dir, "package.json");
		fs.writeFileSync(
			file,
			JSON.stringify({
				...JSON.parse(fs.readFileSync(file, "utf8")),
				packageManager: "pnpm@10.0.0",
			}),
		);
		fs.writeFileSync(
			path.join(dir, "node_modules/@expressots/core/package.json"),
			manifest("@expressots/compat"),
		);
		expect(compatInPlaceOfMicro(path.join(dir, "src"), dir)?.fix).toBe(
			'Run pnpm add "@expressots/micro@^5.0.0".',
		);
		expect(
			compatInPlaceOfCore(path.join(dir, "src/app.ts"), dir)?.fix,
		).toBe(`Run pnpm add "@expressots/core@${RANGE_5}".`);
	});

	it("is said only of an error that a wrong package gives", () => {
		const dir = project(false, "@expressots/compat");
		const explain = (message: string) =>
			explainFailure(
				new Error(message),
				path.join(dir, "src/app.ts"),
				() => undefined,
				dir,
			);
		expect(explain("no licence key")).toBeUndefined();
		for (const message of [
			"Class extends value undefined is not a constructor or null",
			"(0 , import_middleware.cors) is not a function",
			"Cannot find module '@expressots/micro/middleware'",
			`Package subpath './middleware' is not defined by "exports" in node_modules/@expressots/micro/package.json`,
		])
			expect(explain(message)).toMatchObject({ code: "EXP4022" });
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
