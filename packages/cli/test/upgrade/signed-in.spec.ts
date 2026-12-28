/**
 * `isAuthenticated()` in a v4 guard: what v5 asks in its place, that the same
 * callers get in, and what stays blocked because v5 could let in another one.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { Finding } from "../../src/upgrade/findings";
import { formatReport } from "../../src/upgrade/report";
import { upgrade } from "../../src/upgrade/upgrade";
import { appWith, project, removeProjects, run } from "./project";
import { answers, build, cli, committed, git } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_240_000);
afterAll(removeProjects);

const HEAD = `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, Guard, type GuardContext, GuardResult, type IGuard, type Principal, RequireAuthentication, UseGuards } from "@expressots/core";
`;
const guard = (name: string, body: string, given = "context: GuardContext") =>
	`@Guard() export class ${name} implements IGuard { async canActivate(${given}): Promise<any> { ${body} } }`;

const AUTHENTICATOR = `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton()
export class HeaderAuthenticator implements Authenticator {
    authenticate(request: Request) {
        const id = request.headers.get("x-user");
        return id && id !== "sue" ? { details: { id }, roles: ["user"] } : undefined;
    }
}
`;
const APP = {
	before: `import { Callers } from "./callers";\nimport { HomeModule } from "./home";`,
	configure:
		"setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, Callers);",
};
const app = appWith("[HomeModule]", APP);

// ── The same callers, asked of v4 and of v5 ───────────────────────────

/** Whom a guard lets in: ann, who is signed in; nobody; sue, whose account is locked. */
type Lets = [ann: boolean, nobody: boolean, sue: boolean];
const SIGNED_IN: Lets = [true, false, false];
const Q = "context.principal.isAuthenticated()";

const FORMS: Array<
	[name: string, v4: string, v5: string, lets: Lets, given?: string]
> = [
	[
		"Awaited",
		`return await ${Q};`,
		"return context.principal !== undefined;",
		SIGNED_IN,
	],
	[
		"Returned",
		`return ${Q};`,
		"return context.principal !== undefined;",
		SIGNED_IN,
	],
	[
		"Destructured",
		"return await principal.isAuthenticated();",
		"return principal !== undefined;",
		SIGNED_IN,
		"{ principal }: GuardContext",
	],
	[
		"Renamed",
		"return who.isAuthenticated();",
		"return who !== undefined;",
		SIGNED_IN,
		"{ principal: who }: GuardContext",
	],
	[
		"Guest",
		`return !(await ${Q});`,
		"return context.principal === undefined;",
		[false, true, true],
	],
	[
		"GuestDestructured",
		"return !(await principal.isAuthenticated());",
		"return principal === undefined;",
		[false, true, true],
		"{ principal }: GuardContext",
	],
	[
		"Refused",
		`if (!(await ${Q})) return false; return (context.principal.details as any).id === "ann";`,
		'if (!context.principal) return false; return (context.principal.details as any).id === "ann";',
		SIGNED_IN,
	],
	[
		"Entered",
		`if (await ${Q}) { return (context.principal.details as any).id !== "bob"; } return false;`,
		'if (context.principal) { return (context.principal.details as any).id !== "bob"; } return false;',
		SIGNED_IN,
	],
	[
		"Named",
		`const isIn = await ${Q}; if (!isIn) return GuardResult.deny(); return context.principal.isInRole("user");`,
		'const isIn = context.principal !== undefined; if (!isIn) return false; return context.principal.isInRole("user");',
		SIGNED_IN,
	],
	[
		"Chosen",
		`return (await ${Q}) ? GuardResult.allow() : GuardResult.deny();`,
		"return (context.principal) ? true : false;",
		SIGNED_IN,
	],
	[
		"Both",
		`return (await ${Q}) && (await context.principal.isInRole("admin"));`,
		'return (context.principal !== undefined) && (await context.principal.isInRole("admin"));',
		[false, false, false],
	],
	[
		"Compared",
		`return await ${Q} === true;`,
		"return (context.principal !== undefined) === true;",
		SIGNED_IN,
	],
	[
		"Twice",
		`return !!(await ${Q});`,
		"return context.principal !== undefined;",
		SIGNED_IN,
	],
	[
		"Known",
		`const user = context.principal; if (!(await user.isAuthenticated())) return false; return (user.details as any).id.length === 3;`,
		"const user = context.principal; if (!user) return false; return (user.details as any).id.length === 3;",
		SIGNED_IN,
	],
	[
		"Cast",
		`return (context.principal as any).isAuthenticated();`,
		"return context.principal !== undefined;",
		SIGNED_IN,
	],
];
const CALLERS = [{ "x-user": "ann" }, {}, { "x-user": "sue" }] as Array<
	Record<string, string>
