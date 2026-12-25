/** What holds a module back, or says more, while others stay on v4. */

import * as fs from "node:fs";
import * as path from "node:path";
import {
	appWith,
	fixture,
	project,
	removeProjects,
	rules,
	run,
} from "./project";

jest.setTimeout(60_000);
afterAll(removeProjects);

const HEAD = `import { All, controller, Get, Head, Post, Put, Version, response } from "@expressots/adapter-express";
import { CreateModule, inject, provideSingleton } from "@expressots/core";
`;
/** `Moves` could move; `Stays` cannot, since it takes the response. */
const pair = (
	moves: string,
	stays: string,
	on = "",
): Record<string, string> => ({
	"src/app.ts": appWith("[MovesModule, StaysModule]", {
		before: `import { MovesModule } from "./moves";\nimport { StaysModule } from "./stays";`,
	}),
	"src/moves.ts": `${HEAD}
@controller("/users") export class Moves { ${moves} }
export const MovesModule = CreateModule([Moves]);
`,
	"src/stays.ts": `${HEAD}
@controller("/users") ${on} export class Stays {
    @Get("/stays/on/v4") v4(@response() res: { json(value: unknown): number }) { return res.json(1); }
    ${stays}
}
export const StaysModule = CreateModule([Stays]);
`,
});
const one = (decorator: string, name = "a") =>
	`${decorator} ${name}() { return { a: 1 }; }`;

it.each<[string, string, string, string, boolean]>([
	[
		"moves over",
		one('@Get("/:id")'),
		one('@Get("/export")'),
		"would also catch GET /api/users/export",
		true,
	],
	[
		"moves from behind",
		one('@Get("/export")'),
		one('@Get("/:id")'),
		"GET /api/users/:id of StaysModule, still on v4, catches some",
		true,
	],
	[
		"is in the way of @All",
		one('@Post("/:id")'),
		one('@All("/export")'),
		"would also catch ALL /api/users/export",
		true,
	],
	[
		"is in the way of @Head",
		one('@Get("/:id")'),
		one('@Head("/export")'),
		"would also catch HEAD /api/users/export",
		true,
	],
	[
		"has another method",
		one('@Get("/:id")'),
		one('@Post("/:id")'),
		"",
		false,
	],
])("a route that %s", (_name, moves, stays, message, isBlocked) => {
	const { findings, modules } = run(project(pair(moves, stays)));
	const found = findings.filter(({ rule }) => rule === "shadowed-route");
	expect(modules[0].status).toBe(isBlocked ? "blocked" : "ready");
	if (isBlocked)
		expect(found.map((one) => one.message).join("\n")).toContain(message);
	else expect(found).toEqual([]);
});

it("compares a route with the version v4 puts before it", () => {
	const versioned = (path: string) =>
		run(
			project(
				pair(
					one(`@Get("${path}")`),
					one('@Get("/list")'),
					'@Version("1")',
				),
			),
		).modules[0].status;
	// v4 serves /api/v1/users/list, not /api/users/list.
	expect(versioned("/list")).toBe("ready");
});

const USERS = `${HEAD}
@provideSingleton(Users) export class Users { all() { return ["ada"]; } }
`;

it("takes a commented module out of the list as the user wrote it", () => {
	const files = pair(one('@Get("/")'), one('@Get("/other")'));
	files["src/clock.ts"] =
		`import { provideSingleton } from "@expressots/core";
@provideSingleton(Clock) export class Clock { now(): number { return 1; } }
`;
	files["src/app.ts"] = appWith(
		`[
        // shared
        CreateModule([Clock]),
        MovesModule, // first
        StaysModule, // stays on v4
    ]`,
		{
			before: `import { Clock } from "./clock";\nimport { MovesModule } from "./moves";\nimport { StaysModule } from "./stays";`,
		},
	);
	const { changes } = run(project(files));
	const text = JSON.stringify(
		changes.find(({ file }) => file === "src/app.ts"),
	);
	expect(text).toContain("createModule([Clock])");
	expect(text).toContain("MovesModule");
});

