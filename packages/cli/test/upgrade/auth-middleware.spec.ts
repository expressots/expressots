/**
 * Express middleware that looks like authentication. v5 does not run it, so
 * its routes would be open: upgrade says that, and never writes `public` on them.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { looksLikeAuth } from "../../src/upgrade/express";
import { answersItself } from "../../src/upgrade/answers-itself";
import type { Finding } from "../../src/upgrade/findings";
import { Project } from "../../src/upgrade/project";
import { appWith, project, removeProjects, run } from "./project";
import { answers, build, cli, committed } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(670_000);
afterAll(removeProjects);

it.each([
	"auth",
	"requireAuth",
	"isAuthenticated",
	"authorize",
	"authorisation",
	"expressjwt",
	"express-jwt",
	"passport.initialize",
	"passport-local",
	"express-session",
	"cookieSession",
	"checkToken",
	"requireLogin",
	"logIn",
	"signIn",
	"adminGuard",
	"express-openid-connect",
	"apiKey",
])("%s looks like authentication", (name) => {
	expect(looksLikeAuth(name)).toBe(true);
});

it.each([
	"author",
	"authorsFeed",
	"authority",
	"co-author",
	"tokenizer",
	"logInfo",
	"logging",
	"blogIndex",
	"assigning",
	"csrfToken",
	"audit",
])("%s does not", (name) => {
	expect(looksLikeAuth(name)).toBe(false);
});

const M = "this.Middleware";
const HOME = `import { controller, Get, Post } from "@expressots/adapter-express";
@controller("/home")
export class Home {
    @Get("/") home() { return { a: 1 }; }
    @Post("/admin/:id") admin() { return { a: 2 }; }
}
`;
const AUTHENTICATOR = {
	"src/authenticator.ts": `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton()
export class HeaderAuthenticator implements Authenticator {
    authenticate(request: Request) {
        const id = request.headers.get("x-user");
        return id ? { details: { id }, roles: [] } : undefined;
    }
}
`,
};
const FUNCTIONS = `import type { NextFunction, Request, Response } from "express";
const next = (_req: Request, _res: Response, go: NextFunction) => go();
export const author = next;
export function requireLogin(req: Request, res: Response, go: NextFunction): void {
    if (req.headers["x-user"]) go();
    else res.status(401).json({ no: "login" });
}
`;
const files = (configure: string, before = ""): Record<string, string> => ({
	"src/packages.d.ts": `declare module "express-rate-limit" { const limit: any; export default limit; }
declare module "cookie-session" { const session: any; export default session; }
declare module "express" { export type Request = any; export type Response = any; export type NextFunction = () => void; }
`,
	"src/functions.ts": FUNCTIONS,
	"src/home.ts": HOME,
	"src/app.ts": appWith("[CreateModule([Home])]", {
		before: `import { Home } from "./home";\n${before}`,
		configure,
	}),
});
const LOGIN = 'import { requireLogin } from "./functions";';
const only = (findings: ReadonlyArray<Finding>, rule: string) =>
	findings.filter((one) => one.rule === rule);

it.each([
	["by its name", `${M}.add(requireLogin);`, LOGIN, "require-login"],
	[
		"on a path",
		`${M}.add({ path: "/home", middlewares: [requireLogin] } as never);`,
		LOGIN,
		"require-login",
	],
	[
		"by its package",
		`${M}.add(keep);`,
		'import start from "cookie-session";\nconst keep = start({ keys: ["k"] });',
		"keep",
	],
	[
		"by what it wraps",
		`${M}.add(unless(requireLogin));`,
		`${LOGIN}\nconst unless = (one: any) => one;`,
		"unless",
	],
	[
		"by what it is registered as",
		`${M}.register("jwt", (_a: unknown, _b: unknown, go: () => void) => go());`,
		"",
		"middleware",
	],
	[
		"as v4's session()",
		`${M}.session({ secret: "x" } as never);`,
		"",
		"session",
	],
])("says that routes would be open: %s", (_name, configure, before, name) => {
	const [finding, ...others] = only(
		run(project(files(configure, before))).findings,
		"express-middleware",
	);
	expect(others).toEqual([]);
	expect(finding.level).toBe("blocked");
	expect(finding.message).toContain("would be open to anyone");
	expect(finding.fix).toContain("implements Authenticator");
	expect(finding.fix).toContain("guards: [requireAuth()]");
	expect(finding.fix).toContain(`--without ${name}.`);
	expect(finding.fix).not.toContain("proxy");
});

/** The body of (req, res, next), and whether some way through it does not call next(). */
const BODIES: Array<[string, boolean]> = [
	["next();", false],
	["console.log(req.url); return next();", false],
	['res.on("finish", () => console.log(1)); next();', false],
	["req.user ? next() : next();", false],
	["if (req.user) req.seen = true; next();", false],
	["if (req.user) next(); else next();", false],
	["try { req.a = 1; next(); } catch { next(); }", false],
	["try { if (req.a) return; } finally { next(); }", false],
	["setTimeout(next, 1);", false],
	["load(req, () => next());", false],
	["load(req).then(() => next()).catch(next);", false],
	["pass(req, res, next);", false],
	["for (const one of req.all) req.b = one; next();", false],
	["switch (req.a) { case 1: next(); break; default: next(); }", false],
	["", true],
	["res.end();", true],
	["if (req.user) next();", true],
	["if (!req.user) return res.sendStatus(404); next();", true],
	["if (!req.user) return next(new Error()); next();", true],
	["if (!req.user) throw new Error(); next();", true],
	['return req.user ? next() : res.redirect("/");', true],
	["req.user && next();", true],
	["load(req, (error) => { if (error) return res.end(); next(); });", true],
	["try { check(req); next(); } catch (error) { next(error); }", true],
	["stop(req, res, next);", true],
	["for (const one of req.all) if (one.bad) return res.end(); next();", true],
	["switch (req.a) { case 1: next(); break; }", true],
	["const go = () => next();", true],
];
/** What is declared, what is added, and whether that can answer itself. */
const FORMS: Array<[string, string, string, boolean]> = [
	[
		"a const",
		"const one = (req: any, res: any, next: any) => res.end();",
		"one",
		true,
	],
	[
		"a function that makes it",
		"const make = (n: number) => (req: any, res: any, next: any) => { next(); };",
		"make(1)",
		false,
	],
	[
		"one that answers",
		"function make() { return (req: any, res: any, next: any) => { res.end(); }; }",
		"make()",
		true,
	],
	[
		"a class",
		"class Gate { use(req: any, res: any, next: any) { if (req.a) next(); } }",
		"new Gate()",
		true,
	],
	[
		"a class that passes",
		"class Mark { use(req: any, res: any, next: any) { next(); } }",
		"Mark",
		false,
	],
	[
		"an endpoint",
		"const health = (req: any, res: any) => res.json({ ok: true });",
		"health",
		true,
	],
	["a package's", "", "plain()", true],
	[
		"one a package wraps",
		"const one = (req: any, res: any, next: any) => res.end();",
		"plain(one)",
		true,
	],
	[
		"an error handler",
		"const failed = (error: any, req: any, res: any, next: any) => res.end();",
		"failed",
		false,
	],
];

