/**
 * What `check` answers to habits from NestJS, Express and v4: each is made in
 * a small application, in both decorator modes, its fix is followed to the
 * letter, and the application starts. Everything the table of names says to
 * write is compiled and run. Nothing is said of a project without a habit.
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { within } from "../../../../scripts/test-support/child-process";
import { explainFailure, framesOf } from "../../src/check/v5-failure";
import { explainHabit, isSameFile } from "../../src/check/v5-habits";
import type { Mistake } from "../../src/check/v5-mistakes";
import { namesIn, REPLACEMENTS } from "../../src/check/v5-names";

// Most tests below start tsx or tsc.
jest.setTimeout(210_000);

const ROOT = path.resolve(__dirname, "../../../..");
const LOADER = path.resolve(__dirname, "../../bin/check/v5-loader.js");
const CORE = path.join(ROOT, "packages/core");
const TSX = path.resolve(__dirname, "../../node_modules/tsx/dist/cli.mjs");
const TSC = path.resolve(__dirname, "../../node_modules/typescript/bin/tsc");
const NODE_TYPES = path.resolve(__dirname, "../../node_modules/@types");

const dirs: Array<string> = [];
afterAll(() => {
	for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const MODES = ["standard", "legacy"] as const;
type Mode = (typeof MODES)[number];

/** A v5 project with these files, linked to the packages of this repository. */
function project(
	files: Record<string, string>,
	mode: Mode = "standard",
	type = "commonjs",
): string {
	// The real path: a stack trace has it, and on a Mac /tmp is a link.
	const dir = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "expressots-habits-")),
	);
	dirs.push(dir);
	const all: Record<string, string> = {
		"package.json": JSON.stringify({ name: "habits", private: true, type }),
		"expressots.config.ts": `export default { sourceRoot: "src", preview: "v5" };\n`,
		"tsconfig.json": JSON.stringify({
			compilerOptions: {
				target: "ES2022",
				module: "Node16",
				moduleResolution: "Node16",
				strict: true,
				noEmit: true,
				skipLibCheck: true,
				experimentalDecorators: mode === "legacy",
				typeRoots: [NODE_TYPES],
				types: ["node"],
			},
			include: ["src"],
		}),
		...files,
	};
	for (const [file, text] of Object.entries(all)) {
		fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
		fs.writeFileSync(path.join(dir, file), text);
	}
	fs.mkdirSync(path.join(dir, "node_modules/@expressots"), {
		recursive: true,
	});
	for (const [target, name] of [
		[CORE, "@expressots/core"],
		[path.join(ROOT, "packages/micro"), "@expressots/micro"],
		[fs.realpathSync(path.join(CORE, "node_modules/zod")), "zod"],
	])
		fs.symlinkSync(
			target,
			path.join(dir, "node_modules", name),
			"junction",
		);
	return dir;
}

async function run(
	args: Array<string>,
	cwd: string,
	env: NodeJS.ProcessEnv = {},
): Promise<{ status: number | null; output: string }> {
	const child = spawn(process.execPath, args, {
		cwd,
		env: { ...process.env, NODE_ENV: "development", ...env },
	});
	let output = "";
	child.stdout.on("data", (data) => (output += data));
	child.stderr.on("data", (data) => (output += data));
	return within(
		child,
		100_000,
		new Promise((done) =>
			child.on("close", (status) => done({ status, output })),
		),
	);
}

interface Outcome {
	ok: boolean;
	error?: {
		code?: string;
		summary: string;
		requestedBy?: string;
		why?: string;
		fix: string;
	};
	warnings?: unknown;
}

async function check(dir: string): Promise<Outcome> {
	const result = path.join(dir, "result.json");
	const { output } = await run([TSX, LOADER, "./src/app.ts", "check"], dir, {
		EXPRESSOTS_CHECK_RESULT: result,
	});
	if (!fs.existsSync(result)) throw new Error(output);
	return JSON.parse(fs.readFileSync(result, "utf8")) as Outcome;
}

const importLine = (names: string): string =>
	`import { ${names} } from "@expressots/core";\n`;

/** An application of one controller, whose code this is. */
const book = (code: string, module = "createModule([BookController])") => ({
	"src/book.ts": code,
	"src/app.ts": `import { createApp, createModule } from "@expressots/core";
import * as all from "./book";
const { BookController } = all;
const { Auth, PaidHandler } = all as never as { Auth: undefined; PaidHandler: never };
export const app = createApp([${module}${"].concat(PaidHandler ? [createModule([PaidHandler])] : [])"}, { authenticate: Auth });
`,
});

