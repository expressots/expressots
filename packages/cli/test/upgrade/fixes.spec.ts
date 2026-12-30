/**
 * What a finding tells the reader to do works when it is done word for word.
 * The first part follows every fix on one project, up to the last run.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Finding, Rule } from "../../src/upgrade/findings";
import { isOlder } from "../../src/upgrade/project";
import { formatReport } from "../../src/upgrade/report";
import { upgrade } from "../../src/upgrade/upgrade";
import { RANGE_5 } from "../../src/utils/version";
import {
	appWith,
	contents,
	project,
	removeProjects,
	rules,
	run,
} from "./project";
import { answers, build, cli, committed, git } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_180_000);
afterAll(removeProjects);

const HEAD = `import { controller, FileUpload, Get, Post, response } from "@expressots/adapter-express";
import { CreateModule, inject, provide, provideSingleton, RequireAuthentication } from "@expressots/core";
`;
const found = (findings: ReadonlyArray<Finding>, rule: Rule): Finding =>
	findings.find((one) => one.rule === rule)!;
/** One controller with these members, in one module. */
const route = (members: string, before = "") =>
	project({
		"src/app.ts": appWith("[HomeModule]", {
			before: `import { HomeModule } from "./home";`,
		}),
		"src/home.ts": `${HEAD}${before}
@controller("/home") export class Home { ${members} }
export const HomeModule = CreateModule([Home]);
`,
	});
const text = (root: string, options = {}): string =>
	formatReport(
		upgrade({ cwd: root, modules: [], without: [], ...options }),
	).join("\n");

