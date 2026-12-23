/**
 * What keeps callers out and does not stand where upgrade looks first: above
 * a class, in a helper file, in a value typed `any`; and what the report says
 * of it, where a wrong word would open a route.
 */

import type { Finding } from "../../src/upgrade/findings";
import { appWith, project, removeProjects, run } from "./project";

jest.setTimeout(120_000);
afterAll(removeProjects);

const HEAD = `import { controller, Get, Post, validatedBody } from "@expressots/adapter-express";
import * as core from "@expressots/core";
import { AppError, CreateModule, Guard, type GuardContext, GuardResult, type IGuard, type IInterceptor, inject, injectable, Interceptor, Logger, type Principal, provide, RequireAuthentication, RequireRoles, UseGuards, UseInterceptors } from "@expressots/core";
`;
const AUTHENTICATOR = `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton()
export class HeaderAuthenticator implements Authenticator {
    authenticate(request: Request) {
        const id = request.headers.get("x-user");
        return id ? { details: { id }, roles: [] } : undefined;
    }
}
`;
/** One module for each name, whose file has a controller of that name. */
function modules(
	files: Record<string, string>,
	others: Record<string, string> = {},
	configure = "",
	before = "",
) {
	const names = Object.keys(files);
	return project({
		"src/header.authenticator.ts": AUTHENTICATOR,
		...Object.fromEntries(
			names.map((name) => [
				`src/${name.toLowerCase()}.ts`,
				`${HEAD}${files[name]}\nexport const ${name}Module = CreateModule([${name}]);\n`,
			]),
		),
		...others,
		"src/app.ts": appWith(
			`[${names.map((name) => `${name}Module`).join(", ")}]`,
			{
				before: `${before}${names.map((name) => `import { ${name}Module } from "./${name.toLowerCase()}";`).join("\n")}`,
				configure,
			},
		),
	});
}
const route = (name: string, extra = "", head = ""): string =>
	`@controller("/${name.toLowerCase()}") ${head}export class ${name} { ${extra} @Get("/") get() { return { a: 1 }; } }`;
const of = (findings: ReadonlyArray<Finding>, name: string) =>
	findings.filter(
		({ module, level }) =>
			module === `${name}Module` && level === "blocked",
	);

const MIXIN = `import { injectable, inject } from "@expressots/core";
import { Clock } from "./clock";
export const mix = (): any => { @injectable() class Mixed { @inject(Clock) clock: Clock; } return Mixed; };
`;
const CLOCK = `import { provide } from "@expressots/core";
@provide(Clock) export class Clock { isOpen() { return true; } }
`;

it("blocks a guard, an interceptor and a use case whose base class it cannot follow", () => {
	const imports = 'import { mix } from "./mix";\n';
	const { findings, modules: found } = run(
		modules(
			{
				Guarded: `${imports}@Guard() export class Gate extends mix() implements IGuard { async canActivate(): Promise<boolean> { return true; } }
${route("Guarded").replace("@Get", "@UseGuards(Gate) @Get")}`,
				Timed: `${imports}@Interceptor() export class Time extends mix() implements IInterceptor { async intercept(_c: any, next: any) { return next.handle(); } }
${route("Timed").replace("@Get", "@UseInterceptors(Time) @Get")}`,
				Used: `${imports}@provide(Uses) export class Uses extends mix() { run() { return 1; } }
${route("Used", "@inject(Uses) uses: Uses;")}`,
				// Nothing is lost with these.
				Fine: `import { EventEmitter } from "node:events";
import { Client } from "client";
class Plain { a = 1; }
const Alias = Plain;
@provide(Feed) export class Feed extends EventEmitter {}
@provide(Store) export class Store extends Client {}
export class Wrong extends Error {}
@controller("/fine") export class Fine extends Alias { @inject(Feed) feed: Feed; @inject(Store) store: Store; @Get("/") get() { return { a: 1 }; } }`,
			},
			{
				"src/mix.ts": MIXIN,
				"src/clock.ts": CLOCK,
				"src/client.d.ts":
					'declare module "client" { export class Client { find(): object; } }',
			},
		),
	);
	for (const [name, owner] of [
		["Guarded", "Gate"],
		["Timed", "Time"],
		["Used", "Uses"],
	])
		expect(of(findings, name)).toEqual([
			expect.objectContaining({
				rule: "unknown-code",
				message: expect.stringContaining(
					`${owner} extends \`mix()\`, which upgrade cannot follow to a class`,
				),
				fix: expect.stringContaining("for @inject()"),
			}),
		]);
	expect(of(findings, "Fine")).toEqual([]);
	expect(found.find(({ name }) => name === "FineModule")?.status).toBe(
		"ready",
	);
});