const LIST = `	@GET("/", { public: true })
	list() { return []; }
`;
const AUTH = `@provideSingleton()
export class Auth { authenticate() { return { id: "1", roles: [] }; } }
`;

/** Guards of the project, as v5 has them. */
const OWN_GUARDS = `class OwnerGuard { readonly name = "OwnerGuard"; check() { return true; } }
class KeptGuard { readonly name = "KeptGuard"; check() { return true; } }
`;

interface Habit {
	code: string;
	module?: string;
	expected: Partial<Mistake>;
	/** The code with the fix followed to the letter. */
	follow: (code: string, fix: string) => string;
	/** Of `module`. */
	followModule?: (fix: string) => string;
}

/** The three pieces of a parameter's fix, each where the fix says. */
function followHandler(code: string, fix: string): string {
	const [, constant, route, signature] =
		/^Write (const .+?;) above the class, (@.+?\)) on the method and (create\(.+?\)), with/.exec(
			fix,
		)!;
	const renames = [
		...fix.matchAll(/([\w.]+(?:\[[^\]]+\])?) in place of (\w+)/g),
	];
	let body = /return (.+); \}/.exec(code)![1];
	for (const [, to, from] of renames)
		body = body.replace(new RegExp(`\\b${from}\\b`), to);
	return `import { controller, POST, type Input } from "@expressots/core";
import { z } from "zod";
export const Schema = z.object({ title: z.string() });
${constant}
@controller("/books")
export class BookController {
	${route}
	${signature} { return ${body}; }
}
`;
}