it("reads whether middleware can answer a request itself", () => {
	const root = project({
		"src/app.ts": appWith("[]"),
		"src/packages.d.ts":
			'declare module "plain" { const plain: any; export default plain; }\n',
		"src/all.ts": `import plain from "plain";
const load = (req: any, then?: any): any => undefined;
const check = load;
const pass = (_a: any, _b: any, go: any) => go();
const stop = (_a: any, res: any, _go: any) => res.end();
export const all = [
${BODIES.map(([code]) => `	(req: any, res: any, next: any) => { ${code} },`).join("\n")}
];
void [load, check, pass, stop, plain];
${FORMS.map(([, declared, given], n) => `namespace N${n} { ${declared} export const all = [${given}]; }`).join("\n")}
`,
	});
	const p = Project.open(root);
	const found: Array<boolean> = [];
	p.walk(
		p.files.find((one) => p.path(one) === "src/all.ts")!,
		(node) => {
			if (
				p.ts.isVariableDeclaration(node) &&
				node.name.getText() === "all" &&
				p.ts.isArrayLiteralExpression(node.initializer!)
			)
				found.push(
					...node.initializer.elements.map((one) =>
						answersItself(p, one),
					),
				);
		},
	);
	const expected = [
		...BODIES,
		...FORMS.map(([name, , , is]) => [name, is] as const),
	];
	expect(expected.map(([name], n) => [name, found[n]])).toEqual(expected);
});