it("keeps what v4's authenticator injects on v4 with it", () => {
	const root = fixture("mixed", {
		"src/tokens.ts": `import { provideSingleton } from "@expressots/core";
@provideSingleton(Tokens) export class Tokens { read(value: unknown): string { return String(value ?? ""); } }
`,
		"src/header-auth.provider.ts": `import type { AuthProvider } from "@expressots/adapter-express";
import { inject, type Principal, provide } from "@expressots/core";
import { Tokens } from "./tokens";
export interface Account { id: string }
@provide(HeaderAuthProvider)
export class HeaderAuthProvider implements AuthProvider {
    @inject(Tokens) private tokens: Tokens;
    async getUser(req: { headers: Record<string, unknown> }): Promise<Principal<Account>> {
        const id = this.tokens.read(req.headers["x-user"]);
        return { details: { id }, isAuthenticated: async () => id !== "", isInRole: async () => false, isResourceOwner: async () => false };
    }
}
`,
		"src/health/health.controller.ts": `import { controller, Get } from "@expressots/adapter-express";
import { inject } from "@expressots/core";
import { Tokens } from "../tokens";
@controller("/health") export class HealthController {
    @inject(Tokens) private tokens: Tokens;
    @Get("/") health() { return { status: this.tokens.read("ok") }; }
}
`,
	});
	const { findings, modules } = run(root);
	expect(modules.map(({ status }) => status)).toEqual([
		"ready",
		"blocked",
		"blocked",
		"blocked",
		"ready",
	]);
	expect(
		findings.find(({ rule }) => rule === "shared-class")?.message,
	).toContain("shares Tokens with HeaderAuthProvider, v4's authenticator");
});

it("does not let guards move without an authenticator", () => {
	const root = fixture("mixed", {
		"src/header.authenticator.ts": "export {};\n",
	});
	const { findings, modules, changes } = run(root);
	expect(modules[4]).toMatchObject({
		name: "AdminModule",
		status: "blocked",
	});
	expect(
		rules(findings.filter(({ module }) => module === "AdminModule")),
	).toContain("blocked auth-provider");
	// What is open says so, and what is added later is closed.
	const app = changes.find(({ file }) => file === "src/app.ts")?.edits;
	expect(JSON.stringify(app)).toContain("guards: [requireAuth()]");
	expect(JSON.stringify(changes)).toContain("public: true");
});

describe("an application that is there already", () => {
	const both = (options: string, configure = "") => {
		const files = pair(one('@Get("/list")'), "");
		return project({
			...files,
			"expressots.config.ts": `const config = { sourceRoot: "src", entryPoint: "main", preview: "v5" };
export default config;
`,
			"src/done.ts": `import { controller, createModule, GET } from "@expressots/core/next";
@controller("/done") export class Done { @GET("/") a() { return { a: 1 }; } }
export const DoneModule = createModule([Done]);
`,
			"src/app.ts": `${appWith("[MovesModule, StaysModule]", {
				before: `import { createApp } from "@expressots/core/next";
import { cors, secureHeaders } from "@expressots/micro/middleware";
import { DoneModule } from "./done";
import { MovesModule } from "./moves";
import { StaysModule } from "./stays";
export const used = [cors, secureHeaders];`,
				configure,
			})}
export const app = createApp([DoneModule]${options});
`,
			"src/main.ts": `import { serve } from "@expressots/micro/node";
import { App, app } from "./app";
const v4 = new App();
void v4.getRequestListener().then((fallback) => serve(app, { fallback, trustProxy: false }));
`,
		});
	};
	const edits = (root: string) =>
		JSON.stringify(
			run(root).changes.find(({ file }) => file === "src/app.ts")?.edits,
		);

	it("gets the modules that move, and nothing else changes", () => {
		const root = both(', { prefix: "/api" }');
		expect(edits(root)).toContain(
			'createApp([DoneModule, MovesModule], { prefix: \\"/api\\" })',
		);
		const { findings, changes, modules } = run(root);
		expect(modules.map(({ name, status }) => `${name} ${status}`)).toEqual([
			"MovesModule ready",
			"StaysModule blocked",
			"DoneModule v5",
		]);
		expect(rules(findings)).toContain("changed mixed-state");
		expect(changes.map(({ file }) => file)).not.toContain("src/main.ts");
	});

	it("must not have a route of a module that moves", () => {
		const root = both(', { prefix: "/api" }');
		const at = path.join(root, "src/done.ts");
		const text = fs.readFileSync(at, "utf8");
		const serve = (route: string) =>
			fs.writeFileSync(at, text.replace('@GET("/")', route));
		const shadowed = () =>
			run(root).findings.filter(({ rule }) => rule === "shadowed-route");
		fs.writeFileSync(
			path.join(root, "src/moves.ts"),
			pair(one('@Get("/:id")'), "")["src/moves.ts"].replace(
				"/users",
				"/done",
			),
		);
		// v5 has the literal path first, and keeps it.
		serve('@GET("/latest")');
		expect(shadowed()).toEqual([]);
		serve('@GET("/:key")');
		expect(shadowed()).toEqual([
			expect.objectContaining({
				level: "blocked",
				module: "MovesModule",
				message:
					"GET /api/done/:id (Moves.a) answers the same requests as GET /api/done/:key (Done.a), on v5 already, and createApp() refuses to start with both (EXP1009).",
			}),
		]);
	});

	it("must have the same prefix", () => {
		const { findings, changes } = run(both(""));
		expect(changes).toEqual([]);
		expect(findings[0]).toMatchObject({
			rule: "unknown-code",
			message: expect.stringContaining('App has "/api"'),
		});
	});

	it("must have what replaces v4's middleware", () => {
		const configure = `this.Middleware.security({ headers: "helmet", cors: true });`;
		const { findings, changes } = run(
			both(
				', { prefix: "/api", middleware: [cors({ origin: "*" })] }',
				configure,
			),
		);
		expect(changes).toEqual([]);
		expect(findings[0]).toMatchObject({
			rule: "express-middleware",
			level: "blocked",
			message: expect.stringContaining("applies helmet, and createApp()"),
			fix: expect.stringContaining("--without helmet"),
		});
	});

	it("is found in app.ts, or everything waits", () => {
		const root = both(', { prefix: "/api" }');
		const other = project(
			{
				"src/second.ts": `import { createApp } from "@expressots/core/next";
export const second = createApp([]);
`,
			},
			root,
			{},
		);
		const { findings, changes } = run(other);
		expect(changes).toEqual([]);
		expect(findings[0].message).toContain(
			"the project's one v5 application",
		);
	});
});