const HABITS: Record<string, Habit> = {
	"@Body() on a parameter": {
		code: `${importLine("Body, controller, POST")}
@controller("/books")
export class BookController {
	@POST("/", { public: true })
	create(@Body() dto: { title: string }) { return dto; }
}`,
		expected: {
			summary: "BookController.create() has @Body on a parameter.",
			file: "src/book.ts:6",
			why: expect.stringContaining("v5 has no parameter decorators"),
			fix: 'Write const Create = { public: true, body: z.object({ title: z.string() }) }; above the class, @POST("/", Create) on the method and create({ body }: Input<typeof Create>), with type Input from "@expressots/core" and z from "zod". In it, use body in place of dto. The object lists the fields you take.',
		},
		follow: followHandler,
	},
	"@body(), @param() and more on parameters": {
		code: `${importLine("body, param, query, headers, controller, POST")}import { z } from "zod";
export const Schema = z.object({ title: z.string() });
@controller("/books")
export class BookController {
	@POST(":id", { public: true })
	create(@body(Schema) dto: unknown, @param("id") id: string, @query("page") page: number, @headers("X-Name") name: string) { return [dto, id, page, name]; }
}`,
		expected: {
			code: "EXP1012",
			summary: "BookController.create() has @body on a parameter.",
			fix: expect.stringContaining(
				'body: Schema, params: z.object({ id: z.string() }), query: z.object({ page: z.coerce.number() }), headers: z.object({ "x-name": z.string() }) }; above the class, @POST("/:id", Create)',
			),
		},
		follow: followHandler,
	},
	"@Inject() in a constructor": {
		code: `${importLine("Inject, controller, GET, inject, provideSingleton")}
@provideSingleton()
export class Repo { all() { return []; } }
@controller("/books")
export class BookController {
	constructor(@Inject(Repo) private readonly repo: Repo) {}
${LIST}}`,
		module: "createModule([BookController, all.Repo])",
		expected: {
			code: "EXP1002",
			summary:
				"The constructor of BookController has @Inject on a parameter.",
			file: "src/book.ts:7",
			fix: `Remove the constructor's parameters, and write in the class: private readonly repo = inject(Repo); Take inject from "@expressots/core".`,
		},
		follow: (code, fix) =>
			code
				.replace("Inject, ", "")
				.replace(
					/constructor\(.*\) \{\}/,
					/in the class: (.+?;)/.exec(fix)![1],
				),
	},
	"@Injectable()": {
		code: `${importLine("Injectable, controller, GET, provideSingleton")}
@Injectable()
export class Books {}
@controller("/books")
export class BookController {
${LIST}}`,
		module: "createModule([BookController, all.Books])",
		expected: {
			summary: "@expressots/core has no Injectable.",
			file: "src/book.ts:3",
			fix: 'Write @provideSingleton() above the class, with provideSingleton from "@expressots/core".',
		},
		follow: (code, fix) =>
			code
				.replace("Injectable, ", "")
				.replace("@Injectable()", /^Write (\S+)/.exec(fix)![1]),
	},
	"@UseGuards() of a route with options": {
		code: `${importLine("UseGuards, controller, GET, provideSingleton, requireAuth")}
${AUTH}${OWN_GUARDS}
@controller("/books")
export class BookController {
	@UseGuards(OwnerGuard)
	@GET("/all", { status: 202 })
	list() { return []; }
}`,
		expected: {
			code: "EXP1012",
			summary: "@expressots/core has no UseGuards.",
			fix: 'Write @GET("/all", { status: 202, guards: [OwnerGuard] }) above the method, in place of @UseGuards and @GET, with GET from "@expressots/core". OwnerGuard must be a v5 guard: an object or a class with a name, and check() that gives true to let the request in.',
		},
		follow: (code, fix) =>
			code
				.replace("UseGuards, ", "")
				.replace(
					/@UseGuards.*\n.*/,
					/^Write (.+?\)) above/.exec(fix)![1],
				),
	},
	"every option of a route as a decorator": {
		code: `${importLine("UseGuards, AuthGuard, Roles, HttpCode, UseInterceptors, Validate, controller, POST, provideSingleton, requireAuth, requireRoles, type Interceptor")}
import { z } from "zod";
${AUTH}${OWN_GUARDS}
const OrderSchema = z.object({ title: z.string() });
class AuditInterceptor implements Interceptor { intercept(_: unknown, next: () => Promise<unknown>) { return next(); } }
@controller("/books")
export class BookController {
	@UseGuards(AuthGuard("jwt"), OwnerGuard)
	@Roles("editor", "author")
	@HttpCode(204)
	@UseInterceptors(AuditInterceptor)
	@Validate(OrderSchema)
	@POST("orders", { guards: [KeptGuard], maxBodySize: 10 })
	add() { return []; }
}`,
		expected: {
			fix: expect.stringMatching(
				/^Write @POST\("\/orders", \{ maxBodySize: 10, status: 204, body: OrderSchema, guards: \[KeptGuard, requireAuth\(\), OwnerGuard, requireRoles\("editor", "author"\)\], interceptors: \[AuditInterceptor\] \}\) above the method, in place of @UseGuards, @Roles, @HttpCode, @UseInterceptors, @Validate and @POST, with .* OwnerGuard must be a v5 guard: .* AuditInterceptor must be a v5 interceptor: /,
			),
		},
		follow: (code, fix) =>
			code
				.replace(
					/UseGuards, AuthGuard, Roles, HttpCode, UseInterceptors, Validate, /,
					"",
				)
				.replace(
					/@UseGuards[^]*?maxBodySize: 10 \}\)/,
					/^Write (.+?\)) above/.exec(fix)![1],
				),
	},
	"guards of a class that has some already": {
		code: `${importLine("UseGuards, RequireRoles, controller, GET, provideSingleton, requireRoles")}
${AUTH}${OWN_GUARDS}
const shared = { guards: [KeptGuard] };
@UseGuards(OwnerGuard)
@RequireRoles("editor")
@controller("/books", { ...shared, scope: "request" })
export class BookController {
	@GET("/")
	list() { return []; }
}`,
		expected: {
			fix: expect.stringContaining(
				'Write @controller("/books", { ...shared, scope: "request", guards: [...shared.guards, OwnerGuard, requireRoles("editor")] }) above the class, in place of @UseGuards, @RequireRoles and @controller, with controller, requireRoles from',
			),
		},
		follow: (code, fix) =>
			code
				.replace("UseGuards, RequireRoles, ", "")
				.replace(
					/@UseGuards[^]*?"request" \}\)/,
					/^Write (.+?\)) above/.exec(fix)![1],
				),
	},
	"an entry of guards that core lacks": {
		code: `${importLine("AuthGuard, controller, GET, provideSingleton, requireAuth")}
${AUTH}
@controller("/books", { guards: [AuthGuard] })
export class BookController {
	@GET("/")
	list() { return []; }
}`,
		expected: {
			summary: "@expressots/core has no AuthGuard.",
			fix: 'Write requireAuth() in its place, with requireAuth from "@expressots/core".',
		},
		follow: (code, fix) =>
			code
				.replace("AuthGuard, ", "")
				.replace("AuthGuard", /^Write (\S+)/.exec(fix)![1]),
	},
	"CreateModule, which core refuses itself": {
		code: `${importLine("CreateModule, createModule, controller, GET")}
@controller("/books")
export class BookController {
${LIST}}
export const Books = CreateModule([BookController]);`,
		module: "all.Books",
		expected: {
			code: "EXP1012",
			summary: "@expressots/core has no CreateModule.",
			fix: expect.stringMatching(
				/^Write export const UserModule = createModule\(\[UserController, UserService\]\); in its place.* run npx expressots upgrade\.$/,
			),
		},
		follow: (code) =>
			code
				.replace("CreateModule, ", "")
				.replace("CreateModule(", "createModule("),
	},
	"a name of no table": {
		code: `${importLine("Frobnicate, controller, GET")}
export const it = Frobnicate();
@controller("/books")
export class BookController {
${LIST}}`,
		expected: {
			summary: "@expressots/core has no Frobnicate.",
			file: "src/book.ts:3",
			fix: "Remove Frobnicate, or import it from the package that has it. node_modules/@expressots/core/llms.txt lists what core has.",
		},
		follow: (code) =>
			code
				.replace("Frobnicate, ", "")
				.replace("export const it = Frobnicate();", ""),
	},
	"createModule({ controllers })": {
		code: `${importLine("controller, GET, provideSingleton")}
@provideSingleton()
export class Books {}
@controller("/books")
export class BookController {
${LIST}}`,
		module: "createModule({ imports: [], controllers: [BookController], providers: [all.Books], exports: [all.Books] } as never)",
		expected: {
			code: "EXP4006",
			summary: "createModule() was given an object.",
			file: "src/app.ts:5",
			fix: "Write createModule([BookController, all.Books]).",
		},
		follow: (code) => code,
		followModule: (fix) => /^Write (.+)\.$/.exec(fix)![1],
	},
	"a function as a guard": {
		code: `${importLine("controller, GET, provideSingleton")}
${AUTH}
const isOwner = () => true;
@controller("/books")
export class BookController {
	@GET("/", { guards: [isOwner as never] })
	list() { return []; }
}`,
		expected: {
			code: "EXP4006",
			summary: "isOwner in guards is a function.",
			file: "src/book.ts:9",
			fix: 'Write { name: "isOwner", check: isOwner } in place of isOwner in guards.',
		},
		follow: (code, fix) =>
			code.replace(
				"isOwner as never",
				/^Write (.+) in place/.exec(fix)![1],
			),
	},
	"a function as an interceptor": {
		code: `${importLine("controller, GET, type InterceptorContext")}
function timing(context: InterceptorContext, next: () => Promise<unknown>) { return next(); }
@controller("/books")
export class BookController {
	@GET("/", { public: true, interceptors: [timing as never] })
	list() { return []; }
}`,
		expected: {
			code: "EXP4006",
			summary: "timing in interceptors is a function.",
			file: "src/book.ts:6",
			fix: 'Write { name: "timing", intercept: timing } in place of timing in interceptors.',
		},
		follow: (code, fix) =>
			code.replace(
				"timing as never",
				/^Write (.+) in place/.exec(fix)![1],
			),
	},
	"@onEvent() on a method": {
		code: `${importLine("controller, GET, onEvent")}
export class Paid {}
@controller("/books")
export class BookController {
${LIST}
	@(onEvent(Paid) as never)
	paid(event: Paid) { return event; }
}`.replace("@(onEvent(Paid) as never)", "@onEvent(Paid)"),
		expected: {
			code: "EXP4006",
			summary: "@onEvent(Paid) is on BookController.paid().",
			file: "src/book.ts:9",
			why: "It goes above a class, whose handle(event) answers the event.",
			fix: expect.stringContaining(
				"@onEvent(Paid) export class PaidHandler { handle(event: Paid): void",
			),
		},
		follow: (code, fix) =>
			`${code.replace("@onEvent(Paid)", "")}\n${/write (@.+ \}), listed/.exec(fix)![1]}\n`,
	},
};

