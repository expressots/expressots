/** The rules for the application: hooks, middleware, modules, `main.ts`. */

import * as fs from "node:fs";
import * as path from "node:path";
import type { Finding } from "../../src/upgrade/findings";
import { covers, overlaps } from "../../src/upgrade/upgrade";
import { appWith, project, removeProjects, rules, run } from "./project";

jest.setTimeout(60_000);
afterAll(removeProjects);

const HOME = `import { controller, Get } from "@expressots/adapter-express";
@controller("/")
export class Home {
    @Get("/") home() { return { a: 1 }; }
}
`;

/** Findings of an application with one controller and this in its hooks. */
function app(
	hooks: Parameters<typeof appWith>[1],
	files: Record<string, string> = {},
	options: Parameters<typeof run>[1] = {},
): Array<Finding> {
	return run(
		project({
			"src/home.ts": HOME,
			"src/app.ts": appWith("[CreateModule([Home])]", {
				...hooks,
				before: `import { Home } from "./home";\n${hooks?.before ?? ""}`,
			}),
			...files,
		}),
		options,
	).findings;
}

const M = "this.Middleware";

it("reads middleware call by call", () => {
	const findings = app({
		before: `const audit = (_req: unknown, _res: unknown, next: () => void) => next();`,
		configure: `
            ${M}.parse({ json: { limit: "1mb" }, cookies: true });
            ${M}.security({ headers: "helmet", cors: false, rateLimit: { windowMs: 60000, max: 5 }, csrf: true });
            ${M}.compress();
            ${M}.session({ secret: "x" } as never);
            ${M}.add(audit);
            ${M}.add({ path: "/x", middlewares: [audit] } as never);
            ${M}.addHealthCheck();
            ${M}.parse({ cookies: { secret: "x" } });
            ${M}.applyPreset(process.env.PRESET!);
            ${M}.applyPreset("microservice");`,
	});
	expect(rules(findings)).toEqual([
		"blocked express-middleware", // rate limit, CSRF
		"blocked express-middleware", // session
		"blocked express-middleware", // audit
		"blocked express-middleware", // audit on a path
		"blocked express-middleware", // health check
		"blocked unknown-code", // signed cookies
		"blocked unknown-code", // a preset nobody can name
		"changed middleware-dropped", // compression
		"changed express-middleware", // helmet
	]);
	expect(findings[0].message).toContain("rate limit (5 a minute), CSRF");
	expect(findings[0].fix).toContain("--without rate-limit,csrf");
	expect(findings[2].fix).toContain("--without audit");
	expect(findings[8].message).toContain("helmet. secureHeaders()");
});

it("accepts only the losses --without names", () => {
	const findings = app(
		{ configure: `${M}.applyPreset("production");` },
		{},
		{ without: ["helmet"] },
	);
	expect(rules(findings)).toEqual([
		"blocked express-middleware",
		"changed middleware-dropped",
	]);
	expect(findings[0].message).toContain("rate limit (60 a minute)");
	expect(findings[1].message).toContain("helmet");
	// "production" has `origin: false`, with which v4 sends no CORS header.
	expect(JSON.stringify(findings)).not.toContain("CORS");
});