it("keeps the usual advice for others, and tells them apart in one call", () => {
	const { findings } = run(
		project(
			files(
				`${M}.add([author, requireLogin] as never);`,
				'import { author, requireLogin } from "./functions";',
			),
		),
	);
	const [auth, other] = only(findings, "express-middleware");
	expect(auth.message).toContain("`requireLogin`. That looks like");
	expect(auth.message).not.toContain("author`");
	expect(other.message).toContain("`author`. v5 has none");
	expect(other.message).not.toMatch(/open to anyone|requireLogin/);
	expect(other.fix).toMatch(/^Do it in your proxy/);

	// A rate limit for the sign-in is a rate limit.
	const [limiter] = only(
		run(
			project(
				files(
					`${M}.add(authLimiter);`,
					'import limit from "express-rate-limit";\nconst authLimiter = limit({ max: 5 });',
				),
			),
		).findings,
		"express-middleware",
	);
	expect(limiter.fix).toContain("rateLimit()");
	expect(limiter.message).not.toContain("open to anyone");
});

it("tells a route to have its guard before it loses the middleware", () => {
	const at = (name: string) =>
		only(
			run(
				project({
					...files(""),
					"src/home.ts": `import { author, requireLogin } from "./functions";
void [author, requireLogin];
${HOME.replace('@Get("/")', `@Get("/", ${name})`)}`,
				}),
			).findings,
			"express-middleware",
		)[0];
	expect(at("requireLogin").message).toContain(
		"this route is open to anyone",
	);
	expect(at("requireLogin").fix).toContain("@RequireAuthentication()");
	expect(at("requireLogin").fix).toContain("let it say no for the new role");
	expect(at("author").message).not.toContain("open");
	expect(at("author").fix).toMatch(/^Write it as an interceptor/);
});

it("wants an Authenticator where only v4 has one", () => {
	const { findings, modules } = run(
		project({
			...files(
				`${M}.add(requireLogin); setupAuthorizationForExpress(this.container.Container, {}, ${M}, Provider);`,
				`${LOGIN}\nimport { Provider } from "./provider";`,
			),
			"src/provider.ts": `import { provide } from "@expressots/core";
@provide(Provider) export class Provider { async getUser(): Promise<any> { return undefined; } }
`,
		}),
		{ without: ["requireLogin"] },
	);
	expect(modules[0].status).toBe("blocked");
	expect(only(findings, "auth-provider")[0].message).toContain(
		"The routes of AppModule that only a middleware kept closed (GET /api/home, POST /api/home/admin/:id) need an authenticator",
	);
});