describe("a habit from NestJS, Express or v4", () => {
	it.each(Object.keys(HABITS))(
		"%s is named, and its fix starts the application",
		async (name) => {
			const { code, module, expected, follow, followModule } =
				HABITS[name];
			const outcomes = await Promise.all(
				MODES.map((mode) => check(project(book(code, module), mode))),
			);
			const { file, ...rest } = expected;
			for (const { ok, error } of outcomes) {
				expect(ok).toBe(false);
				expect(error).toMatchObject({
					...rest,
					...(file ? { requestedBy: file } : {}),
				});
			}
			const { fix } = outcomes[0].error!;
			const dir = project(
				book(
					follow(code, fix),
					followModule ? followModule(fix) : module,
				),
			);
			const [after, types] = await Promise.all([
				check(dir),
				run([TSC, "-p", "."], dir),
			]);
			expect(after).toMatchObject({ ok: true });
			expect(types.output).toBe("");
		},
	);

	it("a missing name is found in an ES module too", async () => {
		const outcome = await check(
			project(
				{
					"src/app.ts": `${importLine("Injectable, createApp")}
@Injectable()
export class Books {}
export const app = createApp([]);`,
				},
				"standard",
				"module",
			),
		);
		expect(outcome.error).toMatchObject({
			summary: "@expressots/core has no Injectable.",
			requestedBy: "src/app.ts:3",
		});
	});
});