it("reads a base class through a cast, a const and an object, and names its guards", () => {
	const base = '@injectable() @RequireRoles("admin") class Staff {}\n';
	const { findings } = run(
		modules({
			Cast: `${base}@controller("/cast") export class Cast extends (Staff as any) { @Get("/") get() { return { a: 1 }; } }`,
			Alias: `${base}const Two = Staff; const One = Two; @controller("/alias") export class Alias extends One { @Get("/") get() { return { a: 1 }; } }`,
			Held: `${base}const all = { Staff, other: Staff }; @controller("/held") export class Held extends all.other { @Get("/") get() { return { a: 1 }; } }`,
			Loose: `${base}let One = Staff; @controller("/loose") export class Loose extends One { @Get("/") get() { return { a: 1 }; } }`,
		}),
	);
	for (const name of ["Cast", "Alias", "Held"])
		expect(
			of(findings, name)
				.map(({ message }) => message)
				.join("\n"),
		).toContain(
			`${name} extends Staff, which has v4 decorators of its own. v4 applies them here too: @RequireRoles("admin") of Staff, on GET /api/${name.toLowerCase()}`,
		);
	expect(
		of(findings, "Loose")
			.map(({ message }) => message)
			.join("\n"),
	).toContain("Loose extends `One`, which upgrade cannot follow");
});

it("blocks an Authenticator that extends what v4 fills", () => {
	const start = "export class HeaderAuthenticator";
	const files = (base: string, above: string) =>
		modules(
			{ Home: route("Home") },
			{
				"src/clock.ts": CLOCK,
				"src/mix.ts": MIXIN,
				"src/header.authenticator.ts": AUTHENTICATOR.replace(
					start,
					`${above}\n@provideSingleton()\n${start} extends ${base}`,
				).replace("@provideSingleton()\n", ""),
			},
		);
	const found = (root: string) =>
		run(root).findings.filter(({ level }) => level === "blocked");
	expect(
		found(
			files(
				"Base",
				'import { inject } from "@expressots/core";\nimport { Clock } from "./clock";\nclass Base { @inject(Clock) clock: Clock; }',
			),
		)[0].message,
	).toContain("HeaderAuthenticator extends Base, which has v4 decorators");
	expect(
		found(files("mix()", 'import { mix } from "./mix";'))[0].message,
	).toContain("HeaderAuthenticator extends `mix()`");
});

const HELPERS = `import * as core from "@expressots/core";
import { AppError, GuardResult, Logger, RequireRoles } from "@expressots/core";
export function lock(target: any): void { again(target); }
const again = (target: any): void => { RequireRoles("admin")(target); };
export const tools = { lock, named: { lock: again } };
export class Locks { static shut(target: any): void { core.RequireRoles("admin")(target); } }
export const no: any = GuardResult.deny();
export const say = (text: string) => { if (!text) throw new AppError("no", 400); new Logger().info(text); };
`;

it("sees v4's names in the helpers a moving class uses, and in files given one", () => {
	const use = (name: string, names: string, statement: string): string =>
		`import { ${names} } from "./helpers";\n${route(name)}\n${statement}`;
	const root = modules(
		{
			Direct: use("Direct", "lock", "lock(Direct);"),
			Object: use("Object", "tools", "tools.lock(Object);"),
			Deep: use(
				"Deep",
				"tools",
				"const { named } = tools; named.lock(Deep);",
			),
			Static: use("Static", "Locks", "Locks.shut(Static);"),
			Afar: route("Afar"),
			Denies: `import { no } from "./helpers";
@Guard() export class Never implements IGuard { async canActivate(): Promise<boolean> { const answer: boolean = no; return answer; } }
${route("Denies").replace("@Get", "@UseGuards(Never) @Get")}`,
			Fine: use("Fine", "say", 'say("up");'),
		},
		{
			"src/helpers.ts": HELPERS,
			"src/locks.ts": `import { RequireRoles } from "@expressots/core";
import { Afar } from "./afar";
RequireRoles("admin")(Afar);
`,
		},
		"",
		'import "./locks";\n',
	);
	const { findings, modules: found } = run(root);
	for (const name of ["Direct", "Object", "Deep", "Static", "Afar", "Denies"])
		expect([name, of(findings, name)]).toEqual([
			name,
			[
				expect.objectContaining({
					rule: "unknown-code",
					file: name === "Afar" ? "src/locks.ts" : "src/helpers.ts",
					message: expect.stringContaining(
						`upgrade does not know this use of ${name === "Denies" ? "GuardResult" : "RequireRoles"}`,
					),
				}),
			],
		]);
	expect(of(findings, "Denies")[0].fix).toContain(
		"it refuses everyone for a GuardResult, also one that allows",
	);
	expect(found.find(({ name }) => name === "FineModule")?.status).toBe(
		"ready",
	);
});