>;

/** v4's provider, with the lock asked in `isAuthenticated()`, and where the fix puts it. */
const callers = (
	id: string,
	asks: string,
) => `import { type AuthProvider } from "@expressots/adapter-express";
import { provide } from "@expressots/core";
@provide(Callers)
export class Callers implements AuthProvider {
    async getUser(req: any): Promise<any> {
        const user = req.headers["x-user"] ?? "";
        const id = ${id};
        return { details: { id }, isAuthenticated: async () => ${asks}, isInRole: async (role: string) => ["user"].includes(role), isResourceOwner: async () => false };
    }
}
`;

it("blocks while the provider asks more, and with its fix lets the same callers in", async () => {
	const root = committed({
		"src/callers.ts": callers("user", 'id !== "" && id !== "sue"'),
		"src/header.authenticator.ts": AUTHENTICATOR,
		"src/app.ts": app,
		"src/home.ts": `${HEAD}${FORMS.map(([name, code, , , given]) => guard(name, code, given)).join("\n")}
@controller("/home") export class Home {
${FORMS.map(
	([
		name,
	]) => `@Get("/${name}") @UseGuards(${name}) a${name}() { return { a: 1 }; }
@Get("/in/${name}") @UseGuards(${name}) @RequireAuthentication() b${name}() { return { a: 1 }; }`,
).join("\n")}
}
export const HomeModule = CreateModule([Home]);
`,
	});
	/** Each guard alone and behind `@RequireAuthentication()`, for each caller. The lowest runs first. */
	const ask = async () => {
		expect(build(root)).toEqual([]);
		const all = await answers(
			root,
			FORMS.flatMap(([name]) =>
				["", "in/"].flatMap((at) =>
					CALLERS.map((headers) => ({
						path: `/api/home/${at}${name}`,
						headers,
					})),
				),
			),
		);
		return Object.fromEntries(
			FORMS.map(([name], n) => [
				name,
				all.slice(n * 6, n * 6 + 6).map(({ status }) => status),
			]),
		);
	};
	/** A guard alone refuses who is not signed in with 403 in v4, 401 in v5: `guard-status`. */
	const expected = (anonymous: number) =>
		Object.fromEntries(
			FORMS.map(([name, , , [ann, nobody, sue]]) => [
				name,
				[
					ann ? 200 : 403,
					nobody ? 200 : anonymous,
					sue ? 200 : anonymous,
					ann ? 200 : 403,
					401,
					401,
				],
			]),
		);
	expect(await ask()).toEqual(expected(403));

	const blocked = cli(root).json.findings.filter(
		({ level }) => level === "blocked",
	);
	expect(blocked.map(({ rule }) => rule)).toEqual(
		FORMS.map(() => "no-v5-form"),
	);
	for (const { message, fix } of blocked) {
		expect(message).toContain(
			'asks more than whether there is a caller: `async () => id !== "" && id !== "sue"`',
		);
		expect(fix).toContain("Ask that in getUser()");
		expect(fix).toContain("In authenticate(), return undefined");
	}
	expect(git(root, "status", "--short")).toBe("");

	fs.writeFileSync(
		path.join(root, "src/callers.ts"),
		callers('user === "sue" ? "" : user', 'req !== undefined && id !== ""'),
	);
	expect(
		cli(root).json.findings.filter(({ level }) => level === "blocked"),
	).toHaveLength(FORMS.length);
	fs.writeFileSync(
		path.join(root, "src/callers.ts"),
		callers("signedIn(user)", 'id !== ""').concat(
			'const signedIn = (user: string) => (user === "sue" ? "" : user);\n',
		),
	);
	git(root, "commit", "-qam", "fix");
	expect(await ask()).toEqual(expected(403));

	const { json } = cli(root, "--write");
	expect(json.error).toBeUndefined();
	expect(json.ok).toBe(true);
	const home = fs.readFileSync(path.join(root, "src/home.ts"), "utf8");
	const written = home.replace(/\s+/g, " ");
	for (const [, , v5] of FORMS) expect(written).toContain(v5);
	expect(home).not.toContain("isAuthenticated");
	// A route that lets an anonymous caller in keeps its guard, and says that it is open.
	expect(written).toContain(
		'@GET("/Guest", { guards: [Guest], public: true })',
	);
	expect(written).toContain('@GET("/Awaited", { guards: [Awaited] })');
	expect(await ask()).toEqual(expected(401));
});