describe("a fix keeps what the project wrote", () => {
	const DECLARED = `
class OwnerGuard {}
class TenantGuard {}
class KeptGuard {}
class SharedGuard {}
class AuditInterceptor {}
class OrderDto {}
const OrderSchema = z.object({});
const shared = { guards: [SharedGuard] };
`;

	/** The fix for a name that core lacks in this source, without starting it. */
	const dir = project({});
	const file = path.join(dir, "src/app.ts");
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const fixFor = (name: string, code: string): string => {
		const names = [...new Set(code.match(/(?<=@|\b)[A-Z]\w+/g))].filter(
			(one) => !DECLARED.includes(` ${one} `),
		);
		fs.writeFileSync(
			file,
			`${importLine(["controller, GET, POST", ...names.filter((one) => !/^(?:GET|POST)$/.test(one))].join(", "))}${DECLARED}${code}`,
		);
		const error = new Error(`(0 , import_core.${name}) is not a function`);
		return explainHabit(error, file, [], dir)?.fix ?? "";
	};
	const onMethod = (decorators: string): string =>
		`@controller("/books")\nclass BookController {\n${decorators}\nlist() {}\n}`;

	it.each([
		["UseGuards", "@UseGuards(OwnerGuard)", "guards: [OwnerGuard]"],
		[
			"UseGuards",
			'@UseGuards(new TenantGuard("a"))',
			'guards: [new TenantGuard("a")]',
		],
		["Roles", '@Roles("editor")', 'guards: [requireRoles("editor")]'],
		[
			"RequireRoles",
			'@RequireRoles("editor", "author")',
			'guards: [requireRoles("editor", "author")]',
		],
		[
			"Roles",
			"@Roles([Role.Editor])",
			"guards: [requireRoles(Role.Editor)]",
		],
		[
			"RequireRole",
			'@UseGuards(RequireRole("editor"))',
			'guards: [requireRoles("editor")]',
		],
		[
			"RoleGuard",
			'@UseGuards(new RoleGuard(["editor"]))',
			'guards: [requireRoles("editor")]',
		],
		[
			"AuthenticatedGuard",
			"@UseGuards(new AuthenticatedGuard(), RequireAuth())",
			"guards: [requireAuth()]",
		],
		[
			"AuthGuard",
			'@UseGuards(AuthGuard("jwt"))',
			"guards: [requireAuth()]",
		],
		// The sign-in with a password.
		[
			"AuthGuard",
			'@UseGuards(AuthGuard("local"))',
			'guards: [AuthGuard("local")]',
		],
		[
			"RequirePermissions",
			'@RequirePermissions("a", "b")',
			'guards: [requireRoles("a"), requireRoles("b")]',
		],
		["RequireOwnership", "@RequireOwnership()", "guards: [isOwner]"],
		["HttpCode", "@HttpCode(204)", "status: 204"],
		[
			"HttpCode",
			"@HttpCode(HttpStatus.NO_CONTENT)",
			"status: StatusCode.NoContent",
		],
		["Validate", "@Validate(OrderSchema)", "body: OrderSchema"],
		["ValidateDTO", "@ValidateDTO(OrderDto)", "body: OrderDto"],
		[
			"UsePipes",
			"@UsePipes(new ZodValidationPipe(OrderSchema))",
			"body: OrderSchema",
		],
		[
			"UseInterceptors",
			"@UseInterceptors(AuditInterceptor)",
			"interceptors: [AuditInterceptor]",
		],
	])("%s of %s", (name, decorator, expected) => {
		expect(fixFor(name, onMethod(`${decorator}\n@POST("/")`))).toContain(
			`Write @POST("/", { ${expected} }) above the method`,
		);
	});

	it("what cannot be told is said", () => {
		const guards = fixFor(
			"UseGuards",
			onMethod(
				'@UseGuards(OwnerGuard, RolesGuard)\n@Roles("a")\n@GET("/")',
			),
		);
		expect(guards).toContain(
			"OwnerGuard and RolesGuard must be v5 guards: each an object or a class with a name, and check() that gives true",
		);
		expect(guards).toContain("If RolesGuard only compares");
		expect(
			fixFor("Roles", onMethod('@Roles("a")\n@GET("/", options)')),
		).toContain(
			"If options has guards, write ...options.guards in this list too",
		);
		expect(
			fixFor(
				"RolesGuard",
				onMethod('@GET("/", { guards: [RolesGuard] })'),
			),
		).toMatch(/^Write RolesGuard yourself, and keep it in guards: /);
		expect(fixFor("Owner", onMethod('@Owner()\n@GET("/")'))).toContain(
			"If Owner decides who gets in, carry that over to guards",
		);
	});

	it("a guard outside a route keeps its roles", () => {
		expect(
			fixFor("RequireRole", 'const canEdit = RequireRole("editor");'),
		).toMatch(
			/^Write requireRoles\("editor"\) in place of RequireRole\("editor"\), /,
		);
		expect(
			fixFor(
				"UseGuards",
				'const Edit = () => applyDecorators(UseGuards(OwnerGuard), Roles("editor"));',
			),
		).toContain('{ guards: [OwnerGuard, requireRoles("editor")] }');
	});

	it("a parameter's fix leaves the guards beside the route", () => {
		fs.writeFileSync(
			file,
			`${importLine("controller, POST, Body, UseGuards")}${DECLARED}@controller("/")
class BookController {
@UseGuards(OwnerGuard)
@POST("/", { guards: [KeptGuard] })
add(@Body() dto: unknown) {} }`,
		);
		const fix = explainHabit(
			new Error("(0 , import_core.Body) is not a function"),
			file,
			[],
			dir,
		)?.fix;
		expect(fix).toContain("const Add = { guards: [KeptGuard], body: ");
		expect(fix).toContain("Leave @UseGuards where it is");
	});

	/** Each decorator with the guards it stands for. */
	const GUARDS: ReadonlyArray<[string, ReadonlyArray<string>]> = [
		["@UseGuards(OwnerGuard)", ["OwnerGuard"]],
		[
			'@UseGuards(AuthGuard("jwt"), new TenantGuard("a"))',
			["requireAuth()", 'new TenantGuard("a")'],
		],
		['@Roles("editor")', ['requireRoles("editor")']],
		['@RequireRoles("author")', ['requireRoles("author")']],
		[
			'@RequirePermissions("a", "b")',
			['requireRoles("a")', 'requireRoles("b")'],
		],
		["@RequireOwnership()", ["isOwner"]],
	];
	const KEPT: ReadonlyArray<[string, ReadonlyArray<string>]> = [
		["", []],
		[", { guards: [KeptGuard] }", ["KeptGuard"]],
		[", shared", ["...shared.guards"]],
		[
			", { ...shared, guards: [KeptGuard] }",
			["...shared.guards", "KeptGuard"],
		],
	];

	it.each(["method", "class"])(
		"no fix of a %s has fewer guards than the source, nor two lists",
		(where) => {
			for (let set = 1; set < 1 << GUARDS.length; set++) {
				const used = GUARDS.filter((_, index) => set & (1 << index));
				for (const [options, kept] of KEPT) {
					const above = used.map(([text]) => text).join("\n");
					const code =
						where === "class"
							? `${above}\n@controller("/"${options})\nclass BookController {}`
							: onMethod(`${above}\n@GET("/"${options})`);
					const wanted = [...kept, ...used.flatMap(([, all]) => all)];
					const name = /@(\w+)/.exec(used[set % used.length][0])![1];
					const [written] = fixFor(name, code).split(
						` above the ${where},`,
					);
					const lists = [
						...written.matchAll(/(?<![.\w])guards: \[(.*?)\] \}/g),
					];
					expect(lists).toHaveLength(1);
					expect(lists[0][1].split(/, (?=[\w.]+)/).sort()).toEqual(
						[...wanted].sort(),
					);
				}
			}
		},
	);

	it("a file of a stack trace is found on Windows", () => {
		// TypeScript writes C:/shop/src/app.ts, Node.js C:\\shop\\src\\app.ts.
		expect(isSameFile("C:/shop/src/app.ts", "C:\\shop\\src\\app.ts")).toBe(
			true,
		);
		expect(isSameFile("C:/shop/src/app.ts", "c:\\shop\\src\\app.ts")).toBe(
			true,
		);
		expect(isSameFile("C:/shop/src/app.ts", "C:\\shop\\src\\main.ts")).toBe(
			false,
		);
	});
});