it("names what v5 has where the project loses that very thing", () => {
	const before = `import limit from "express-rate-limit";
import morgan from "morgan";
import { rateLimit } from "./limit";
const limiter = limit({ max: 5 });`;
	const configure = `
            ${M}.add(limiter);
            ${M}.add(morgan("dev"));
            ${M}.add(rateLimit());
            ${M}.security({ headers: false, cors: false, rateLimit: true, csrf: true });
            ${M}.logger();
            ${M}.compress();`;
	const files = {
		"src/packages.d.ts": `declare module "express-rate-limit" { const limit: any; export default limit; }
declare module "morgan" { const morgan: any; export default morgan; }
`,
		"src/limit.ts": `export const rateLimit = () => (_a: unknown, _b: unknown, next: () => void) => next();
`,
	};
	const own = "write (request, ctx, next) middleware";
	const [limiter, morgan, mine, security, dropped] = app(
		{ before, configure },
		files,
	);
	expect(limiter).toMatchObject({
		level: "blocked",
		message:
			"configureServices() adds Express middleware: `limiter`. upgrade does not replace it, so upgraded routes would answer without it.",
		fix: "To accept that, run upgrade again with --without limiter. Once upgraded, put rateLimit() of @expressots/micro/node on single routes such as sign-in (behind a proxy it needs trustProxy, an option of serve()).",
	});
	expect(morgan.fix).toContain("requestLog()");
	expect(morgan.fix).not.toContain("rateLimit()");
	// A function of the project is not known to be a rate limit.
	expect(mine.message).toContain("v5 has none");
	expect(mine.fix).not.toContain("@expressots/micro");
	expect(security.fix).toContain(`For CSRF: do it in your proxy, or ${own}`);
	expect(security.fix).toContain("--without rate-limit,csrf. Once upgraded");
	expect(dropped).toMatchObject({
		rule: "middleware-dropped",
		message: "These go: request logging, compression.",
		fix: "If you need them, add requestLog() of @expressots/micro/middleware to the middleware of createApp(). v5 has nothing for the rest: do it in your proxy.",
	});

	const accepted = app(
		{
			configure: `${M}.security({ headers: false, cors: false, rateLimit: true });`,
		},
		{},
		{ without: ["rate-limit"] },
	);
	expect(accepted).toMatchObject([
		{ level: "changed", message: "These go: rate limit (100 a minute)." },
	]);
	expect(accepted[0].fix).toContain("trustProxy");
	expect(accepted[0].fix).not.toContain("the rest");

	const [compression] = app({ configure: `${M}.compress();` });
	expect(compression).toMatchObject({
		message: "These go, and v5 has nothing in their place: compression.",
		fix: "Do it in your proxy if you need it.",
	});
});

it("says how a single route keeps its rate limit", () => {
	const files = (from: string, to: string) => ({
		"src/packages.d.ts": `declare module "express-rate-limit" { const limit: any; export default limit; }
declare module "morgan" { const morgan: any; export default morgan; }
`,
		"src/limits.ts": `import limit from "express-rate-limit";
export const limiter = limit({ max: 5 });
export const audit = (_a: unknown, _b: unknown, next: () => void) => next();
`,
		"src/home.ts": `import morgan from "morgan";
import { audit, limiter } from "./limits";
void [morgan, audit, limiter];
${HOME.replace(from, to)}`,
	});
	const fixOf = (from: string, to: string, name = "limiter") => {
		const [finding, ...others] = app({}, files(from, to), {
			without: [name],
		});
		expect(others).toEqual([]);
		// Accepting the loss by name does not reach a route.
		expect(finding).toMatchObject({
			level: "blocked",
			rule: "express-middleware",
			module: "AppModule",
		});
		return finding.fix;
	};
	expect(fixOf('@Get("/")', '@Get("/sign-in", limiter)')).toBe(
		'To keep `limiter` until v5 has its own, move it to configureServices(): this.Middleware.add({ path: "/sign-in", middlewares: [limiter] }), one call for each path. It then covers every method, and the paths below. Then run upgrade again with --without limiter. Once upgraded, write middleware: [rateLimit()] in the options of this route, with your windowMs and max: rateLimit() of @expressots/micro/node (behind a proxy it needs trustProxy, an option of serve()).',
	);
	const mixed = fixOf('@Get("/")', '@Get("/", [audit, limiter])');
	expect(mixed).toMatch(/^Write `audit` as an interceptor/);
	expect(mixed).toContain("middlewares: [limiter] }");
	const controller = fixOf(
		'@controller("/")',
		'@controller("/auth", limiter)',
	);
	expect(controller).toContain('path: "/auth"');
	expect(controller).toContain("each of its routes");
	const log = fixOf('@Get("/")', '@Get("/", morgan("dev"))', "morgan");
	expect(log).toContain("write middleware: [requestLog()]");
	expect(log).not.toMatch(/trustProxy|windowMs/);

	// Moved as the fix says, the report names the path it was on.
	const [moved] = app(
		{
			before: 'import { limiter } from "./limits";',
			configure: `${M}.add({ path: "/sign-in", middlewares: [limiter] } as never);`,
		},
		files("", ""),
		{ without: ["limiter"] },
	);
	expect(moved).toMatchObject({
		level: "changed",
		message:
			"This goes: `limiter` on /sign-in. No route that moves was behind it.",
		fix: expect.stringContaining("put rateLimit()"),
	});
});