// ── What stays blocked ────────────────────────────────────────────────

const PRINCIPAL = `isInRole: async () => false, isResourceOwner: async () => false`;
const SURE = `return { details: { id: req.id }, isAuthenticated: async () => Boolean(req.id), ${PRINCIPAL} };`;

/** What a guard with this body, and a provider with this code, is told. */
function told(
	body: string,
	getUser = SURE,
	{
		given = undefined as string | undefined,
		before = "",
		members = "",
		configure = APP.configure,
		tsconfig = undefined as Record<string, string> | undefined,
	} = {},
): Array<Finding> {
	return run(
		project({
			"src/callers.ts": `import { provide } from "@expressots/core";
${before}
@provide(Callers) export class Callers { ${members} async getUser(req: any): Promise<any> { ${getUser} } }
`,
			"src/header.authenticator.ts": AUTHENTICATOR,
			"src/home.ts": `${HEAD}${guard("G", body, given)}
@controller("/home") export class Home { @Get("/") @UseGuards(G) a() { return { a: 1 }; } }
export const HomeModule = CreateModule([Home]);
`,
			"src/app.ts": appWith("[HomeModule]", { ...APP, configure }),
			...tsconfig,
		}),
	).findings.filter(({ level }) => level === "blocked");
}
const ASKS = `return await ${Q};`;
const GUEST = `return !(await ${Q});`;

it.each<[string, string, Parameters<typeof told>[2]?]>([
	["an object of the code", SURE],
	[
		"the anonymous principal of a const",
		`return req.id ? { details: { id: req.id }, isAuthenticated: async () => true, ${PRINCIPAL} } : NOBODY;`,
		{
			before: `const NOBODY = { details: null, isAuthenticated: async () => false, ${PRINCIPAL} };`,
		},
	],
	[
		"a variable set later",
		`let user: any = new Caller(""); try { user = new Caller(req.id); } catch {} return user;`,
		{
			before: `class Base { async isAuthenticated() { return !!this.details.id; } details: any; }\nclass Caller extends Base { constructor(id: string) { super(); this.details = { id }; } }`,
		},
	],
	[
		"a method of the provider",
		"return (await this.find(req)) ?? this.nobody;",
		{
			members: `private nobody = { details: { id: "" }, isAuthenticated: () => Promise.resolve(false), ${PRINCIPAL} };\nprivate async find(req: any) { ${SURE} }`,
		},
	],
])("follows getUser() to %s", (_name, getUser, ...more) => {
	expect(told(ASKS, getUser, ...more)).toEqual([]);
	expect(told(GUEST, getUser, ...more)).toEqual([]);
});