/** What goes around a line of the table, by the place it names. */
function around(write: string, place: string, index: number): string {
	switch (place) {
		case "above the class":
			return `${write}\nexport class C${index} {${/^@controller/.test(write) ? ` @GET("/c${index}", { public: true }) get() { return 1; }` : ""} }\nexport const listed = C${index};`;
		case "above the method":
			return `@controller("/r${index}")\nexport class C${index} {\n${write}\nget() { return 1; } }\nexport const listed = C${index};`;
		case "above a class with handle(event)":
			return `${write}\nexport class C${index} { handle(event: UserCreated) { void event; } }\nexport const listed = C${index};`;
		case "as a member of the class":
			return `@provideSingleton()\nexport class C${index} {\n${write}\nused() { return Object.keys(this); } }\nexport const listed = C${index};`;
		case "in the handler":
			return `@controller("/h${index}")\nexport class C${index} {\n@GET("/", { public: true }) get() { ${write} } }\nexport const listed = C${index};`;
		default:
			if (write.startsWith("export")) return write;
			if (write.startsWith("throw"))
				return `export const thrown = () => { ${write} };`;
			if (write.startsWith("{"))
				return `export const made = createApp([], ${write});`;
			// The port is a free one here.
			if (write.startsWith("serve"))
				return `const app = createApp([]);\nexport const listening = () => ${write.replace("3000", "0")};`;
			return `export const value = ${write};`;
	}
}