it.each([
	["", "/admin", true],
	["", "admin", true],
	["", "/", true],
	["", "/api/admin", false],
	["/", "/admin", true],
	["/", "admin", true],
	["/api", "/admin", true],
	["/api", "admin", true],
	["/api", "", true],
	["/api", "/api/admin", true],
	["/api", "/API/admin/", true],
	["/api", "/api", true],
	["/api", "/apiary", false],
	["/api/", "/admin", true],
	["/api/", "/api/admin", true],
	["api", "/admin", true],
	["api", "/api/admin", true],
])(
	"with the prefix %j, middleware on %j is on the route: %s",
	(prefix, path, isOn) => {
		const source = appWith("[CreateModule([Admin])]", {
			before: `import { Admin } from "./admin";\nimport { limiter } from "./limits";`,
			configure: `${M}.add({ path: "${path}", middlewares: [limiter] } as never);`,
		});
		const [moved] = run(
			project({
				"src/admin.ts": HOME.replace('"/")', '"/admin")').replace(
					"Home",
					"Admin",
				),
				"src/limits.ts": `import rateLimit from "express-rate-limit";\nexport const limiter = rateLimit({ max: 5 });\n`,
				"src/packages.d.ts": `declare module "express-rate-limit" { const limit: any; export default limit; }\n`,
				"src/app.ts": source.replace(
					'this.setGlobalRoutePrefix("/api");',
					prefix ? `this.setGlobalRoutePrefix("${prefix}");` : "",
				),
			}),
			{ without: ["limiter"] },
		).findings;
		const none = "No route that moves was behind it.";
		if (isOn) {
			expect(moved.message).toContain("/admin");
			expect(moved.message).not.toContain(none);
		} else expect(moved.message).toContain(none);
	},
);

it("names secureHeaders() and cors() where they are not written", () => {
	const configure = `${M}.security("standard"); ${M}.compress();`;
	const [dropped] = app({ configure }, {}, { without: ["helmet", "cors"] });
	expect(dropped).toMatchObject({
		message: "These go: helmet, CORS, compression.",
		fix: "If you need them, add secureHeaders() and cors() of @expressots/micro/middleware to the middleware of createApp(). v5 has nothing for the rest: do it in your proxy.",
	});
	// Given to add(), its options are not read, so nothing is written for it.
	const [added] = app(
		{
			before: 'import cors from "cors";',
			configure: `${M}.add(cors());`,
		},
		{
			"src/packages.d.ts": `declare module "cors" { const cors: any; export default cors; }\n`,
		},
	);
	expect(added).toMatchObject({
		level: "blocked",
		message: expect.stringContaining("upgrade does not replace it"),
		fix: expect.stringContaining("add cors() of"),
	});
});

it("never lets --without take a middleware off a route", () => {
	const findings = app(
		{},
		{
			"src/home.ts": HOME.replace(
				`@Get("/")`,
				`@Get("/", requireKey)`,
			).replace(
				"@controller",
				"const requireKey = (_a: unknown, _b: unknown, next: () => void) => next();\n@controller",
			),
		},
		{ without: ["requireKey", "require-key"] },
	);
	expect(rules(findings)).toEqual(["blocked express-middleware"]);
	expect(findings[0].module).toBe("AppModule");
});

it("reports code of its own in every hook, and state on the application", () => {
	const findings = app({
		before: `import { provideSingleton, Scope } from "@expressots/core";
@provideSingleton(Known) class Known {}
class Plain {}`,
		members: `private started = 0;
    async postServerInitialization(): Promise<void> { console.log("up"); }
    async serverShutdown(): Promise<void> { this.started = 0; }`,
		configure: `
            this.setBanner({ style: "compact" } as never);
            this.Provider.register(Known, Scope.Singleton);
            this.Provider.register(Plain, Scope.Singleton);
            if (process.env.CORS) { ${M}.security(); }
            const di = this.container.Container;
            di.bind(Plain).toSelf();`,
	});
	expect(findings.map(({ rule, line }) => rule)).toEqual([
		"unknown-code", // the field
		"app-hook", // postServerInitialization
		"app-hook", // serverShutdown
		"unknown-code", // register(Plain)
		"express-middleware", // behind a condition
		"unknown-code", // bind(Plain)
		"middleware-dropped", // the banner
	]);
	expect(findings.every(({ module }) => module === "*")).toBe(true);
	expect(findings[2].fix).toContain("shutdown()");
});

