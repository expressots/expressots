/**
 * What a trial on a project of 21 modules found, past the callers who got in:
 * fixes that did not work, blocks nobody could follow, and differences no
 * finding named.
 */

import { formatReport } from "../../src/upgrade/report";
import { upgrade } from "../../src/upgrade/upgrade";
import { appWith, project, removeProjects, rules, run } from "./project";

jest.setTimeout(60_000);
afterAll(removeProjects);

const HEAD = `import { controller, cookies, Get, headers, param, Post, principal, query, request, validatedBody } from "@expressots/adapter-express";
import { AppError, injectable, type Principal, provide, RequireAuthentication } from "@expressots/core";
`;
const AUTHENTICATOR = {
	"src/authenticator.ts": `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton()
export class Callers implements Authenticator {
    authenticate(_request: Request) { return { details: { id: "a" }, roles: [] }; }
}
`,
};
const home = (members: string, before = "", more = "", configure = "") => ({
	"src/home.ts": `${HEAD}${before}
@controller("/home") export class Home ${more}{ ${members} }
`,
	"src/app.ts": appWith("[CreateModule([Home])]", {
		before: 'import { Home } from "./home";',
		configure,
	}),
});

it.each<[string, string, string, string, string]>([
	[
		"the principal by a type of the project",
		'interface Account { id: string }\nclass AppPrincipal implements Principal<Account> { details = { id: "a" }; isAuthenticated = async () => true; isInRole = async () => true; isResourceOwner = async () => true; }',
		`@Get("/") @RequireAuthentication() a(@principal() user: AppPrincipal) { return { a: user.details.id }; }`,
		`@Get("/") @RequireAuthentication() a(@principal() user: Principal<Account>) { return { a: user.details.id }; }`,
		"Principal<",
	],
	[
		"the whole query as a record",
		'import { z } from "zod";\nconst schema = z.object({ q: z.string() });',
		`@Get("/") a(@query() all: Record<string, string>) { return { a: all.q.length }; }`,
		`@Get("/") a(@validatedQuery(schema) all: z.infer<typeof schema>) { return { a: all.q.length }; }`,
		"@validatedQuery(schema)",
	],
])("says what to declare for %s", (_name, before, members, fixed, fix) => {
	const errors = (code: string) =>
		run(
			project({
				...AUTHENTICATOR,
				...home(
					code,
					before
						.replace(/class AppPrincipal.*/, (one) =>
							code === fixed ? "" : one,
						)
						.concat(
							'\nimport { validatedQuery } from "@expressots/adapter-express";',
						),
				),
			}),
		).findings.filter(({ rule }) => rule === "type-error");
	const found = errors(members).filter(({ line, fix }) =>
		fix.includes("may be missing") ? true : line > 0,
	);
	expect(found.map((one) => one.fix).join("\n")).toContain(fix);
	expect(found.map((one) => one.fix).join("\n")).not.toContain(
		"may be missing",
	);
	expect(errors(fixed)).toEqual([]);
});

it("takes @injectable() off a base class, as v4 asks for it", () => {
	const { ok, changes } = run(
		project(
			home(
				`@Get("/") a() { return this.one(); }`,
				"@injectable()\nexport abstract class Base { one() { return { a: 1 }; } }",
				"extends Base ",
			),
		),
	);
	expect(ok).toBe(true);
	const { edits } = changes.find(({ file }) => file === "src/home.ts")!;
	expect(edits.map((one) => one.new).join("\n")).not.toContain("@injectable");
	expect(edits.map((one) => one.old).join("\n")).toContain("@injectable()");
});

it("does not call a handler that only throws empty", () => {
	const { findings } = run(
		project(
			home(`@Get("/a") a() { throw new AppError("Gone", 410); }
    @Get("/b") async b(): Promise<void> { if (Date.now()) throw new AppError("No", 404); else throw new Error(); }
    @Get("/c") c() { if (Date.now()) throw new AppError("No", 404); }`),
		),
	);
	expect(
		findings
			.filter(({ rule }) => rule === "empty-get")
			.map(({ message }) => /GET (\S+)/.exec(message)![1]),
	).toEqual(["/api/home/c"]);
});