describe("every fix of one project, followed", () => {
	const TOKENS = `export class Tokens {
    read(header: string | undefined): string | undefined { return header?.replace("Bearer ", ""); }
}
`;
	const FILES: Record<string, string> = {
		"package.json": `{
  "name": "shop",
  "private": true,
  "dependencies": {
    "@expressots/adapter-express": "^4.5.2",
    "@expressots/core": "^4.5.2",
    "zod": "^4.0.0"
  },
  "overrides": { "@expressots/adapter-express": "^4.5.2" }
}
`,
		"src/limits.ts": `export default (options: { windowMs: number; limit: number }) =>
    (request: unknown, response: { setHeader(name: string, value: string): void }, next: () => void): void => {
        response.setHeader("x-limit", String(options.limit));
        next();
    };
`,
		"src/tokens.ts": `import { provideSingleton } from "@expressots/core";
@provideSingleton(Tokens)
${TOKENS}`,
		"src/header-auth.ts": `import type { AuthProvider } from "@expressots/adapter-express";
import { inject, type Principal, provide } from "@expressots/core";
import { Tokens } from "./tokens";
@provide(HeaderAuth)
export class HeaderAuth implements AuthProvider {
    @inject(Tokens) private readonly tokens: Tokens;
    async getUser(request: { headers: { authorization?: string } }): Promise<Principal> {
        const id = this.tokens.read(request.headers.authorization);
        return { details: { id }, isAuthenticated: async () => id !== undefined, isInRole: async (role: string) => role === id, isResourceOwner: async () => false };
    }
}
`,
		"src/header.authenticator.ts": `import { type Authenticator, inject, provideSingleton } from "@expressots/core/next";
import { Tokens } from "./tokens";
@provideSingleton()
export class HeaderAuthenticator implements Authenticator {
    private tokens = inject(Tokens);
    authenticate(request: Request) {
        const id = this.tokens.read(request.headers.get("authorization") ?? undefined);
        return id ? { details: { id }, roles: [id] } : undefined;
    }
}
`,
		"src/auth.ts": `${HEAD}import { Tokens } from "./tokens";
@controller("/auth")
export class Auth {
    @inject(Tokens) private readonly tokens: Tokens;
    @RequireAuthentication() @Get("/me") me() { return { tokens: typeof this.tokens.read }; }
}
export const AuthModule = CreateModule([Auth]);
`,
		"src/files.ts": `${HEAD}
@controller("/files")
export class Files { @FileUpload({ fieldName: "avatar" }) @Post("/avatar") avatar() { return { ok: true }; } }
export const FilesModule = CreateModule([Files]);
`,
		"src/health.ts": `${HEAD}
@controller("/health") export class Health { @Get("/") a() { return { up: true }; } }
export const HealthModule = CreateModule([Health]);
`,
		"src/orders.ts": `${HEAD}
@controller("/orders")
export class Orders {
    @Get("/csv") csv(@response() res: any) {
        res.type("csv");
        res.attachment("orders.csv").send("id,total\\n");
    }
}
export const OrdersModule = CreateModule([Orders]);
`,
		"src/app.ts": appWith(
			"[AuthModule, FilesModule, HealthModule, OrdersModule]",
			{
				before: `import { AuthModule } from "./auth";
import { FilesModule } from "./files";
import { HeaderAuth } from "./header-auth";
import { HealthModule } from "./health";
import limits from "./limits";
import { OrdersModule } from "./orders";

const windowMs = 60_000;
// A minute.
const limiter = limits({ windowMs, limit: 1000 });
`,
				configure: `setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, HeaderAuth);
        this.Middleware.add(limiter);`,
			},
		),
	};
	const WITHOUT = ["--without", "limiter"];
	const REQUESTS = [
		{ path: "/api/orders/csv" },
		{ path: "/api/auth/me" },
		{ path: "/api/auth/me", headers: { authorization: "Bearer ann" } },
	];
	const shown = ({
		status,
		headers,
	}: {
		status: number;
		headers: Record<string, string>;
	}) => ({
		status,
		type: headers["content-type"].replace(/(json);.*$/, "$1"),
		// Express from 5.3.0 quotes a filename only where it must.
		file: headers["content-disposition"]?.replace(
			/filename="([\w.-]+)"/,
			"filename=$1",
		),
	});
	let root: string;
	const edit = (file: string, change: (text: string) => string): void => {
		const at = path.join(root, file);
		const before = fs.readFileSync(at, "utf8");
		const after = change(before);
		expect(after).not.toBe(before);
		fs.writeFileSync(at, after);
	};
	const read = (file: string): string =>
		fs.readFileSync(path.join(root, file), "utf8");
	const commit = (): void => {
		git(root, "add", "-A");
		git(root, "commit", "-qm", "next");
	};

	/** What a later step compares with, or reads on. */
	let v4: Awaited<ReturnType<typeof answers>>;
	let first: ReturnType<typeof cli>["json"];
	let last: ReturnType<typeof cli>["json"];

	/** The steps share the project, so each needs all before it. */
	let passed = 0;
	const step = (
		number: number,
		name: string,
		follow: () => Promise<void>,
	): void =>
		it(`step ${number}: ${name}`, async () => {
			if (passed !== number - 1)
				throw new Error(
					`Not run: step ${passed + 1} did not pass, and this step goes on with its project.`,
				);
			await follow();
			passed = number;
		});

	step(1, "the fixes, and the first --write", async () => {
		root = committed(FILES);
		expect(build(root)).toEqual([]);
		v4 = await answers(root, REQUESTS);
		const { findings, error } = cli(root, ...WITHOUT).json;
		expect(error).toBeUndefined();

		// The two findings about one class say one thing.
		const shared = found(findings, "shared-class");
		expect(shared.fix).toBe(
			"Write Tokens once more under another name, with @provide() of that name, and use the copy in HeaderAuth. List it in no module: v4 finds it by its import. Not if Tokens keeps data both versions must see, such as revoked tokens: then clear every other finding, and all modules move at once. Then run upgrade again.",
		);
		expect(found(findings, "auth-provider").fix).toContain(
			"Do what the shared-class finding of AuthModule says",
		);
		edit("src/header-auth.ts", (text) =>
			text
				.replace('import { Tokens } from "./tokens";\n', "")
				.replace(/\bTokens\b/g, "OwnTokens")
				.replace(
					"@provide(HeaderAuth)",
					`@provide(OwnTokens)\n${TOKENS.replace("Tokens", "OwnTokens")}@provide(HeaderAuth)`,
				),
		);

		const answered = found(findings, "express-response").fix;
		const response = /return (new Response\(.*\} \})\)/.exec(answered)![1];
		expect(response).toBe(
			`new Response("id,total\\n", { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="orders.csv"' } }`,
		);
		edit("src/orders.ts", (text) =>
			text.replace(
				/csv\(@response[\s\S]*?\n {4}\}/,
				`csv() { return ${response}); }`,
			),
		);
		commit();

		first = cli(root, "--write", ...WITHOUT).json;
		expect(first.error).toBeUndefined();
		expect(
			first.modules.map(({ name, status }) => `${name} ${status}`),
		).toEqual([
			"AuthModule written",
			"FilesModule blocked",
			"HealthModule written",
			"OrdersModule written",
		]);
		commit();
	});

	step(2, "the upload by hand, and the last --write", async () => {
		const upload = found(first.findings, "no-v5-form").fix;
		const decorator = /@POST\("\/avatar", .*?\}\)/.exec(upload)![0];
		const check = /const \{ avatar \} = .*?, 400\)/.exec(upload)![0];
		fs.writeFileSync(
			path.join(root, "src/files.ts"),
			`import { AppError, controller, createModule, POST } from "@expressots/core/next";
@controller("/files")
export class Files {
    ${decorator.replace(" })", ", public: true })")} avatar({ body }: { body: unknown }) {
        ${check};
        return { name: avatar.name, size: avatar.size };
    }
}
export const FilesModule = createModule([Files]);
`,
		);
		edit("src/app.ts", (text) =>
			text
				.replace("([FilesModule])", "([])")
				.replace(
					/(createApp\(\s*\[AuthModule, HealthModule, OrdersModule)/,
					"$1, FilesModule",
				),
		);
		commit();

		last = cli(root, "--write", ...WITHOUT).json;
		expect(last.error).toBeUndefined();
		expect(last.ok).toBe(true);
		// Only what v5 uses is left: neither the limiter nor what it needed.
		expect(read("src/app.ts")).not.toMatch(
			/limit|windowMs|A minute|AppExpress/,
		);
	});

	step(3, "v5 answers as v4 did", async () => {
		expect(build(root)).toEqual([]);

		const form = new FormData();
		form.append(
			"avatar",
			new File([new Uint8Array(2 * 1024 * 1024)], "me.png"),
		);
		const sent = new Request("http://localhost", {
			method: "POST",
			body: form,
		});
		const now = await answers(root, [
			...REQUESTS,
			{
				path: "/api/files/avatar",
				method: "POST",
				headers: { "content-type": sent.headers.get("content-type")! },
				body: (await sent.arrayBuffer()) as never,
			},
		]);
		expect(now.slice(0, 3).map(shown)).toEqual(v4.map(shown));
		expect(now[0].body).toBe("id,total\n");
		expect(now[3]).toMatchObject({
			status: 200,
			body: { name: "me.png", size: 2 * 1024 * 1024 },
		});
	});

	step(4, "what is left of v4 goes", async () => {
		// v4's authenticator goes, with its copy, and package.json is cleaned
		// though `overrides` names the adapter.
		expect(
			last.findings.find(({ rule }) => rule === "auth-provider")?.fix,
		).toContain("with what only it used");
		commit();
		git(root, "rm", "-q", "src/header-auth.ts");
		commit();
		// Imports v4's code did not use are left, and named.
		const kept = cli(root).json.notes;
		expect(kept).toEqual([
			expect.stringContaining(
				"keeps @expressots/adapter-express, for src/auth.ts:1, src/health.ts:1 and src/orders.ts:1.",
			),
			expect.stringContaining(
				"package.json keeps v4's API, @expressots/compat under the name @expressots/core, for src/auth.ts:2, src/health.ts:2, src/orders.ts:2.",
			),
		]);
		for (const name of ["auth", "health", "orders"])
			edit(`src/${name}.ts`, (text) =>
				text.replace(
					/^import .* from "@expressots\/(adapter-express|core)";\n/gm,
					"",
				),
			);
		commit();
		const clean = cli(root, "--write").json;
		expect(clean.error).toBeUndefined();

		expect(clean.written).toEqual(
			expect.arrayContaining([
				"package.json",
				"src/app.ts",
				"tsconfig.json",
			]),
		);
		expect(clean.notes).toEqual([
			expect.stringContaining("Install before anything else"),
			"package.json still names @expressots/adapter-express under overrides, and nothing here uses it any more. Take that entry out before you install.",
		]);
		expect(
			Object.keys(JSON.parse(read("package.json")).dependencies),
		).toEqual(["@expressots/core", "@expressots/micro", "zod"]);
	});
});