it("wants an error shape v5 has", () => {
	const source = appWith("[CreateModule([Home])]", {
		before: `import { Home } from "./home";`,
	});
	const shape = (replacement: string) =>
		rules(
			run(
				project({
					"src/home.ts": HOME,
					"src/app.ts": source.replace(
						"this.Middleware.setErrorHandler({ problemJson: true });",
						replacement,
					),
				}),
			).findings,
		);
	expect(shape("")).toEqual(["changed error-shape"]);
	expect(
		shape(
			"this.Middleware.setErrorHandler({ errorHandler: () => undefined });",
		),
	).toEqual(["blocked express-middleware", "changed error-shape"]);
});

it("finds what no module lists, and opens no route", () => {
	const root = project({
		"src/home.ts": HOME,
		"src/app.ts": appWith("[CreateModule([Home])]", {
			before: `import { Home } from "./home";\nimport "./loose";`,
		}),
		"src/loose.ts": `import { controller, Get } from "@expressots/adapter-express";
import { OnEvent, provide } from "@expressots/core";
@controller("/hidden") export class Hidden { @Get("/") a() { return { a: 1 }; } }
@provide(Warm) export class Warm { bootstrap() {} }
class Never {}
@provide(OnNever) @OnEvent(Never) export class OnNever { async handle() {} }
@provide(Unused) export class Unused {}
`,
	});
	const { ok, modules, findings } = run(root);
	expect(
		findings.map(({ rule, module, line }) => [rule, module, line]),
	).toEqual([
		["unlisted-controller", undefined, 3],
		["unknown-code", "*", 4],
		["unknown-code", "*", 6],
	]);
	expect(ok).toBe(false);
	expect(modules).toMatchObject([{ files: ["src/app.ts", "src/home.ts"] }]);
});

it("reads modules through arrays, spreads and combineModules()", () => {
	const { modules, findings } = run(
		project({
			"src/home.ts": HOME,
			"src/modules.ts": `import { combineModules, CreateModule } from "@expressots/core";
import { Home } from "./home";
const entries = [Home];
export const HomeModule = CreateModule([...entries]);
export const Empty = CreateModule([]);
export const features = [combineModules(HomeModule, Empty)];
`,
			"src/app.ts": appWith(
				"[...features, HomeModule, CreateModule([])]",
				{
					before: `import { features, HomeModule } from "./modules";`,
				},
			),
		}),
	);
	expect(findings).toEqual([]);
	expect(modules.map(({ name }) => name)).toEqual([
		"HomeModule",
		"Empty",
		"AppModule",
	]);
});

it("knows bootstrap(App) as a statement of main.ts, and nothing else", () => {
	const main = (text: string) =>
		rules(
			app(
				{},
				{
					"src/main.ts": `import { bootstrap } from "@expressots/core";\nimport { App } from "./app";\n${text}\n`,
				},
			),
		);
	expect(
		main("void bootstrap(App, { port: Number(process.env.PORT) });"),
	).toEqual([]);
	expect(main("const server = bootstrap(App);\nvoid server;")).toEqual([
		"blocked unknown-code",
	]);
	expect(main("void bootstrap(App, JSON.parse(process.env.O!));")).toEqual([
		"blocked unknown-code",
	]);
});

describe("a second run", () => {
	const V5 = {
		"src/user.module.ts": `import { controller, createModule, GET } from "@expressots/core/next";
@controller("/users") export class Users { @GET("/") all() { return []; } }
export const UserModule = createModule([Users]);
`,
	};

	it("leaves a v5 module alone, next to a v4 one", () => {
		const root = project({
			...V5,
			"src/home.ts": HOME,
			"src/app.ts": appWith("[CreateModule([Home])]", {
				before: `import { Home } from "./home";`,
			}),
		});
		expect(run(root)).toMatchObject({
			ok: true,
			findings: [],
			modules: [
				{ name: "AppModule", status: "ready" },
				{
					name: "UserModule",
					status: "v5",
					files: ["src/user.module.ts"],
				},
			],
		});
	});

	it("has nothing to do in a v5 project", () => {
		const root = project({
			...V5,
			"src/app.ts": `import { createApp } from "@expressots/core/next";
import { UserModule } from "./user.module";
export const app = createApp([UserModule]);
`,
			"src/main.ts": `import { app } from "./app";\nvoid app;\n`,
		});
		const report = run(root);
		expect(report).toMatchObject({
			ok: true,
			findings: [],
			modules: [{ status: "v5" }],
		});
		// No finding, so no address of what explains them.
		expect(report).not.toHaveProperty("docs");
	});
});

