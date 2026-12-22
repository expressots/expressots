/** The rules for the application: hooks, middleware, modules, `main.ts`. */

import type { Finding } from "../../src/upgrade/findings";
import { covers } from "../../src/upgrade/upgrade";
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
		"app-hook", // the condition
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
])("%s catches %s: %s", (path, other, expected) => {
	expect(covers(path, other)).toBe(expected);
});