it.each<[string, string, string, Parameters<typeof told>[2]?]>([
	[
		"a provider that asks more",
		'asks more than whether there is a caller: `async () => req.id !== "" && !req.isLocked`',
		`return { details: { id: req.id }, isAuthenticated: async () => req.id !== "" && !req.isLocked, ${PRINCIPAL} };`,
	],
	[
		"no provider",
		"upgrade does not find the AuthProvider",
		SURE,
		{ configure: "" },
	],
	[
		"a principal of a package",
		"cannot read what isAuthenticated() asks, at `req.user`",
		"return req.user;",
	],
	[
		"a principal that is spread",
		"cannot read what isAuthenticated() asks, at `...req.user`",
		`return { ...req.user, ${PRINCIPAL} };`,
	],
	[
		"a call nobody reads",
		"cannot read what isAuthenticated() asks, at `JSON.parse(req.user)`",
		"return JSON.parse(req.user);",
	],
	[
		"a getter",
		"cannot read what isAuthenticated() asks, at `get isAuthenticated()",
		`return { details: { id: req.id }, get isAuthenticated() { return async () => true; }, ${PRINCIPAL} };`,
	],
	[
		"a method that is set",
		"cannot read what isAuthenticated() asks, at `user.isAuthenticated = ",
		`const user: any = { details: { id: req.id }, isAuthenticated: async () => Boolean(req.id), ${PRINCIPAL} }; if (req.isLocked) user.isAuthenticated = async () => false; return user;`,
	],
	[
		"a caller who is refused by name",
		"always answers no for a principal with details of a caller",
		`return { details: { id: req.id }, isAuthenticated: async () => false, ${PRINCIPAL} };`,
	],
	[
		"everyone signed in",
		"always answers yes for a principal without details of a caller",
		`return { details: {}, isAuthenticated: async () => true, ${PRINCIPAL} };`,
	],
])("leaves a guard where there is %s", (_name, why, getUser, ...more) => {
	const [found, ...others] = told(ASKS, getUser, ...more);
	expect(others.filter(({ rule }) => rule === "no-v5-form")).toEqual([]);
	expect(found).toMatchObject({ rule: "no-v5-form", file: "src/home.ts" });
	expect(found.message).toContain(`G asks isAuthenticated(), and `);
	expect(found.message).toContain(why);
	expect(found.fix).toContain("Or use @RequireAuthentication()");
});

it("leaves a guard that lets a caller in for whom v4 has no principal", () => {
	const getUser = `if (!req.id) return null; ${SURE}`;
	expect(told(ASKS, getUser)).toEqual([]);
	const [found, ...others] = told(GUEST, getUser);
	expect(others).toEqual([]);
	expect(found.message).toContain(
		"v4 refuses one for whom getUser() gives `null`",
	);
});