it("names the other library that needs the legacy decorator settings", () => {
	const findings = app(
		{},
		{
			"src/dto.ts": `import { IsString } from "class-validator";\nexport class Dto { @IsString() a!: string; }\n`,
		},
	);
	expect(findings).toMatchObject([
		{ rule: "legacy-decorators", file: "src/dto.ts", line: 2 },
	]);
});

it.each([
	["/users/:id", "/users/export", true],
	["/users/:id", "/users/:name", true],
	["/users/me", "/users/:id", false],
	["/users/:id", "/users/a/b", false],
	["/users/*rest", "/users/a/b", true],
	["/users/*rest", "/users", false],
	["/Users/list", "/users/list", true],
	["/v:major/x", "/v1/x", true],
	["/v:major/x", "/w1/x", false],
	["/", "/", true],
	["/:id", "/v:major", true],
	["/v:major", "/:id", false],
	["/:a:b", "/:id", false],
	["/:id", "/*rest", false],
])("%s catches %s: %s", (path, other, expected) => {
	expect(covers(path, other)).toBe(expected);
});

it.each([
	["/users/:id", "/users/export", true],
	["/users/export", "/USERS/:id/", true],
	["/users/:id/me", "/users/7/:what", true],
	["/users/:id", "/users/:id/orders", false],
	["/users/7", "/users/8", false],
	["/v:major/users", "/:any/users", true],
	["/v:major/users", "/api/users", false],
	["/files/:id", "/files/*path", true],
	["/files/:id/raw", "/files/:id(\\d+)/raw", true],
	["/a", "/*path", true],
])("overlaps(%s, %s) is %s, whichever comes first", (path, other, expected) => {
	expect(overlaps(path, other)).toBe(expected);
	expect(overlaps(other, path)).toBe(expected);
});

describe("middleware that is not in a statement of its own", () => {
	const before = `const gate = (_req: unknown, res: { sendStatus(n: number): void }, _next: () => void) => { res.sendStatus(401); };
const secure = (one: any) => { one.Middleware.add(gate); };`;
	const line = `if (process.env.GATE) { ${M}.add({ path: "/orders", middlewares: [gate] } as never); }`;

	it("is lost as any other is, behind an if", () => {
		const [found] = app({ before, configure: line });
		expect(found).toMatchObject({
			level: "blocked",
			rule: "express-middleware",
			message: expect.stringContaining(
				"`gate` on /orders. That looks like authentication",
			),
			fix: expect.stringContaining("--without gate"),
		});
		expect(
			app({ before, configure: line }, {}, { without: ["gate"] }).map(
				({ level }) => level,
			),
		).not.toContain("blocked");
	});

	it("blocks in any other form, and never says bootstrap()", () => {
		const forms = [
			`for (const one of [gate]) ${M}.add(one as never);`,
			`if (process.env.GATE) ${M}.applyPreset("api");`,
			`if (Number(process.env.GATE)) ${M}.add(gate as never);`,
			"this.gates();",
			"secure(this);",
			"(this as any).app.use(gate);",
		];
		const found = app({
			before,
			configure: forms.join("\n"),
			members: `private gates(): void { ${M}.add(gate as never); }`,
		}).filter(({ level }) => level === "blocked");
		expect(found.map(({ rule }) => rule)).toEqual(
			forms.map(() => "express-middleware"),
		);
		for (const { fix } of found) {
			expect(fix).toContain("in a statement of its own");
			expect(fix).not.toContain("bootstrap()");
		}
	});
});