it("says what to do where the application extends a class of the project", () => {
	const files = home(`@Get("/") a() { return { a: 1 }; }`);
	expect(() =>
		run(
			project({
				...files,
				"src/app.ts": files["src/app.ts"]
					.replace(
						"export class App extends AppExpress {",
						"export class App extends BaseApp {",
					)
					.replace(
						"export class App",
						"class BaseApp extends AppExpress {}\nexport class App",
					),
			}),
		),
	).toThrow(
		"src/app.ts:5 starts App, which extends BaseApp, and only BaseApp extends AppExpress.",
	);
});

it("offers @cookies() only where v4 parses them", () => {
	const fix = (configure: string): string =>
		run(
			project(
				home(
					`@Get("/") a(@request() req: any) { return { a: req.cookies?.sid }; }`,
					"",
					"",
					configure,
				),
			),
		).findings.find(({ rule }) => rule === "express-response")!.fix;
	expect(fix("this.Middleware.parse({ cookies: true });")).toContain(
		"@headers(), @cookies() or",
	);
	expect(fix("")).toContain("add this.Middleware.parse({ cookies: true })");
	expect(fix("")).toContain('read @headers("cookie")');
});

it("names what v5 answers another way", () => {
	const { findings } = run(
		project(
			home(
				`@Get("/files/:name.:ext") a(@param("name") name: string, @param("ext") ext: string) { return { name, ext }; }
    @Get("/raw") raw() { return Buffer.from("x"); }
    @Post("/") add(@validatedBody() body: Age) { return { body }; }`,
				'import { IsInt } from "class-validator";\nclass Age { @IsInt() age!: number; }',
			),
		),
	);
	const said = (rule: string) => {
		const { message, fix } = findings.find((one) => one.rule === rule)!;
		return `${message} ${fix}`;
	};
	expect(said("param-type")).toContain('will take "a" and "b.c"');
	expect(said("string-html")).toContain("application/octet-stream");
	expect(said("class-schema")).toContain("z.coerce.number()");
	expect(said("class-schema")).toContain("z.object() drops that");
});

it("compares the routes of blocked modules too, and says once that more may follow", () => {
	const root = project({
		"src/all.ts": `${HEAD}
@controller("/all") export class First { @Get("/:id") a() { return { a: 1 }; } @Get("/r") r(@request() r: any) { return { a: r.ip }; } }
`,
		"src/other.ts": `${HEAD}
@controller("/all") export class Second { @Get("/new") a() { return { a: 1 }; } @Get("/s") s(@request() r: any) { return { a: r.ip }; } }
`,
		"src/app.ts": appWith("[CreateModule([First, Second])]", {
			before: 'import { First } from "./all";\nimport { Second } from "./other";',
		}),
	});
	const { findings, notes } = run(root);
	expect(rules(findings)).toContain("blocked express-response");
	expect(rules(findings)).toContain("blocked shadowed-route");
	expect(notes).toEqual([expect.stringMatching(/^More may follow/)]);
});

it("asks for the authenticator once, with every controller, and keeps the JSON whole", () => {
	const names = ["A", "B", "C", "D"];
	const { json, ...rest } = upgrade({
		cwd: project({
			"src/provider.ts": `import { type Principal, provide } from "@expressots/core";
@provide(Prov) export class Prov { async getUser(req: any): Promise<Principal> { return { details: {}, isAuthenticated: async () => !req.suspended, isInRole: async () => false, isResourceOwner: async () => false }; } }
`,
			...Object.fromEntries(
				names.map((name) => [
					`src/${name}.ts`,
					`${HEAD}import { CreateModule } from "@expressots/core";
@controller("/${name}") @RequireAuthentication() export class ${name} { @Get("/") a() { return { a: 1 }; } }
export const ${name}Module = CreateModule([${name}]);
`,
				]),
			),
			"src/app.ts": appWith(
				`[${names.map((name) => `${name}Module`).join(", ")}]`,
				{
					before: `import { Prov } from "./provider";\n${names.map((name) => `import { ${name}Module } from "./${name}";`).join("\n")}`,
					configure:
						"setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, Prov);",
				},
			),
		}),
		modules: [],
		without: [],
	});
	const asked = json.findings.filter(({ rule }) => rule === "auth-provider");
	expect(asked.map(({ module }) => module)).toEqual(
		names.map((name) => `${name}Module`),
	);
	for (const [n, { message }] of asked.entries())
		expect(message).toMatch(
			new RegExp(`^The guards of ${names[n]} need an authenticator`),
		);
	const text = formatReport({ json, ...rest }).join("\n");
	expect(text.match(/need an authenticator/g)).toHaveLength(1);
	expect(text).toContain("The guards of A, B, C, D need an authenticator");
	expect(text).toContain("isAuthenticated()");
});