it.each<[string, string, string]>([
	[
		"a promise in a condition",
		"if (!context.principal.isAuthenticated()) return false; return true;",
		"does not await its answer",
	],
	[
		"a promise that is refused",
		"return !context.principal.isAuthenticated();",
		"does not await its answer",
	],
	[
		"a promise that is kept",
		"const asked = context.principal.isAuthenticated(); return await asked;",
		"does not await its answer",
	],
	[
		"a promise before ||",
		"return context.principal.isAuthenticated() || context.params === undefined;",
		"does not await its answer",
	],
	[
		"the function itself",
		"const ask = context.principal.isAuthenticated; return ask();",
		"does not await its answer",
	],
	[
		"a variable that can change",
		"let user = context.principal; return await user.isAuthenticated();",
		"does not await its answer",
	],
	[
		"a read before the question",
		`const { id } = context.principal.details as any; return (await ${Q}) && id === "a";`,
		"reads `context.principal` for an anonymous caller too",
	],
	[
		"a read beside the question",
		`if (await ${Q}) return true; return (context.principal.details as any).id === "guest";`,
		"reads `context.principal` for an anonymous caller too",
	],
	[
		"a read behind either answer",
		`return (await ${Q}) || (await context.principal.isInRole("guest"));`,
		"reads `context.principal` for an anonymous caller too",
	],
	[
		"a read in a loop",
		`for (const role of ["a"]) if (await context.principal.isInRole(role)) return true; return await ${Q};`,
		"reads `context.principal` for an anonymous caller too",
	],
	[
		"a question of its own",
		`if (!context.principal) return true; return await ${Q};`,
		"reads `context.principal` for an anonymous caller too",
	],
	[
		"a principal handed on",
		`const who = { principal: context.principal }; return (await ${Q}) && who !== null;`,
		"reads `context.principal` for an anonymous caller too",
	],
])("leaves %s", (_name, body, why) => {
	const found = told(body).filter(({ rule }) => rule === "no-v5-form");
	expect(found.map(({ message }) => message).join("\n")).toContain(why);
	expect(found.every(({ fix }) => fix.includes("isAuthenticated()"))).toBe(
		true,
	);
});

it("does not ask TypeScript alone whether the principal is there", () => {
	// Without `strict`, a principal that may be missing compiles.
	const root = JSON.parse(
		fs.readFileSync(path.join(project({}), "tsconfig.json"), "utf8"),
	);
	delete root.compilerOptions.paths;
	const tsconfig = {
		"tsconfig.json": JSON.stringify({
			...root,
			compilerOptions: { ...root.compilerOptions, strict: false },
		}),
	};
	const early = `const { id } = context.principal.details as any; return (await ${Q}) && id === "a";`;
	expect(told(early, SURE, { tsconfig }).map(({ rule }) => rule)).toEqual([
		"no-v5-form",
	]);
	expect(told(ASKS, SURE, { tsconfig })).toEqual([]);
});

it("leaves code in which TypeScript cannot see that the principal is there", () => {
	const found = told(
		`const isIn = { now: await ${Q} }; if (!isIn.now) return false; return (context.principal.details as any).id === "a";`,
	);
	expect(found.length).toBeGreaterThan(0);
	expect(found.map(({ message }) => message).join()).not.toContain("!.");
});

it("leaves the question alone where a handler asks it, and a method of that name that is no principal's", () => {
	const { findings } = run(
		project({
			"src/callers.ts": `import { provide } from "@expressots/core";
@provide(Callers) export class Callers { async getUser(req: any): Promise<any> { ${SURE} } }
`,
			"src/header.authenticator.ts": AUTHENTICATOR,
			"src/home.ts": `${HEAD}import { inject, provideSingleton } from "@expressots/core";
import { principal } from "@expressots/adapter-express";
@provideSingleton(Doors) export class Doors { isAuthenticated(id: string) { return id === "a"; } }
@Guard() export class G implements IGuard { constructor(@inject(Doors) private readonly doors: Doors) {} async canActivate(context: GuardContext): Promise<boolean> { return this.doors.isAuthenticated(context.route.params.id); } }
@controller("/home") export class Home {
    @Get("/:id") @UseGuards(G) a() { return { a: 1 }; }
    @Get("/me") @RequireAuthentication() async b(@principal() user: Principal) { return { a: await user.isAuthenticated() }; }
}
export const HomeModule = CreateModule([Home]);
`,
			"src/app.ts": app,
		}),
	);
	const found = findings.filter(({ rule }) => rule === "no-v5-form");
	expect(found.map(({ message }) => message)).toEqual([
		expect.stringContaining(
			"Home.b reads `isAuthenticated` of the principal",
		),
	]);
});

// ── The `auth-provider` finding ───────────────────────────────────────

const NO_CALLER =
	"authenticate() returns undefined for every caller whom isAuthenticated() answered no for.";