describe("express-response", () => {
	it.each<[string, string, string]>([
		["json", "res.json({ a: 1 });", "Return the value. For a status"],
		[
			"a status and a header",
			`res.status(201).set({ "X-Id": "7" }).json({ a: 1 });`,
			`return Response.json({ a: 1 }, { status: 201, headers: { "x-id": "7" } })`,
		],
		[
			"a file",
			`res.download("files/plan.pdf");`,
			`return new Response(await readFile("files/plan.pdf"), { headers: { "content-disposition": 'attachment; filename="plan.pdf"', "content-type": "application/pdf" } }), with readFile of "node:fs/promises"`,
		],
		[
			"a cookie",
			`res.cookie("a", "1"); res.send("x");`,
			`return new Response("x", { headers: { "content-type": "text/html; charset=utf-8", "set-cookie": cookie("a", "1") } }), with cookie of "@expressots/core/next"`,
		],
		[
			"two cookies",
			`res.cookie("a", "1").clearCookie("b").end();`,
			`headers: [["set-cookie", cookie("a", "1")], ["set-cookie", cookie("b", "", { maxAge: 0 })]] })`,
		],
		[
			"a redirect",
			`res.redirect("/home");`,
			`return new Response(null, { status: 302, headers: { location: "/home" } })`,
		],
	])("says how to keep %s", (_name, body, fix) => {
		const { findings } = run(
			route(`@Get("/") a(@response() res: any) { ${body} }`),
		);
		// Nothing about an empty answer: the handler gives one itself.
		expect(rules(findings)).toEqual(["blocked express-response"]);
		expect(findings[0].fix).toContain(fix);
	});
});