describe("a guard put on a class that the call does not name", () => {
	const HOME = route("Home");
	const found = (code: string, others: Record<string, string> = {}) =>
		run(
			modules(
				{
					Home: `import { lock, Locks } from "./helpers";\n${HOME}\n${code}`,
					Other: route("Other"),
				},
				{ "src/helpers.ts": HELPERS, ...others },
				"",
				others["src/late.ts"] ? 'import "./late";\n' : "",
			),
		);

	it.each([
		["a list", "const all = [Home]; all.forEach(lock);"],
		["a loop", "const all = [Home]; for (const one of all) lock(one);"],
		["a variable", "let it: any; it = Home; lock(it);"],
		["another name", "const It = Home; lock(It);"],
		[
			"a function",
			"function all() { return [Home]; } all().forEach(lock);",
		],
		["an object", "const all = { Home }; Object.values(all).map(lock);"],
		["a result", "const all = [Home]; const done = all.map(lock);"],
		["a static field", "class Setup { static done = lock(Home); }"],
		["a static block", "class Setup { static { Locks.shut(Home); } }"],
		[
			"a function that runs later",
			"const all = [Home]; const start = () => all.forEach(lock); start();",
		],
		[
			"the guard itself",
			'const all = [Home]; all.forEach((one) => core.RequireRoles("admin")(one));',
		],
	])("blocks every module for %s", (_name, code) => {
		const { findings, modules: all } = found(code);
		expect(
			findings.filter(({ level }) => level === "blocked"),
		).toContainEqual(
			expect.objectContaining({
				module: "*",
				rule: "unknown-code",
				message: expect.stringContaining(
					"puts a guard or an interceptor of v4 on a class, and upgrade cannot see on which",
				),
			}),
		);
		expect(all.map(({ status }) => status)).toEqual(["blocked", "blocked"]);
	});

	it("blocks for a list of another file", () => {
		const { findings } = found("export const all = [Home];", {
			"src/late.ts": `import { lock } from "./helpers";
import { all } from "./home";
all.forEach(lock);
`,
		});
		expect(findings.find(({ module }) => module === "*")).toMatchObject({
			level: "blocked",
			file: "src/late.ts",
			line: 3,
		});
	});

	it("leaves alone a helper nobody calls, and a decorator made of one", () => {
		const { findings } = found("", {
			"src/late.ts": `import { RequireRoles } from "@expressots/core";
export const Admin = RequireRoles("admin");
export const forStaff = () => (target: any) => { Admin(target); };
`,
		});
		expect(findings.filter(({ level }) => level === "blocked")).toEqual([]);
	});
});

it("leaves alone what only a class that stays uses", () => {
	const { findings, modules: found } = run(
		modules({
			Home: `const Admin = RequireRoles("admin");
@Admin @controller("/stays") export class Stays { @Get("/") get() { return { a: 1 }; } }
export const StaysModule = CreateModule([Stays]);
${route("Home")}`,
		}),
		{ modules: ["HomeModule"] },
	);
	expect(findings.map(({ message }) => message).join()).not.toContain(
		"does not know this use of RequireRoles",
	);
	expect(found).toMatchObject([{ name: "HomeModule" }]);
});

it("asks for a boolean where a guard returns any", () => {
	const guard = (body: string): string =>
		`@Guard() export class Gate implements IGuard { async canActivate(context: GuardContext): Promise<boolean> { ${body} } }
${route("Home").replace("@Get", "@RequireAuthentication() @UseGuards(Gate) @Get")}`;
	const found = (body: string) =>
		of(run(modules({ Home: guard(body) })).findings, "Home");
	expect(found("const ask = JSON.parse; return ask('{}');")[0]).toMatchObject(
		{
			rule: "express-guard",
			message: expect.stringContaining("whose type is any"),
		},
	);
	// A cast changes nothing of what it holds: 1 lets in on v4 alone.
	expect(
		found("return (context.principal as any).details.isStaff as boolean;"),
	).toMatchObject([{ rule: "express-guard" }]);
	expect(
		found("return (context.principal as any).details.isStaff === true;"),
	).toEqual([]);
});