describe("once --without accepts it", () => {
	const ANONYMOUS = [
		{ path: "/api/home" },
		{ path: "/api/home/admin/1", method: "POST" },
	];
	const SIGNED_IN = ANONYMOUS.map((one) => ({
		...one,
		headers: { "x-user": "ann" },
	}));
	const status = async (root: string) =>
		(await answers(root, [...ANONYMOUS, ...SIGNED_IN])).map(
			(one) => one.status,
		);
	const write = (root: string) =>
		cli(root, "--write", "--without", "requireLogin");

	it("closes the routes with the Authenticator, and names them", async () => {
		const root = committed({
			...files(`${M}.add(requireLogin);`, LOGIN),
			...AUTHENTICATOR,
		});
		expect(build(root)).toEqual([]);
		expect(await status(root)).toEqual([401, 401, 200, 201]);
		const { json, status: exit } = write(root);
		expect(json.error).toBeUndefined();
		expect(exit).toBe(0);
		expect(json.written).toContain("src/home.ts");
		const [finding] = only(json.findings, "middleware-dropped");
		expect(finding.level).toBe("changed");
		expect(finding.message).toContain(
			"requireAuth() of createApp() refuses",
		);
		expect(finding.message).toContain(
			"GET /api/home, POST /api/home/admin/:id",
		);
		expect(finding.fix).toContain("public: true");
		expect(
			fs.readFileSync(path.join(root, "src/home.ts"), "utf8"),
		).not.toContain("public");
		expect(build(root)).toEqual([]);
		expect(await status(root)).toEqual([401, 401, 200, 201]);
	});

	it("closes only the paths it was on", () => {
		const root = project({
			...files(
				`${M}.add({ path: "/home/admin", middlewares: [requireLogin] } as never);`,
				LOGIN,
			),
			...AUTHENTICATOR,
		});
		const { findings, changes } = run(root, { without: ["requireLogin"] });
		const [{ message }] = only(findings, "middleware-dropped");
		expect(message).toContain("POST /api/home/admin/:id");
		expect(message).not.toContain("GET /api/home");
		const text = JSON.stringify(
			changes.find(({ file }) => file === "src/home.ts"),
		);
		expect(text).toMatch(/GET\([^)]*public: true/);
		expect(text).not.toMatch(/POST\([^)]*public: true/);
	});

	it("writes nothing while the routes would be open without one, and names them", () => {
		const root = committed(files(`${M}.add(requireLogin);`, LOGIN));
		const { json, status: exit } = write(root);
		expect(json.error).toBeUndefined();
		expect(exit).toBe(1);
		expect(json.written).toEqual([]);
		const [finding] = only(json.findings, "auth-provider");
		expect(finding).toMatchObject({
			level: "blocked",
			message:
				"The routes of AppModule that only a middleware kept closed (GET /api/home, POST /api/home/admin/:id) need an authenticator, and the application names none.",
			fix: expect.stringMatching(
				/^If these are meant for everyone, take the middleware off their path in v4 first\. Else: Add a class/,
			),
		});
	});

	it("reads what a createApp() that is there does", () => {
		const second = (options: string, rule: string) => {
			const all = files(`${M}.add(requireLogin);`, LOGIN);
			return only(
				run(
					project({
						...all,
						...AUTHENTICATOR,
						"src/app.ts": `import { createApp, requireAuth } from "@expressots/core/next";
import { HeaderAuthenticator } from "./authenticator";
void [requireAuth, HeaderAuthenticator];
${all["src/app.ts"]}
export const app = createApp([], { prefix: "/api"${options} });
`,
						"src/main.ts": `import { serve } from "@expressots/micro/node";
import { App, app } from "./app";
async function start(): Promise<void> {
    const v4 = new App();
    await serve(app, { port: 3000, fallback: await v4.getRequestListener() });
}
void start();
`,
					}),
					{ without: ["requireLogin"] },
				).findings,
				rule,
			)[0].message;
		};
		expect(second("", "auth-provider")).toContain(
			"keeps callers out of GET /api/home, POST /api/home/admin/:id, and createApp() has no guard",
		);
		expect(
			second(
				", authenticate: HeaderAuthenticator, guards: [requireAuth()]",
				"middleware-dropped",
			),
		).toContain("on these routes too: GET /api/home");
	});
});