it.each([
	["IPermissionService", "let your Authenticator return the permission"],
	["ISecurityContext", "let your Authenticator return the permission"],
	["IPermissionHierarchy", "return the roles a role includes too"],
	["IGuardCache", "take it out"],
	["IScopeExtractor", "take it out"],
])("says what replaces v4's own %s", (token, fix) => {
	const { findings } = run(
		route(
			`@inject("${token}") private one: any;\n@Get("/") a() { return { a: 1 }; }`,
		),
	);
	const finding = found(findings, "string-token");
	expect(finding.fix).toContain(fix);
	expect(finding.fix).not.toContain("abstract class");
});

it("says how to write the class that takes a string token's place", () => {
	const { findings } = run(
		route(
			`@inject("IClock") private one: any;\n@Get("/") a() { return { a: 1 }; }`,
		),
	);
	const { fix } = found(findings, "string-token");
	expect(fix).toContain("export abstract class Clock { … }");
	expect(fix).toContain("@provide(Clock) on a class that implements it");
	expect(fix).toContain("Write implements, not extends");
});

it("takes a class of the project where v4's service was", () => {
	const { ok } = run(
		route(
			`@inject(Permissions) private one: Permissions;\n@Get("/") async a() { return { can: await this.one.has("a") }; }`,
			`@provideSingleton(Permissions) export class Permissions { async has(id: string) { return id === "a"; } }`,
		),
	);
	expect(ok).toBe(true);
});

it.each([
	[
		"enableExceptionFilters: true",
		"exception filters",
		"enableExceptionFilters",
	],
	["errorHandler: () => undefined", "the error handler", "errorHandler"],
])("sends no error to a proxy: %s", (option, shown, setting) => {
	const app = (options: string) => ({
		"src/app.ts": appWith("[HomeModule]", {
			before: `import { HomeModule } from "./home";`,
			configure: `this.Middleware.setErrorHandler({ problemJson: true, ${options} } as object);`,
		}),
		"src/home.ts": `${HEAD}
@controller("/home") export class Home { @Get("/") a() { return { a: 1 }; } }
export const HomeModule = CreateModule([Home]);
`,
	});
	const { findings } = run(project(app(option)));
	const finding = found(findings, "express-middleware");
	expect(finding.message).toContain(shown);
	expect(finding.fix).toContain("Throw new AppError(message, status)");
	expect(finding.fix).toContain(`take ${setting} out of setErrorHandler()`);
	expect(finding.fix).not.toContain("proxy");
	expect(run(project(app(""))).ok).toBe(true);
});