it("lists the routes of middleware it does not recognise", () => {
	const findings = app(
		{
			before: `const tag = (_req: unknown, _res: unknown, next: () => void) => next();
const stamp = tag;`,
			configure: `${M}.add({ path: "/home", middlewares: [tag] } as never); ${M}.add(stamp as never);`,
		},
		{ "src/home.ts": HOME.replace('"/"', '"/home"') },
		{ without: ["tag", "stamp"] },
	).filter(({ rule }) => rule === "middleware-dropped");
	// One for each, and not a second that sums them up.
	expect(findings).toHaveLength(2);
	expect(findings.map(({ message }) => message)).toEqual(
		expect.arrayContaining([
			expect.stringMatching(
				/`tag` on \/home\..*These routes lose it: GET \/api\/home\. Open to anyone in v5: all of them\./,
			),
			expect.stringMatching(
				/`stamp`\..*Every route that moves loses it\. Open to anyone in v5: GET \/api\/home\./,
			),
		]),
	);
});

it("says that v5 has no permissionHierarchy", () => {
	const setup = (options: string) =>
		app({
			before: `import { provide } from "@expressots/core";
@provide(Provider) export class Provider { async getUser(): Promise<any> { return undefined; } }`,
			configure: `setupAuthorizationForExpress(this.container.Container, ${options}, ${M}, Provider);`,
		}).filter(({ message }) => message.includes("permissionHierarchy"));
	expect(setup("{ permissionHierarchy: {} }")).toEqual([]);
	expect(setup("undefined")).toEqual([]);
	expect(setup('{ permissionHierarchy: { admin: ["editor"] } }')).toEqual([
		expect.objectContaining({
			level: "changed",
			rule: "auth-provider",
			fix: expect.stringContaining("isInRole()"),
		}),
	]);
});

it("takes undefined for no options of setupAuthorizationForExpress()", () => {
	const found = (options: string) =>
		app({
			before: `import { provide } from "@expressots/core";
@provide(Provider) export class Provider { async getUser(): Promise<any> { return undefined; } }
const settings = { other: 1 };`,
			configure: `setupAuthorizationForExpress(this.container.Container, ${options}, ${M}, Provider);`,
		}).filter(({ message }) => message.includes("does not know"));
	expect(found("undefined")).toEqual([]);
	expect(found("settings as never")).toHaveLength(1);
});

it("refuses a name --without cannot mean, and lists those it can", () => {
	const configure = `${M}.applyPreset("api"); ${M}.add(audit);`;
	const before =
		"const audit = (_req: unknown, _res: unknown, next: () => void) => next();";
	const run = (without: Array<string>) =>
		app({ before, configure }, {}, { without });
	expect(() => run(["audti"])).toThrow(
		expect.objectContaining({
			message: expect.stringContaining("--without names audti"),
			fix: "Name what it has: audit, cors, helmet, rate-limit.",
		}),
	);
	// One of upgrade's own, for what the project no longer has.
	expect(() => run(["audit", "session"])).not.toThrow();
});

it("names each line that reads process.env while v4 loads its file", () => {
	const { findings } = run(
		project({
			"src/config.ts": `import { env } from "node:process";
export const { A } = process.env;
export const b = env.B;
export class Config { c = process.env.C; static d = process.env["D"]; }
export const e = new Config();
const read = (name: string) => process.env[name];
export const f = read("F");
export const later = () => process.env.G;
process.env.H = "1";
export const i = ((one) => one)(process.env.I);
`,
			"src/idle.ts": "export const j = process.env.J;\n",
			"src/app.ts": appWith("[CreateModule([])]", {
				before: 'import { b } from "./config";\nexport { b };',
			}),
		}),
	);
	expect(
		findings
			.filter(({ rule }) => rule === "env-order")
			.map(({ level, file, line }) => `${level} ${file}:${line}`),
	).toEqual(
		[2, 3, 4, 5, 7, 10].map((line) => `changed src/config.ts:${line}`),
	);
});

it("says that v5 has no EventRecorder where v4 records events", () => {
	const events = (options: string) =>
		app({
			configure: `setupEventSystemForExpress(this.container.Container, ${options});`,
		}).find(({ rule }) => rule === "event-options")?.fix;
	expect(events("{ enableRecording: true }")).toContain("no EventRecorder");
	expect(events("{ maxListeners: 3 }")).not.toContain("EventRecorder");
});