/** Two modules with a route each, behind v4's provider. */
function guardedTwice({
	getUser = SURE,
	authenticator = true,
	guards = "@RequireAuthentication()",
	configure = APP.configure,
} = {}): string {
	const module = (name: string) => `${HEAD}
@controller("/${name}") export class ${name} { @Get("/") ${guards} a() { return { a: 1 }; } }
export const ${name}Module = CreateModule([${name}]);
`;
	return project({
		"src/callers.ts": `import { provide } from "@expressots/core";
@provide(Callers) export class Callers { async getUser(req: any): Promise<any> { ${getUser} } }
`,
		...(authenticator
			? { "src/header.authenticator.ts": AUTHENTICATOR }
			: {}),
		"src/one.ts": module("One"),
		"src/two.ts": module("Two"),
		"src/app.ts": appWith("[OneModule, TwoModule]", {
			before: `import { Callers } from "./callers";\nimport { OneModule } from "./one";\nimport { TwoModule } from "./two";`,
			configure,
		}),
	});
}

/** What is said of the callers whom v4's `isAuthenticated()` refused. */
const refused = (given: Parameters<typeof guardedTwice>[0] = {}) =>
	run(guardedTwice(given)).findings.filter(({ message, fix }) =>
		`${message} ${fix}`.includes(NO_CALLER),
	);

it("says once whom authenticate() returns undefined for, where there is no Authenticator", () => {
	const root = guardedTwice({ authenticator: false });
	for (const { level, rule, file, fix } of refused({ authenticator: false }))
		expect([level, rule, file, fix]).toEqual([
			"blocked",
			"auth-provider",
			"src/callers.ts",
			expect.stringContaining(
				`or undefined for an anonymous caller. ${NO_CALLER} upgrade finds it`,
			),
		]);
	// Both modules wait for it, and the report says so in one place.
	const text = formatReport(
		upgrade({ cwd: root, modules: [], without: [] }),
	).join("\n");
	expect(text.split(NO_CALLER)).toHaveLength(2);
});

it("says it once, as changed, where there is an Authenticator", () => {
	expect(refused()).toEqual([
		expect.objectContaining({
			level: "changed",
			rule: "auth-provider",
			file: "src/header.authenticator.ts",
			message:
				"v4 refused whom isAuthenticated() refused. v5 lets in every caller HeaderAuthenticator returns.",
			fix: NO_CALLER,
		}),
	]);
});

it.each<[string, Parameters<typeof guardedTwice>[0]]>([
	["no route asks for a caller", { guards: "" }],
	["the project has no v4 auth provider", { configure: "" }],
	["isAuthenticated() was not found", { getUser: "return req.user;" }],
	[
		"isAuthenticated() asks more, which has its own finding",
		{
			getUser: `return { details: { id: req.id }, isAuthenticated: async () => Boolean(req.id) && !req.isLocked, ${PRINCIPAL} };`,
		},
	],
])("does not say it where %s", (_name, given) => {
	expect(refused(given)).toEqual([]);
	expect(refused({ ...given, authenticator: false })).toEqual([]);
});

it("does not say it again once the guarded routes are written", () => {
	const root = committed({
		"src/callers.ts": callers("user", 'id !== ""'),
		"src/header.authenticator.ts": AUTHENTICATOR,
		"src/app.ts": app,
		"src/home.ts": `${HEAD}@controller("/home") export class Home { @Get("/") @RequireAuthentication() a() { return { a: 1 }; } }
export const HomeModule = CreateModule([Home]);
`,
	});
	const said = (...options: Array<string>) =>
		cli(root, ...options).json.findings.filter(
			({ fix }) => fix === NO_CALLER,
		).length;
	expect(said("--write")).toBe(1);
	git(root, "add", "-A");
	git(root, "commit", "-qm", "v5");
	expect(said()).toBe(0);
});