describe("a module others wait for", () => {
	const module = (
		name: string,
		body = "",
	) => `import { controller, Get, response } from "@expressots/adapter-express";
import { CreateModule, inject } from "@expressots/core";
import { Users } from "./users";
@controller("/${name.toLowerCase()}")
export class ${name} { @inject(Users) private users: Users; @Get("/") a() { return { n: this.users.n() }; } ${body} }
export const ${name}Module = CreateModule([${name}]);
`;
	const names = ["One", "Two", "Three", "Four"];
	const root = () =>
		project({
			"src/users.ts": `import { provideSingleton } from "@expressots/core";
@provideSingleton(Users) export class Users { n() { return 1; } }
`,
			"src/app.ts": appWith(
				`[${names.map((name) => `${name}Module`).join(", ")}]`,
				{
					before: names
						.map(
							(name) =>
								`import { ${name}Module } from "./${name.toLowerCase()}";`,
						)
						.join("\n"),
				},
			),
			...Object.fromEntries(
				names.map((name) => [
					`src/${name.toLowerCase()}.ts`,
					module(
						name,
						name === "Three"
							? `@Get("/b") b(@response() res: any) { res.json(1); }`
							: "",
					),
				]),
			),
		});

	it("is named once, with those that wait, and --json has all", () => {
		const at = root();
		const { findings } = run(at);
		const waiting = findings.filter(({ waitsFor }) => waitsFor);
		expect(
			[...new Set(waiting.map(({ module }) => module))].sort(),
		).toEqual(["FourModule", "OneModule", "TwoModule"]);
		expect(new Set(waiting.map(({ rule }) => rule))).toEqual(
			new Set(["shared-class"]),
		);
		const shown = text(at);
		expect(shown.match(/BLOCKED/g)).toHaveLength(1);
		expect(shown).not.toContain("shares Users with");
		expect(shown).toContain(
			"WAITING  for ThreeModule: OneModule, TwoModule, FourModule",
		);
		expect(shown).toMatch(/blocked {2}OneModule {4}waits for ThreeModule/);
	});

	it("is named where it was not asked for", () => {
		expect(text(root(), { modules: ["OneModule"] })).toContain(
			"Its findings: expressots upgrade ThreeModule",
		);
	});
});