describe("the middleware of a package", () => {
	/** Refuses who has no x-user, and nothing in its name says so. */
	const DOORMAN = {
		"package.json": `{ "name": "v4-project", "private": true, "dependencies": { "zod": "^4.0.0" } }\n`,
		"node_modules/doorman/package.json": `{ "name": "doorman", "version": "1.0.0", "main": "index.js", "types": "index.d.ts" }`,
		"node_modules/doorman/index.d.ts": `declare function doorman(): (req: any, res: any, next: any) => void;
declare namespace doorman { const ready: (req: any, res: any, next: any) => void; }
export = doorman;
`,
		"node_modules/doorman/index.js": `module.exports = () => (req, res, next) => req.headers["x-user"] ? next() : res.sendStatus(401);
module.exports.ready = module.exports();
`,
		"node_modules/compression/package.json": `{ "name": "compression", "version": "1.0.0", "main": "index.js", "types": "index.d.ts" }`,
		"node_modules/compression/index.d.ts": `declare function compression(options?: any): (req: any, res: any, next: any) => void;
export = compression;
`,
		"node_modules/compression/index.js": `module.exports = () => (req, res, next) => next();\n`,
	};
	const IMPORT = 'import doorman from "doorman";';
	const CALLERS: Array<Record<string, string>> = [{}, { "x-user": "ann" }];
	const ASKED = CALLERS.flatMap((headers) => [
		{ path: "/api/home", headers },
		{ path: "/api/home/admin/1", method: "POST", headers },
	]);
	const statuses = async (root: string) => {
		expect(build(root)).toEqual([]);
		return (await answers(root, ASKED)).map(({ status }) => status);
	};
	const write = (root: string) =>
		cli(root, "--write", "--without", "doorman");

	it.each([
		["called", `${M}.add(doorman());`, IMPORT],
		[
			"on a path",
			`${M}.add({ path: "/home", middlewares: [doorman()] } as never);`,
			IMPORT,
		],
		[
			"in a function",
			`${M}.add(own);`,
			`${IMPORT}\nconst own = (req: any, res: any, next: any) => doorman()(req, res, next);`,
		],
	])(
		"refuses with an Authenticator whom it refused: %s",
		async (_name, configure, before) => {
			const root = committed({
				...files(configure, before),
				...DOORMAN,
				...AUTHENTICATOR,
			});
			expect(await statuses(root)).toEqual([401, 401, 200, 201]);
			const { json, status } = configure.includes("own")
				? cli(root, "--write", "--without", "own")
				: write(root);
			expect(json.error).toBeUndefined();
			expect(status).toBe(0);
			expect(only(json.findings, "middleware-dropped")).toHaveLength(1);
			expect(
				fs.readFileSync(path.join(root, "src/home.ts"), "utf8"),
			).not.toContain("public");
			expect(await statuses(root)).toEqual([401, 401, 200, 201]);
		},
	);

	it("keeps its routes on v4 without one, and says why", async () => {
		const root = committed({
			...files(`${M}.add(doorman());`, IMPORT),
			...DOORMAN,
		});
		const [found] = only(run(root).findings, "express-middleware");
		expect(found.message).toContain(
			"upgrade does not read the code of a package, and does not know doorman: it may keep callers out",
		);
		expect(found.fix).toMatch(
			/^If it refuses nobody, as one that only sets a header, take this call away in v4 and run upgrade again\. Else, before/,
		);
		const { json, status } = write(root);
		expect(json.error).toBeUndefined();
		expect(status).toBe(1);
		expect(json.written).toEqual([]);
		expect(only(json.findings, "auth-provider")[0]).toMatchObject({
			level: "blocked",
			message: expect.stringContaining(
				"GET /api/home, POST /api/home/admin/:id",
			),
		});
		const [dropped, ...more] = only(json.findings, "middleware-dropped");
		expect(more).toEqual([]);
		expect(dropped.message).not.toContain("open to anyone");
		expect(dropped.message).toContain(
			"These routes stay on v4, where it still runs: GET /api/home, POST /api/home/admin/:id.",
		);
		expect(await statuses(root)).toEqual([401, 401, 200, 201]);
	});

	it.each([
		["as it is", "doorman.ready", IMPORT, true],
		["in a const", "gate", `${IMPORT}\nconst gate = doorman();`, true],
		["by require", "gate", 'const gate = require("doorman")();', true],
		[
			"known",
			"compression()",
			'import compression from "compression";',
			false,
		],
		[
			"known, by require",
			"gate",
			'const gate = require("compression")({ level: 1 });',
			false,
		],
		[
			"known, in a function",
			"own",
			'import compression from "compression";\nconst own = (req: any, res: any, next: any) => compression()(req, res, next);',
			false,
		],
		[
			"known, given what refuses",
			"compression(hold)",
			'import compression from "compression";\nconst hold = (_req: any, res: any, _next: any) => { res.sendStatus(404); };',
			true,
		],
	])("counts where it is not known: %s", (_name, code, before, isAuth) => {
		const [found] = only(
			run(
				project({
					...files(`${M}.add(${code} as never);`, before),
					...DOORMAN,
				}),
			).findings,
			"express-middleware",
		);
		expect(found.message.includes("may keep callers out")).toBe(isAuth);
	});
});