it("says that v4 goes without a middleware that is not installed", () => {
	const root = project({
		"src/app.ts": appWith("[]", {
			configure: `${M}.security({ cors: false, rateLimit: true });`,
		}),
	});
	const told = () =>
		run(root)
			.findings.map(({ message }) => message)
			.join();
	expect(told()).not.toContain("without it v4 sends");
	fs.rmSync(path.join(root, "node_modules/helmet"), { recursive: true });
	expect(told()).toContain("without it v4 sends none of its headers");
});

describe("middleware v4 skips where its package is missing", () => {
	const API = `${M}.applyPreset("api");`;
	const at = (configure: string, manifest: object = {}) =>
		project({
			"src/home.ts": HOME,
			"src/app.ts": appWith("[CreateModule([Home])]", {
				before: `import { Home } from "./home";`,
				configure,
			}),
			"package.json": JSON.stringify({ name: "it", ...manifest }),
		});
	const remove = (root: string, ...names: Array<string>) => {
		for (const name of names)
			fs.rmSync(path.join(root, "node_modules", name), {
				recursive: true,
			});
		return root;
	};
	const told = (root: string, without: Array<string> = []) =>
		run(root, { without }).findings.filter(
			({ rule, message }) =>
				/rate limit|session|lusca/.test(message) &&
				/express-middleware|middleware-dropped/.test(rule),
		);

	it("blocks a rate limit whose package is installed", () => {
		const [found, ...others] = told(at(API));
		expect(others).toEqual([]);
		expect(found.level).toBe("blocked");
		expect(found.message).not.toContain("not installed");
	});

	it.each(["dependencies", "devDependencies", "optionalDependencies"])(
		"blocks a rate limit that %s name and nobody installed",
		(kind) => {
			const root = at(API, {
				[kind]: { "express-rate-limit": "^7.0.0" },
			});
			const [found, ...others] = told(remove(root, "express-rate-limit"));
			expect(others).toEqual([]);
			expect(found.level).toBe("blocked");
			expect(found.message).toContain(
				"package.json names express-rate-limit, which is not installed here: upgrade cannot know",
			);
		},
	);

	it("blocks a rate limit that only pnpm's own directory has", () => {
		const root = remove(at(API), "express-rate-limit");
		fs.mkdirSync(
			path.join(
				root,
				"node_modules/.pnpm/node_modules/express-rate-limit",
			),
			{ recursive: true },
		);
		expect(told(root).map(({ level }) => level)).toEqual(["blocked"]);
	});

	it.each([
		["the preset's numbers", API, "windowMs: 60000, max: 100"],
		[
			"the numbers written",
			`${M}.security({ rateLimit: { windowMs: 1000, max: 5 } });`,
			"windowMs: 1000, max: 5",
		],
		[
			"the names of what the code does not tell",
			`${M}.security({ rateLimit: { windowMs: 1000 * Number(process.env.S), limit: 7 } });`,
			"windowMs, max: 7",
		],
	])(
		"tells once of a rate limit that never ran, with %s",
		(_name, configure, numbers) => {
			const root = remove(at(configure), "express-rate-limit");
			// Accepting the loss says nothing more: there is none.
			for (const without of [[], ["rate-limit"]]) {
				const [found, ...others] = told(root, without);
				expect(others).toEqual([]);
				expect(found.level).toBe("changed");
				expect(found.message).toContain(
					"v4 goes without it here, because express-rate-limit is missing",
				);
				expect(found.fix).toContain(
					`add rateLimit({ ${numbers} }) of @expressots/micro/node to createApp(..., { middleware })`,
				);
			}
		},
	);

	it.each([
		[
			"session",
			`${M}.session({ type: "cookie", secret: "x" });`,
			"cookie-session",
		],
		[
			"session",
			`${M}.applyPreset("api", { session: { type: "store", secret: "x" } });`,
			"express-session",
		],
		[
			"lusca",
			`${M}.security({ headers: "lusca", cors: false });`,
			"helmet",
		],
	])("treats %s alike: %s", (name, configure, needed) => {
		const levels = (root: string) =>
			told(root)
				.filter(({ message }) => message.includes(name))
				.map(({ level }) => level);
		expect(levels(at(configure))).toEqual(["blocked"]);
		expect(levels(remove(at(configure), needed))).toEqual(["changed"]);
	});
});