describe("tests", () => {
	const files = (test: string, more: Record<string, string> = {}) => ({
		"src/app.ts": appWith("[HomeModule]", {
			before: `import { HomeModule } from "./home";`,
		}),
		"src/home.ts": `${HEAD}
@controller("/home") export class Home { @Get("/") a() { return { a: 1 }; } }
export const HomeModule = CreateModule([Home]);
`,
		"test/a.check.ts": `import { createTestApp } from "@expressots/core";
import { App } from "../src/app";
${test}
`,
		...more,
	});
	const ENV = `export const one = createTestApp(App, { env: { KEY: "abc", NODE_ENV: "test" } });
export const two = createTestApp(App, { env: { KEY: "def", URL: "x" } });`;
	const env = (root: string) =>
		run(root).findings.filter(({ message }) => message.includes("`env`"));

	it("say how a test that uses fetch reaches an application without a port", () => {
		const root = project(files("export const one = createTestApp(App);"));
		expect(
			run(root)
				.findings.map(({ fix }) => fix)
				.join(),
		).toContain(
			"await app.handler(new Request(`http://localhost${path}`, init))",
		);
	});

	it("say where to set env before app.ts is imported", () => {
		const [finding, ...rest] = env(project(files(ENV)));
		expect(rest).toEqual([]);
		expect(finding).toMatchObject({ rule: "v4-test", level: "changed" });
		expect(finding.message).toContain("a provider that needs KEY, URL");
		expect(finding.fix).toBe(
			'Set it before the import. Write test/setup-env.ts: Object.assign(process.env, { KEY: "abc", URL: "x" }); and add to jest in package.json: "setupFiles": ["<rootDir>/test/setup-env.ts"]. The tests keep their env.',
		);
	});

	it("set it at the top of a Jest config that is code", () => {
		const [finding] = env(
			project(
				files(ENV, {
					"jest.config.ts": `export default { rootDir: "src" };\n`,
				}),
			),
		);
		expect(finding.fix).toContain(
			'Write at the top of jest.config.ts, below its imports: process.env.KEY = "abc"; process.env.URL = "x"; The tests keep their env.',
		);
	});

	it("say what to do with a value the test makes itself", () => {
		const [finding] = env(
			project(
				files(
					"export const one = createTestApp(App, { env: { KEY: String(Math.random()) } });",
				),
			),
		);
		expect(finding.fix).toContain('{ KEY: "…" }');
		expect(finding.fix).toContain("let the test read it from process.env.");
	});

	const setup = (list: string, more: Record<string, string> = {}) =>
		env(
			project(
				files(ENV, {
					"vitest.config.ts": `export default { ${list} };\n`,
					...more,
				}),
			),
		);

	it("say nothing of env once a setup file has every variable, or none is passed", () => {
		const both = {
			"test/setup.ts": `process.env.KEY = "a";\nprocess.env["URL"] = "b";\n`,
		};
		for (const list of [
			'setupFiles: ["<rootDir>/test/setup.ts"]',
			'setupFiles: ["./test/setup"]',
			'setupFilesAfterEnv: ["<rootDir>/test/setup.ts"]',
			'rootDir: "src", setupFiles: ["<rootDir>/../test/setup.ts"]',
		])
			expect(setup(list, both)).toEqual([]);
		expect(
			env(
				project(
					files(ENV, {
						"jest.config.ts": `process.env.KEY = "a"; process.env.URL = "b";\nexport default {};\n`,
					}),
				),
			),
		).toEqual([]);
		expect(
			env(project(files("export const one = createTestApp(App);"))),
		).toEqual([]);
	});

	it("add what is missing to the setup file that is there", () => {
		const list = 'setupFiles: ["reflect-metadata", "./test/setup.ts"]';
		const [other] = setup(list, {
			"test/setup.ts": `import "reflect-metadata";\n`,
		});
		expect(other.fix).toBe(
			'Set it before the import. Add to test/setup.ts, which vitest.config.ts runs before each test file: Object.assign(process.env, { KEY: "abc", URL: "x" }); The tests keep their env.',
		);
		// One of two, and a name that only contains the other.
		const [part] = setup(list, {
			"test/setup.ts": `process.env.KEY = "a";\nprocess.env.BASE_URL = "b";\n`,
		});
		expect(part.message).toContain("a provider that needs URL then");
		expect(part.fix).toContain('{ URL: "x" }');
	});

	it("add a file to the list that is there, where it names only packages", () => {
		const [finding] = setup('setupFiles: ["reflect-metadata"]');
		expect(finding.fix).toBe(
			'Set it before the import. Write test/setup-env.ts: Object.assign(process.env, { KEY: "abc", URL: "x" }); and add "./test/setup-env.ts" to the list setupFiles that vitest.config.ts has. The tests keep their env.',
		);
		const [inPackage] = env(
			project(
				files(ENV, {
					"package.json": `{ "jest": { "setupFiles": ["reflect-metadata"] } }\n`,
				}),
			),
		);
		expect(inPackage.fix).toContain(
			"to the list setupFiles that jest in package.json has.",
		);
	});

	it("that start both halves as the README shows load, and end", () => {
		const readme = fs.readFileSync(
			path.resolve(__dirname, "../../README.md"),
			"utf8",
		);
		const [, code] =
			/```typescript\n(import type \{ AddressInfo[\s\S]*?)```/.exec(
				readme,
			)!;
		const root = project(
			files("", {
				"src/app.ts": `${appWith("[HomeModule]", {
					before: `import { createApp, controller, createModule, GET } from "@expressots/core/next";
import { HomeModule } from "./home";
@controller("/users") class Users { @GET("/") a() { return [1]; } }`,
				})}
export const app = createApp([createModule([Users])], { prefix: "/api" });
`,
				"test/a.check.ts": "",
				"test/both.spec.ts": code
					.replace("/api/orders", "/api/home")
					.replace("/api/users/1", "/api/users"),
				"jest.config.js": `module.exports = { transform: { "\\\\.ts$": [${JSON.stringify(require.resolve("ts-jest"))}, { diagnostics: false }] } };\n`,
			}),
			undefined,
			undefined,
			true,
		);
		const { status, stderr } = spawnSync(
			process.execPath,
			[require.resolve("jest/bin/jest"), "test/both.spec.ts"],
			{ cwd: root, encoding: "utf8" },
		);
		expect(stderr).toContain("1 passed");
		expect(stderr).not.toContain("did not exit");
		expect(status).toBe(0);
	});
});