describe("the table of names", () => {
	const exported = new Set(
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		Object.keys(require(CORE) as Record<string, unknown>),
	);

	it("has each name once, and no name that works in v5", () => {
		const names = REPLACEMENTS.flatMap(({ v4 = "", other = "" }) =>
			`${v4} ${other}`.split(" ").filter(Boolean),
		);
		expect(names).toEqual([...new Set(names)]);
		expect(names.filter((name) => exported.has(name)).sort()).toEqual([
			// These throw EXP1012, and name no replacement.
			"AppContainer",
			"CreateModule",
			"bootstrap",
			"loadEnvSync",
		]);
	});

	it.each(MODES)(
		"says what compiles and runs, %s decorators",
		async (mode) => {
			const FIXTURES =
				"CreateUserSchema TimingInterceptor UserController UserCreated UserModule UserRepository UserService";
			const files: Record<string, string> = {
				"src/fixtures.ts": `import { controller, createModule, GET, provideSingleton, type Interceptor } from "@expressots/core";
import { z } from "zod";
export const CreateUserSchema = z.object({ name: z.string() });
@provideSingleton()
export class TimingInterceptor implements Interceptor { intercept(_: unknown, next: () => Promise<unknown>) { return next(); } }
@provideSingleton()
export class UserRepository {}
@provideSingleton()
export class UserService {}
@controller("/users")
export class UserController { @GET("/", { public: true }) list() { return []; } }
export class UserCreated {}
export const UserModule = createModule([UserController, UserService]);
`,
			};
			REPLACEMENTS.forEach(({ write, place, from }, index) => {
				const code = around(write, place, index);
				const uses = (name: string): boolean =>
					new RegExp(`\\b${name}\\b`).test(code) &&
					!code.includes(`const ${name}`);
				const core = namesIn(code, exported);
				for (const type of ["Guard", "Interceptor"])
					if (code.includes(`: ${type} =`)) core.push(`type ${type}`);
				const foreign =
					from === "zod"
						? ["z"]
						: "cors secureHeaders requestLog rateLimit serve"
								.split(" ")
								.filter(uses);
				files[`src/r${index}.ts`] = [
					core.length ? importLine(core.join(", ")).trim() : "",
					from
						? `import { ${foreign.join(", ")} } from "${from}";`
						: "",
					`import { ${FIXTURES.split(" ").filter(uses).join(", ")} } from "./fixtures";`,
					code,
				].join("\n");
			});
			const indexes = REPLACEMENTS.map((_, index) => index);
			files["src/main.ts"] =
				`import { AppError, createApp, createModule } from "@expressots/core";
import { UserRepository } from "./fixtures";
${indexes.map((i) => `import * as r${i} from "./r${i}";`).join("\n")}
const rows: Array<Record<string, any>> = [${indexes.map((i) => `r${i}`).join(", ")}];
class Auth { authenticate() { return { id: "1", roles: ["admin", "orders:read"], details: {} }; } }
async function main(): Promise<void> {
	const listed = rows.flatMap((row) => row.listed ?? []);
	// "/users" stands in more than one row, so each is an application.
	for (const one of listed) {
		const app = createApp([createModule([one, UserRepository])], { authenticate: Auth });
		for (const { method, path } of app.describe().routes) {
			if (method !== "GET") continue;
			const { status } = await app.handler(new Request("http://localhost" + path));
			if (status >= 400) throw new Error(method + " " + path + " gives " + status);
		}
	}
	for (const { thrown } of rows)
		if (thrown) try { thrown(); throw new Error("nothing thrown"); } catch (error) { if (!(error instanceof AppError)) throw error; }
	for (const { listening } of rows) if (listening) await (await listening()).close?.();
	console.log("ran " + rows.length);
	process.exit(0);
}
main().catch((error) => { console.error(error); process.exit(1); });
`;
			const dir = project(files, mode);
			const [types, ran] = await Promise.all([
				run([TSC, "-p", "."], dir),
				run([TSX, "src/main.ts"], dir),
			]);
			expect(types.output).toBe("");
			expect(ran.output).toContain(`ran ${REPLACEMENTS.length}`);
		},
	);
});