it("names what a base class applies, as v4 finds it", () => {
	// Asked of v4 with real requests: guards and interceptors of a class above
	// apply, also those of a method that is overridden. The middleware of its
	// @controller() does not, and its routes are served with their own.
	const { findings } = run(
		project(
			home(
				`@Get("/") a() { return { a: 1 }; } @Get("/over") over() { return { b: 1 }; }`,
				`import { type CallHandler, UseInterceptors } from "@expressots/core";
@provide(Tag) class Tag { async intercept(_context: any, next: CallHandler) { return next.handle(); } }
const mark = (_req: any, _res: any, next: any) => next();
@injectable() @UseInterceptors(Tag) abstract class Above {}
@controller("/base", mark) class Base extends Above {
    @RequireAuthentication() over(): any { return 1; }
    @Get("/inherited", mark) inherited() { return { c: 1 }; }
}`,
				"extends Base ",
			),
		),
	);
	const { message, fix } = findings.find((one) =>
		one.message.startsWith("Home extends Base"),
	)!;
	expect(message).toContain(
		"v4 applies them here too: @UseInterceptors(Tag) of Above, @RequireAuthentication() on over(), on GET /api/home, GET /api/home/over.",
	);
	expect(message).toContain("serves the routes it inherits: inherited()");
	expect(message).not.toContain("mark");
	expect(fix).toContain(
		"right above `class`: @UseInterceptors(Tag). Write @RequireAuthentication() on Home.over(). Without them these routes are open to callers v4 refuses. Move inherited() into Home, with every decorator.",
	);
});

it("does not ask to copy the authenticator's own class again", () => {
	const TOKENS = '{ read(one: unknown) { return String(one ?? ""); } }';
	const shop = (own: string, listed: string) =>
		run(
			project({
				"src/tokens.ts": `import { provide } from "@expressots/core";
@provide(Tokens) export class Tokens ${TOKENS}
`,
				"src/provider.ts": `import { inject, type Principal, provide } from "@expressots/core";
import { Tokens } from "./tokens";
void Tokens;
@provide(OwnTokens) export class OwnTokens ${TOKENS}
@provide(Prov) export class Prov { @inject(${own}) tokens: ${own}; async getUser(req: any): Promise<Principal> { const id = this.tokens.read(req.user); return { details: { id }, isAuthenticated: async () => id !== "", isInRole: async () => false, isResourceOwner: async () => false }; } }
`,
				"src/home.ts": `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, inject } from "@expressots/core";
import { OwnTokens, Prov } from "./provider";
import { Tokens } from "./tokens";
@controller("/home") class Home { @inject(Tokens) tokens: Tokens; @Get("/") a() { return { a: this.tokens.read(1) }; } }
export const HomeModule = CreateModule([${listed}]);
`,
				"src/stays.ts": `import { controller, Get, response } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
@controller("/stays") class Stays { @Get("/") a(@response() res: any) { res.json(1); } }
export const StaysModule = CreateModule([Stays]);
`,
				"src/app.ts": appWith("[HomeModule, StaysModule]", {
					before: 'import { HomeModule } from "./home";\nimport { StaysModule } from "./stays";\nimport { Prov } from "./provider";',
					configure:
						"setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, Prov);",
				}),
			}),
		)
			.findings.filter(({ rule }) => rule === "shared-class")
			.map(({ fix }) => fix);
	expect(shop("Tokens", "Home")).toEqual([
		expect.stringContaining("List it in no module"),
	]);
	// Followed, but listed as other classes are; then taken out again.
	expect(shop("OwnTokens", "Home, OwnTokens")).toEqual([
		"Take OwnTokens out of the list of HomeModule: v4 finds a class marked @provide() by its import. Then run upgrade again.",
	]);
	expect(shop("OwnTokens", "Home")).toEqual([]);
	// The authenticator itself does not move with the module that lists it.
	expect(shop("OwnTokens", "Home, Prov")).toEqual([]);
});