describe("the packages", () => {
	const HOME = {
		"src/app.ts": appWith("[HomeModule]", {
			before: `import { HomeModule } from "./home";`,
		}),
		"src/home.ts": `${HEAD}
@controller("/home") export class Home { @Get("/") a() { return { a: 1 }; } }
export const HomeModule = CreateModule([Home]);
`,
	};
	const micro = (root: string, version: string): void => {
		const at = path.join(root, "node_modules/@expressots/micro");
		const from = fs.realpathSync(at);
		fs.unlinkSync(at);
		fs.mkdirSync(at);
		for (const name of fs.readdirSync(from))
			if (name !== "package.json")
				fs.symlinkSync(
					path.join(from, name),
					path.join(at, name),
					"junction",
				);
		const manifest = JSON.parse(
			fs.readFileSync(path.join(from, "package.json"), "utf8"),
		);
		fs.writeFileSync(
			path.join(at, "package.json"),
			JSON.stringify({ ...manifest, version }),
		);
	};

	it("name an older @expressots/micro, and the version to install", () => {
		const root = project(HOME);
		micro(root, "4.0.0");
		const before = contents(root);
		const { findings } = run(root);
		const [finding] = findings.filter(({ level }) => level === "blocked");
		expect(finding).toMatchObject({ module: "*", file: "package.json" });
		expect(finding.message).toContain("@expressots/micro 4.0.0");
		expect(finding.fix).toMatch(
			/^npm install @expressots\/micro@\d+\.\d+\.\d+\S*\. Then/,
		);
		expect(contents(root)).toEqual(before);
	});

	it.each([
		["4.5.9", "4.6.0", true],
		["4.6.0", "4.6.0", false],
		["4.10.0", "4.9.0", false],
		["4.6.0-beta.2", "4.6.0", true],
		["4.6.0-beta.2", "4.6.0-beta.10", true],
		["4.6.0", "4.6.0-beta.1", false],
	])("know that %s is older than %s: %s", (one, other, isTrue) => {
		expect(isOlder(one, other)).toBe(isTrue);
	});

	const version = (core: string, more = "", files = {}): string => {
		const root = project({
			...HOME,
			"package.json": `{ "dependencies": { "@expressots/core": "${core}" }${more} }\n`,
			...files,
		});
		const [change] = run(root).changes.filter(
			({ file }) => file === "package.json",
		);
		return /"@expressots\/micro": "([^"]*)"/.exec(change.edits[0].new)![1];
	};
	const tarballs = {
		"packs/expressots-core-4.6.0-linked-aa11bb22.tgz": "",
		"packs/expressots-core-4.6.0.tgz": "",
		"packs/expressots-micro-4.6.0-linked-cc33dd44.tgz": "",
		"packs/expressots-micro-4.6.0.tgz": "",
	};

	it("take micro's tarball beside core's, never core's own", () => {
		expect(
			version("file:packs/expressots-core-4.6.0.tgz", "", tarballs),
		).toBe("file:packs/expressots-micro-4.6.0.tgz");
		expect(
			version(
				"file:packs/expressots-core-4.6.0-linked-aa11bb22.tgz",
				"",
				tarballs,
			),
		).toBe("file:packs/expressots-micro-4.6.0-linked-cc33dd44.tgz");
		expect(version("link:../core")).toBe("link:../micro");
		// Not there: the version, which can be installed.
		expect(version("file:else/expressots-core-4.6.0.tgz")).toMatch(
			/^\d+\.\d+\.\d+/,
		);
	});

	it("take the version the overrides pin", () => {
		expect(
			version(
				"file:packs/expressots-core-4.6.0.tgz",
				`, "overrides": { "@expressots/micro": "file:/x/m.tgz" }`,
			),
		).toBe("file:/x/m.tgz");
	});

	it("stay where code uses them, and the report says where", () => {
		const root = project({
			"expressots.config.ts": `export default { sourceRoot: "src", entryPoint: "main", preview: "v5" };\n`,
			"package.json": `{ "dependencies": { "@expressots/adapter-express": "4", "@expressots/core": "4", "express": "5" } }\n`,
			"src/app.ts": `import { createApp, createModule } from "@expressots/core/next";
// It was "express" once.
export const HomeModule = createModule([]);
export const app = createApp([HomeModule]);
`,
			"src/main.ts": "export const word = 'express';\n",
			"tools/old.js": `const adapter = 1;\nrequire("@expressots/adapter-express");\n`,
		});
		const { changes, notes } = run(root);
		// An adapter of v4 needs v4's API under core's name.
		expect(changes.map(({ file }) => file)).toEqual(["package.json"]);
		// With the quote that ends it: `^5.0.0` also starts a candidate's range.
		expect(JSON.stringify(changes)).toContain(
			JSON.stringify(`npm:@expressots/compat@${RANGE_5}"`).slice(1, -1),
		);
		expect(notes).toEqual([
			"package.json keeps @expressots/adapter-express, for tools/old.js:2. Once nothing there needs it, run expressots upgrade --write again to take it out.",
		]);
		fs.unlinkSync(path.join(root, "tools/old.js"));
		const after = run(root);
		expect(after.notes).toBeUndefined();
		expect(JSON.stringify(after.changes)).toContain("package.json");
	});
});