describe("a project without a habit", () => {
	const STARTER = "templates/v5-preview";
	const EXAMPLES = fs
		.readdirSync(path.join(ROOT, "examples"))
		.map((name) => `examples/${name}`)
		.filter((name) => {
			const file = path.join(ROOT, name, "package.json");
			return (
				fs.existsSync(file) &&
				!fs
					.readFileSync(file, "utf8")
					.includes("npm:@expressots/compat")
			);
		});

	/** What the errors behind the habits say, and one of the project's own. */
	const MESSAGES = [
		"(0 , import_core.Injectable) is not a function",
		"(0 , decorators[i]) is not a function",
		"Class extends value undefined is not a constructor or null",
		"Cannot read properties of undefined (reading 'handle')",
		"entries.forEach is not a function",
		"record.useClass is not a constructor",
		"Service cannot be created: next is not a function",
		"The requested module '@expressots/core' does not provide an export named 'Body'",
		"x.ts:1:1: ERROR: Parameter decorators only work when experimental decorators are enabled",
	];

	it.each([STARTER, ...EXAMPLES])("%s has none", (name) => {
		expect(EXAMPLES.length).toBeGreaterThan(9);
		const dir = project({});
		fs.cpSync(path.join(ROOT, name, "src"), path.join(dir, "src"), {
			recursive: true,
		});
		const app = path.join(dir, "src/app.ts");
		const said = (): Array<Mistake> =>
			MESSAGES.flatMap((message) => {
				const error = new TypeError(message);
				error.stack = `TypeError: ${message}\n    at createModule (${app}:1:1)`;
				return (
					explainHabit(error, app, framesOf(error.stack), dir) ?? []
				);
			});
		expect(said()).toEqual([]);
		// The same with one in it, so that the silence above says something.
		fs.writeFileSync(
			path.join(dir, "src/habit.ts"),
			`${importLine("Injectable")}@Injectable()\nexport class S {}\n`,
		);
		expect(said()).toEqual([
			expect.objectContaining({
				summary: "@expressots/core has no Injectable.",
			}),
		]);
	});

	it("a frame of a file that is not there does not hide one", () => {
		const dir = project({
			"src/app.ts": `${importLine("Injectable")}@Injectable()\nexport class S {}\n`,
		});
		const error = new TypeError(
			"(0 , import_core.Injectable) is not a function",
		);
		error.stack = `TypeError: ${error.message}\n    at x (${path.join(dir, "src/gone.ts")}:1:1)`;
		expect(
			explainHabit(
				error,
				path.join(dir, "src/app.ts"),
				framesOf(error.stack),
				dir,
			),
		).toMatchObject({
			summary: "@expressots/core has no Injectable.",
		});
	});

	it("CreateModule of a project on both versions is left to core", () => {
		const dir = project({
			"src/app.ts": `${importLine("CreateModule")}export const x = CreateModule([]);\n`,
		});
		const said = (dependencies: object): Mistake | undefined => {
			fs.writeFileSync(
				path.join(dir, "package.json"),
				JSON.stringify(dependencies),
			);
			const error = new Error("CreateModule() is ExpressoTS v4's");
			return explainHabit(error, path.join(dir, "src/app.ts"), [], dir);
		};
		const adapter = { "@expressots/adapter-express": "^5.0.0" };
		expect(said({ overrides: adapter })).toMatchObject({ code: "EXP1012" });
		expect(said({ dependencies: adapter })).toBeUndefined();
	});

	it("an error of the project's own code stays as it is", () => {
		const dir = project({
			"src/app.ts": `import { param } from "./own";\nexport const x = param();\n`,
		});
		const error = new TypeError("(0 , import_own.param) is not a function");
		expect(
			explainFailure(
				error,
				path.join(dir, "src/app.ts"),
				() => undefined,
				dir,
			),
		).toBeUndefined();
	});
});