it("names Principal where a guard takes the caller as a class of v4's", () => {
	const { findings } = run(
		modules(
			{
				Home: `import { AppPrincipal } from "./app-principal";
@Guard() export class Gate implements IGuard { async canActivate(context: GuardContext): Promise<boolean> { const caller = context.principal as AppPrincipal; return caller.details.id === "1"; } }
${route("Home").replace("@Get", "@RequireAuthentication() @UseGuards(Gate) @Get")}`,
			},
			{
				"src/app-principal.ts": `import type { Principal } from "@expressots/core";
export class AppPrincipal implements Principal<{ id: string }> {
    constructor(readonly details: { id: string }) {}
    async isAuthenticated() { return true; }
    async isInRole(_role: string) { return false; }
    async isResourceOwner() { return false; }
}
`,
			},
		),
	);
	const [finding] = of(findings, "Home");
	expect(finding.rule).toBe("type-error");
	expect(finding.fix).toContain(
		`v5's caller is no AppPrincipal: it has details, roles and isInRole(). Declare it context.principal as Principal<{ id: string; }>, with Principal of "@expressots/core".`,
	);
});

describe("a body that only a type names", () => {
	const home = `import { IsOptional, IsString } from "class-validator";
export class CreateUser { @IsString() name: string; @IsOptional() @IsString() nick?: string; }
@controller("/home") export class Home { @Post("/") add(@validatedBody() body: CreateUser) { return body; } }`;
	const finding = (configure: string, tsconfig = true): Finding => {
		const root = modules({ Home: home }, {}, configure);
		if (!tsconfig) {
			const fs = jest.requireActual<typeof import("node:fs")>("node:fs");
			const file = `${root}/tsconfig.json`;
			fs.writeFileSync(
				file,
				fs
					.readFileSync(file, "utf8")
					.replace(
						'"emitDecoratorMetadata":true',
						'"emitDecoratorMetadata":false',
					),
			);
		}
		return run(root).findings.find(({ rule }) => rule === "class-schema")!;
	};

	it.each([
		[
			"",
			true,
			"v4 does not apply them here, since the decorator names no class and configureServices() has no",
		],
		[
			"this.Middleware.addValidation();",
			true,
			"v4 applies them where the build emits the types",
		],
		[
			"this.Middleware.addValidation();",
			false,
			"emitDecoratorMetadata is off in tsconfig.json",
		],
	])(
		"says whether v4 validates it: %j, types emitted: %s",
		(configure, isEmitted, text) => {
			const { message, fix } = finding(configure, isEmitted);
			expect(message).toContain(text);
			expect(fix).toContain("write .nullish() for it, not .optional()");
		},
	);
});

it("reads process.env however it is written", () => {
	const lines = [
		'const a = process["env"].A;',
		"const b = node.env.B;",
		"const c = all.env.C;",
		"const { env } = process;",
		"const d = own.env.D;",
		"const e = globalThis.process.env.E;",
		"const f = all.default.env.F;",
	];
	const others = [
		"const g = { env: { A: 1 } }.env.A;",
		'process["env"].H = "1";',
		"const later = () => own.env.I;",
	];
	const root = modules(
		{ Home: `import "./settings";\n${route("Home")}` },
		{
			"src/settings.ts": `import node from "node:process";
import * as all from "process";
const own = process;
${[...lines, ...others].join("\n")}
export { a, b, c, d, e, env, f, g, later };
`,
		},
	);
	const found = run(root).findings.filter(({ rule }) => rule === "env-order");
	expect(found.map(({ line }) => line)).toEqual(
		lines.map((_, index) => index + 4),
	);
});

describe("middleware that --without drops", () => {
	const findings = run(
		modules(
			{ Home: route("Home"), Open: route("Open") },
			{
				"src/functions.ts": `export const hidden = (req: any, res: any, next: any) => { if (req.headers.a) next(); else res.sendStatus(404); };
export const tenant = (req: any, _res: any, next: any) => { delete req.headers["x-tenant"]; next(); };
`,
			},
			'this.Middleware.add(tenant); this.Middleware.add({ path: "/home", middlewares: [hidden] });',
			'import { hidden, tenant } from "./functions";\n',
		),
		{ without: ["tenant", "hidden"] },
	).findings.filter(({ rule }) => rule === "middleware-dropped");
	const about = (name: string) =>
		findings.find(({ message }) =>
			message.startsWith(`This goes: \`${name}\``),
		)!;

	it("leaves out of the open routes what another keeps closed", () => {
		expect(about("tenant").message).toContain(
			"Open to anyone in v5, with public: true: GET /api/open.",
		);
		expect(about("tenant").message).not.toContain("/api/home");
		expect(about("hidden").message).toContain(
			"on these routes too: GET /api/home",
		);
	});

	it("says what to do where it changed the request", () => {
		expect(about("tenant").fix).toContain(
			"If it refused anyone, or changed what a handler reads",
		);
	});

	it("sends a refusal to the route first, and says how createApp() sees a path", () => {
		const { fix } = about("hidden");
		expect(fix).toContain("in the middleware of the route itself");
		expect(fix).toContain("v5 matches routes in any case");
		expect(fix.indexOf("the route itself")).toBeLessThan(
			fix.indexOf("createApp()"),
		);
	});
});