describe("a type error that is no module's", () => {
	const MIXED = {
		"expressots.config.ts": `export default { sourceRoot: "src", entryPoint: "main", preview: "v5" };\n`,
		"src/done.ts": `import { controller, createModule, GET } from "@expressots/core/next";
@controller("/done") export class Done { @GET("/") a() { return { a: 1 }; } }
export const DoneModule = createModule([Done]);
`,
		"src/app.ts": `${appWith("[]", {
			before: `import { createApp } from "@expressots/core/next";
import { DoneModule } from "./done";`,
		})}
export const app = createApp([DoneModule], { prefix: "/api" });
`,
		"src/main.ts": `import { serve } from "@expressots/micro/node";
import { App, app } from "./app";

async function main(): Promise<void> {
    const v4 = new App();
    await serve(app, { port: 3000, fallback: await v4.getRequestListener() });
}

void main();
`,
	};
	const errors = (files: Record<string, string>) =>
		run(project({ ...MIXED, ...files })).findings.filter(
			({ rule }) => rule === "type-error",
		);

	it("is v5 code that still needs v4's empty class", () => {
		const [error] = errors({
			"src/old.ts": `import { App } from "./app";\nexport const old = new App();\n`,
		});
		expect(error).toMatchObject({ module: "*", file: "src/old.ts" });
		expect(error.fix).toContain("No module is left on v4");
		expect(error.fix).not.toContain("Change the v4 code");
	});

	it("is a test that still falls back to v4, and says what to take out", () => {
		const line = (fallback: string) =>
			`import { serve } from "@expressots/micro/node";
import { ${fallback ? "App, " : ""}app } from "../src/app";
export const both = async () => serve(app, { port: 0${fallback} });
`;
		const [error] = errors({
			"test/both.check.ts": line(
				", fallback: await new App().getRequestListener()",
			),
		});
		expect(error.fix).toContain("take fallback out of this serve()");
		expect(errors({ "test/both.check.ts": line("") })).toEqual([]);
	});

	const started = (main: string) =>
		run(
			project({
				"src/app.ts": appWith("[HomeModule]", {
					before: `import { HomeModule } from "./home";`,
				}),
				"src/home.ts": `${HEAD}
@controller("/home") export class Home { @Get("/") a() { return { a: 1 }; } }
export const HomeModule = CreateModule([Home]);
`,
				"src/main.ts": `import { bootstrap } from "@expressots/core";
import { App } from "./app";
const { PORT } = process.env;
${main}
`,
			}),
		);

	it.each([
		[
			"what main.ts gives serve()",
			"void bootstrap(App, { port: (PORT ? 1 : null) as number | null });",
			"void bootstrap(App, { port: PORT ? 1 : 3000 });",
			"port is a number or a string, never null",
		],
		[
			"code that needs the class",
			"void bootstrap(App, { port: 3000 });\nexport const name = App.name;",
			"void bootstrap(App, { port: 3000 });",
			"Take out what needs the class",
		],
	])("is %s", (_name, before, after, fix) => {
		const error = found(started(before).findings, "type-error");
		expect(error).toMatchObject({ module: "*", file: "src/main.ts" });
		expect(error.fix).toContain(fix);
		expect(started(after).ok).toBe(true);
	});
});

it("pack:local stops before it packs what was not built", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-pack-"));
	try {
		const write = (file: string, content: string): void => {
			const at = path.join(root, file);
			fs.mkdirSync(path.dirname(at), { recursive: true });
			fs.writeFileSync(at, content);
		};
		const script = "scripts/pack-local.mjs";
		for (const file of [
			script,
			"scripts/release/exec.mjs",
			"scripts/release/steps.mjs",
		]) {
			write(
				file,
				fs.readFileSync(
					path.resolve(__dirname, "../../../..", file),
					"utf8",
				),
			);
		}
		write(
			"packages/one/package.json",
			`{ "name": "@x/one", "version": "1.0.0", "main": "./lib/index.js" }`,
		);
		write(".local-packs/kept.tgz", "");
		const { status, stderr } = spawnSync(
			process.execPath,
			[path.join(root, script)],
			{ encoding: "utf8" },
		);
		expect(status).toBe(1);
		expect(stderr).toContain("@x/one (no packages/one/lib/index.js)");
		expect(stderr).toContain("Run pnpm build first");
		expect(fs.existsSync(path.join(root, ".local-packs/kept.tgz"))).toBe(
			true,
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