it("says to name a module that createApp() could not", () => {
	const files = pair(one('@Get("/list")'), "");
	const { findings } = run(
		project({
			...files,
			"src/app.ts": appWith("[...ALL]", {
				before: `import { ALL } from "./all";`,
			}),
			"src/all.ts": `import { CreateModule } from "@expressots/core";
import { Moves } from "./moves";
import { StaysModule } from "./stays";
export const ALL = [CreateModule([Moves]), StaysModule];
`,
		}),
	);
	expect(findings.find(({ file }) => file === "src/all.ts")).toMatchObject({
		level: "blocked",
		rule: "unknown-code",
		fix: expect.stringContaining("export const UserModule"),
	});
});

it("writes status: 204 where v4 may have dropped a value, and only there", () => {
	const { changes, notes } = run(
		project({
			"src/app.ts": appWith("[UserModule]", {
				before: `import { UserModule } from "./users";`,
			}),
			"src/users.ts": `${USERS}
@controller("/users") export class UserController {
    @inject(Users) private users: Users;
    @Put("/value") value() { return { a: 1 }; }
    @Put("/null") none() { return null; }
    @Put("/hidden") hidden(): void { return this.users.all() as never as void; }
    @Put("/later") async later(): Promise<void> { await Promise.resolve(); }
    @Put("/early") early() { if (this.users.all().length) return; this.users.all().map((one) => { return one; }); }
    @Put("/nothing") nothing() { return undefined; }
}
export const UserModule = CreateModule([UserController]);
`,
		}),
	);
	const text = changes
		.find(({ file }) => file === "src/users.ts")!
		.edits.map((edit) => edit.new)
		.join("\n");
	expect(text.match(/@PUT\(.*/g)).toEqual([
		expect.stringMatching(/^@PUT\("\/value", \{ status: 204 \}\)/),
		expect.stringMatching(/^@PUT\("\/null", \{ status: 204 \}\)/),
		expect.stringMatching(/^@PUT\("\/hidden", \{ status: 204 \}\)/),
		expect.stringMatching(/^@PUT\("\/later"\)/),
		expect.stringMatching(/^@PUT\("\/early"\)/),
		expect.stringMatching(/^@PUT\("\/nothing"\)/),
	]);
	expect(notes).toEqual([
		"v4 answered 204 on these and dropped what the handler returns, so they say status: 204. Delete it to send the value: PUT /api/users/value, PUT /api/users/null, PUT /api/users/hidden.",
	]);
});

describe("the last module", () => {
	const last = (files: Record<string, string>, modules = "[MovesModule]") =>
		run(
			project({
				"expressots.config.ts": `const config = { sourceRoot: "src", entryPoint: "main", preview: "v5" };
export default config;
`,
				"src/moves.ts": pair(one('@Get("/list")'), "")["src/moves.ts"],
				"src/done.ts": `import { controller, createModule, GET } from "@expressots/core/next";
@controller("/done") export class Done { @GET("/") a() { return { a: 1 }; } }
export const DoneModule = createModule([Done]);
`,
				"src/app.ts": `${appWith(modules, {
					before: `import { createApp } from "@expressots/core/next";
import { DoneModule } from "./done";
import { MovesModule } from "./moves";`,
				}).replace("export class", "export default class")}
export const app = createApp([DoneModule], { prefix: "/api" });
`,
				...files,
			}),
		);
	const MAIN = `import { serve } from "@expressots/micro/node";
import App, { app } from "./app";

async function main(): Promise<void> {
    const v4 = new App();
    await serve(app, { port: 3000, fallback: await v4.getRequestListener() });
}

void main();
`;
	const text = ({ changes }: ReturnType<typeof run>, name: string) =>
		changes
			.find(({ file }) => file === name)
			?.edits.map((edit) => edit.new)
			.join("\n");

	it("leaves the rest of a main.ts that someone changed", () => {
		const result = last({
			"src/main.ts": `import { serve } from "@expressots/micro/node";
import Shop, { app } from "./app";

async function start(): Promise<void> {
    console.log("starting");
    const v4 = new Shop();
    await serve(app, {
        fallback: await v4.getRequestListener(),
        trustProxy: 1, // the load balancer
    });
}

void start();
`,
			"test/both.ts": `import { createTestApp } from "@expressots/core/testing";
import Shop, { app } from "../src/app";
export const both = () => [createTestApp(Shop), createTestApp(app)];
`,
		});
		expect(
			result.findings.filter(({ level }) => level === "blocked"),
		).toEqual([]);
		const all = result.changes
			.filter(({ file }) => /main|both/.test(file))
			.map(({ file, edits }) => ({ file, edits }));
		expect(all).toMatchSnapshot();
		expect(text(result, "src/app.ts")).toContain("export default app;");
	});

	it("drops a second import of the app, not what shares its line", () => {
		const { changes } = last({
			"src/app.ts": `${appWith("[MovesModule]", {
				before: `import { createApp } from "@expressots/core/next";
import { DoneModule } from "./done";
import { MovesModule } from "./moves";`,
			})}
export const app = createApp([DoneModule], { prefix: "/api" });
`,
			"src/main.ts": MAIN.replace("App, { app }", "{ App, app }"),
			"test/both.ts": `import { createTestApp } from "@expressots/core/testing"; import { App } from "../src/app"; import { app } from "../src/app"; import { DoneModule } from "../src/done"; // all
export const both = () => [createTestApp(App), createTestApp(app), DoneModule];
`,
		});
		const { edits } = changes.find(({ file }) => file === "test/both.ts")!;
		expect(edits.map((edit) => edit.new).join("\n")).toBe(
			`import { createTestApp } from "@expressots/core/testing"; import { app } from "../src/app"; import { DoneModule } from "../src/done"; // all
export const both = () => [createTestApp(app), createTestApp(app), DoneModule];`,
		);
	});

	it.each([
		[
			"in app.ts",
			`const modules: Array<ContainerModule> = [];
const first: ContainerModule = modules[0];
void first;`,
			"unknown-code",
		],
		[
			"in a file beside it",
			"const modules: Array<any> = [];",
			"type-error",
		],
	])("ends where what is left does not compile, %s", (_n, list, rule) => {
		const { ok, changes, findings } = last(
			{
				"src/app.ts": `${appWith("modules", {
					before: `import { type ContainerModule } from "@expressots/core";
import { createApp } from "@expressots/core/next";
import { DoneModule } from "./done";
${list}`,
				}).replace("export class", "export default class")}
export const app = createApp([DoneModule], { prefix: "/api" });
`,
				"src/moves.ts": "export {};\n",
				"src/health.ts": `import App from "./app";
export const listener = (one: App) => one.getRequestListener();
`,
				"src/main.ts": MAIN,
			},
			"[]",
		);
		expect(ok).toBe(false);
		expect(changes).toEqual([]);
		const blocked = findings.filter(({ level }) => level === "blocked");
		expect(new Set(blocked.map(({ module }) => module))).toEqual(
			new Set(["*"]),
		);
		expect(blocked.map((finding) => finding.rule)).toContain(rule);
	});

	it("may be deleted by hand: the empty class goes, and serve() stands alone", () => {
		const result = last(
			{
				"src/main.ts": MAIN,
				"src/moves.ts": "export const MovesModule = undefined;\n",
			},
			"[]",
		);
		expect(result.ok).toBe(true);
		expect(text(result, "src/main.ts")).toContain(
			"void serve(app, { port: 3000 });",
		);
		expect(text(result, "src/main.ts")).not.toContain("App,");
		expect(JSON.stringify(result.changes)).not.toContain(
			'"new":"class App',
		);
	});
});
