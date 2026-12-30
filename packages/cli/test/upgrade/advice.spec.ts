/**
 * Advice that has to work as it is printed: for an upload, a session, an
 * interceptor that reads the context, and a test of both halves.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { Finding, Rule } from "../../src/upgrade/findings";
import { appWith, project, removeProjects, run } from "./project";
import { answers, build, cli, committed, git, type Sent } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(900_000);
afterAll(removeProjects);

const HEAD = `import { controller, FileUpload, Get, Post, request } from "@expressots/adapter-express";
import { CreateModule, type IInterceptor, inject, provide, provideSingleton, UseInterceptors } from "@expressots/core";
`;
const inModule = (name: string, members: string, before = ""): string =>
	`${HEAD}${before}
@controller("/${name.toLowerCase()}") export class ${name} { ${members} }
export const ${name}Module = CreateModule([${name}]);
`;
const HEALTH = inModule("Health", `@Get("/") a() { return { up: true }; }`);
/** An application of these modules, each in a file of its name. */
const shop = (modules: Record<string, string>): Record<string, string> => {
	const names = Object.keys(modules);
	return {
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
				modules[name],
			]),
		),
	};
};
const of = (files: Record<string, string>, rule: Rule): Array<Finding> =>
	run(project(files)).findings.filter((one) => one.rule === rule);
const edit = (
	root: string,
	name: string,
	change: (text: string) => string,
): void => {
	const file = path.join(root, name);
	const before = fs.readFileSync(file, "utf8");
	const after = change(before);
	expect(after).not.toBe(before);
	fs.writeFileSync(file, after);
};
const commit = (root: string): void => {
	git(root, "add", "-A");
	git(root, "commit", "-qm", "next");
};

describe("@FileUpload()", () => {
	const upload = (
		fields = `{ fieldName: "avatar" }`,
		parameter = "@request() req: any",
	) =>
		shop({
			Files: inModule(
				"Files",
				`@Post("/avatar") @FileUpload(${fields}, { limits: { fileSize: 1000 } }) avatar(${parameter}) { return { size: 1 }; }`,
			),
			Health: HEALTH,
		});
	const part = (name: string, value: string, file?: string): string =>
		`--b\r\ncontent-disposition: form-data; name="${name}"${file ? `; filename="${file}"\r\ncontent-type: text/plain` : ""}\r\n\r\n${value}\r\n`;
	const form = (...parts: Array<string>): Omit<Sent, "path"> => ({
		headers: { "content-type": "multipart/form-data; boundary=b" },
		body: `${parts.join("")}--b--\r\n`,
	});
	const json = (value: unknown): Omit<Sent, "path"> => ({
		headers: { "content-type": "application/json" },
		body: JSON.stringify(value),
	});
	const LONG = "x".repeat(2000);
	const ONE = "Send one file as avatar";
	const SENT: Array<[string, Omit<Sent, "path">, number, unknown]> = [
		["a file", form(part("avatar", "x", "a")), 201, { size: 1 }],
		[
			"a file over the limit",
			form(part("avatar", LONG, "a")),
			400,
			"File too large",
		],
		["a text", form(part("avatar", LONG)), 400, ONE],
		[
			"two files",
			form(part("avatar", LONG, "a"), part("avatar", "x", "b")),
			400,
			ONE,
		],
		["JSON", json({ avatar: LONG }), 400, ONE],
		["JSON null", json(null), 400, ONE],
		["an empty form", form(), 400, ONE],
		["no body", {}, 400, ONE],
		["a file in another field", form(part("b", "x", "b")), 400, ONE],
		// v4 refuses this one, as the advice says.
		[
			"a file beside it",
			form(part("avatar", "x", "a"), part("b", "x", "b")),
			201,
			{ size: 1 },
		],
	];

	it("prints a handler that takes one file and refuses the rest", async () => {
		const root = committed(upload());
		const { fix } = run(root).findings.find(
			({ rule }) => rule === "no-v5-form",
		)!;
		const route = /@POST\("\/avatar", \{ [^}]+ \}\)/.exec(fix)![0];
		const check = /const \{ avatar \} = .*?, 400\)/.exec(fix)![0];
		const size = /if \(avatar\.size > limit\) .*?, 400\)/.exec(fix)![0];
		expect(fix).toContain("write status: 201 in the options of the route");
		expect(fix).toContain("v4 refuses files in other fields, v5 does not.");

		expect(cli(root, "--write").json.error).toBeUndefined();
		fs.writeFileSync(
			path.join(root, "src/avatar.ts"),
			`import { AppError, controller, createModule, POST } from "@expressots/core/next";
const limit = 1000;
@controller("/v5")
export class Avatar {
	${route.replace(" })", ", status: 201 })")}
	save({ body }: { body: unknown }) {
		${check};
		${size};
		return { size: avatar.size };
	}
}
export const AvatarModule = createModule([Avatar]);
`,
		);
		edit(
			root,
			"src/app.ts",
			(text) =>
				`import { AvatarModule } from "./avatar";\n${text.replace("createApp([", "createApp([AvatarModule, ")}`,
		);
		expect(build(root)).toEqual([]);
		const got = await answers(
			root,
			SENT.map(([, sent]) => ({
				path: "/api/v5/avatar",
				method: "POST",
				...sent,
			})),
		);
		expect(
			got.map(({ status, body }, n) => [
				SENT[n][0],
				status,
				status === 201 ? body : (body as { detail: string }).detail,
			]),
		).toEqual(SENT.map(([name, , status, body]) => [name, status, body]));
	});

	it("says nothing of other fields where v4 takes any", () => {
		const [{ fix }] = of(upload("{ any: true }"), "no-v5-form");
		expect(fix).not.toContain("other fields");
	});

	it("is the only fix for the @request() beside it", () => {
		const files = upload();
		expect(of(files, "express-response")).toEqual([]);
		expect(of(files, "no-v5-form")).toHaveLength(1);
	});
});

describe("a session", () => {
	const cart = (member: string, before = "") =>
		shop({ Cart: inModule("Cart", member, before), Health: HEALTH });

	it.each([
		["read", `@request() req: any`, "req.session.n"],
		["cast", `@request() req: unknown`, "(req as any).session.n"],
		["taken out", `@request() { session }: any`, "session.n"],
	])("is told to stay on v4 or in a service: %s", (_, parameter, read) => {
		const [{ fix }] = of(
			cart(`@Get("/") a(${parameter}) { return { n: ${read} }; }`),
			"express-response",
		);
		expect(fix).toMatch(/^v5 has no session of its own\. Keep this/);
		expect(fix).toContain("by the caller's id from @principal()");
		// None of them has a session in it.
		expect(fix).not.toContain("@param()");
	});

	it("leaves the parts to the rest that is read", () => {
		const [{ fix }] = of(
			cart(
				`@Get("/") a(@request() req: any) { return { n: req.session.n, a: req.headers.a }; }`,
			),
			"express-response",
		);
		expect(fix).toContain("Take the rest with @param(), @query()");
	});

	it("is not seen in a service of that name", () => {
		const [{ fix }] = of(
			cart(
				`private session = { n: 1 }; @Get("/") a(@request() req: any) { return { n: this.session.n, a: req.headers.a, b: String(req) }; }`,
			),
			"express-response",
		);
		expect(fix).toMatch(/^Take what it reads with @param\(\)/);
	});
});

describe("a session, with its advice followed", () => {
	/** Stands for express-session, which is not installed here: one state for each cookie. */
	const SESSION = `const all = new Map();
module.exports = () => (req, res, next) => {
	let id = /connect\\.sid=(\\w+)/.exec(req.headers.cookie ?? "")?.[1];
	if (!all.has(id)) {
		id = "s" + (all.size + 1);
		all.set(id, {});
		res.setHeader("set-cookie", "connect.sid=" + id);
	}
	req.session = all.get(id);
	next();
};
`;
	const IMPORTS = `import { principal } from "@expressots/adapter-express";
import { type Principal, RequireAuthentication } from "@expressots/core";
import session = require("express-session");
`;
	const cart = (use = "") => `@controller("/cart"${use}) export class Cart {
	@Post("/") add(@request() req: any) { req.session.n = (req.session.n ?? 0) + 1; return { n: req.session.n }; }
	@Get("/") read(@request() req: any) { return { n: req.session.n ?? 0 }; }
}`;
	const ownModule = (name: string, code: string): string =>
		`${HEAD}${IMPORTS}${code}\nexport const ${name}Module = CreateModule([${name}]);\n`;
	const HEALTHY = `@controller("/health") export class Health { @Get("/") a() { return { up: true }; } }`;
	const APP_WIDE = `this.Middleware.session({ type: "store", secret: "x" } as never);`;
	const CALLERS = `import { type AuthProvider } from "@expressots/adapter-express";
import { provide } from "@expressots/core";
@provide(Callers)
export class Callers implements AuthProvider {
	async getUser(req: any): Promise<any> {
		const id = req.headers["x-user"] ?? "";
		return { details: { id }, isAuthenticated: async () => id !== "", isInRole: async () => false, isResourceOwner: async () => false };
	}
}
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
	const start = (code: string, configure: string): string => {
		const root = committed({
			"src/session.d.ts": `declare module "express-session" { const session: any; export = session; }\n`,
			"src/callers.ts": CALLERS,
			"src/shop.ts": `${HEAD}${IMPORTS}${code}
${HEALTHY}
export const ShopModule = CreateModule([Cart, Health]);
`,
			"src/app.ts": appWith("[ShopModule]", {
				before: `import { Callers } from "./callers";\nimport { ShopModule } from "./shop";`,
				configure,
			}),
		});
		fs.writeFileSync(
			path.join(root, "node_modules/express-session/index.js"),
			SESSION,
		);
		return root;
	};
	const sent = (
		headers: Record<string, string>,
		method = "GET",
		at = "cart",
	): Sent => ({ path: `/api/${at}`, method, headers });
	const ask = async (root: string, requests: Array<Sent>) => {
		expect(build(root)).toEqual([]);
		return (await answers(root, requests)).map(({ status, body }) =>
			status < 300 ? [status, body] : [status],
		);
	};
	const about = (root: string, file: string): Array<Finding> =>
		run(root).findings.filter((one) => one.file === file);

	// Where session() runs for the whole application it has a fix of its own,
	// which is followed too: an authenticator, and --without session.
	it.each([
		["of the controller", ", session()", "", [], 200],
		["of the application", "", APP_WIDE, ["--without", "session"], 401],
	])(
		"stays on v4 in a module of its own, and the others move: %s",
		async (_, use, configure, without, anonymous) => {
			const root = start(cart(use), configure);
			const [ann, bob] = [1, 2].map((n) => ({
				cookie: `connect.sid=s${n}`,
			}));
			const requests = [
				// running() has asked for "/" by then: the first of the whole application's.
				...(configure ? [] : [sent({})]),
				sent({}),
				sent(ann, "POST"),
				sent(ann, "POST"),
				sent(bob, "POST"),
				sent(ann),
				sent(bob),
				sent({ "x-user": "ann" }, "GET", "health"),
				sent({}, "GET", "health"),
			];
			const v4 = await ask(root, requests);
			expect(v4.slice(-7, -2)).toEqual([
				[201, { n: 1 }],
				[201, { n: 2 }],
				[201, { n: 1 }],
				[200, { n: 2 }],
				[200, { n: 1 }],
			]);
			expect(
				about(root, "src/shop.ts").some(({ fix }) =>
					fix.includes(
						"Keep this controller on v4, in a module of its own, so that the others can move",
					),
				),
			).toBe(true);

			edit(root, "src/shop.ts", (text) =>
				text
					.replace(cart(use), "")
					.replace("[Cart, Health]", "[Health]"),
			);
			fs.writeFileSync(
				path.join(root, "src/cart.ts"),
				ownModule("Cart", cart(use)),
			);
			edit(
				root,
				"src/app.ts",
				(text) =>
					`import { CartModule } from "./cart";\n${text.replace("([ShopModule]", "([CartModule, ShopModule]")}`,
			);
			if (configure) {
				const [{ fix }] = about(root, "src/app.ts").filter(
					({ rule }) => rule === "express-middleware",
				);
				expect(fix).toContain("a class that implements Authenticator");
				expect(fix).toContain(
					"run upgrade again with --without session",
				);
				fs.writeFileSync(
					path.join(root, "src/header.authenticator.ts"),
					AUTHENTICATOR,
				);
			}
			commit(root);

			const { json } = cli(root, "--write", ...without);
			expect(json.error).toBeUndefined();
			expect(
				json.modules.map(({ name, status }) => `${name} ${status}`),
			).toEqual(["CartModule blocked", "ShopModule written"]);
			expect(await ask(root, requests)).toEqual([
				...v4.slice(0, -1),
				anonymous === 200 ? v4.at(-1) : [anonymous],
			]);
		},
	);

	it("is state in a service, by the caller's id", async () => {
		const root = start(
			cart(),
			`setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, Callers);\n${APP_WIDE}`,
		);
		expect(
			about(root, "src/shop.ts").every(({ fix }) =>
				fix.includes(
					"Or keep the state in a service, by the caller's id from @principal()",
				),
			),
		).toBe(true);
		expect(about(root, "src/shop.ts")).toHaveLength(2);

		edit(root, "src/shop.ts", (text) =>
			text.replace(
				cart(),
				`@provideSingleton(Carts) export class Carts {
	private readonly all = new Map<string, number>();
	add(id: string): number { const n = this.read(id) + 1; this.all.set(id, n); return n; }
	read(id: string): number { return this.all.get(id) ?? 0; }
}
@controller("/cart") export class Cart {
	@inject(Carts) private readonly carts!: Carts;
	@Post("/") @RequireAuthentication() add(@principal() user: Principal<{ id: string }>) { return { n: this.carts.add(user.details.id) }; }
	@Get("/") @RequireAuthentication() read(@principal() user: Principal<{ id: string }>) { return { n: this.carts.read(user.details.id) }; }
}`,
			),
		);
		// Nothing reads a session any more.
		edit(root, "src/app.ts", (text) => text.replace(APP_WIDE, ""));
		fs.writeFileSync(
			path.join(root, "src/header.authenticator.ts"),
			AUTHENTICATOR,
		);
		commit(root);
		expect(about(root, "src/shop.ts")).toEqual([]);

		const [ann, bob] = ["ann", "bob"].map((id) => ({ "x-user": id }));
		const requests = [
			sent(ann, "POST"),
			sent(ann, "POST"),
			sent(bob, "POST"),
			sent(ann),
			sent(bob),
			sent({}),
			sent({}, "GET", "health"),
		];
		const expected = [
			[201, { n: 1 }],
			[201, { n: 2 }],
			[201, { n: 1 }],
			[200, { n: 2 }],
			[200, { n: 1 }],
			[401],
			[200, { up: true }],
		];
		expect(await ask(root, requests)).toEqual(expected);
		const { json } = cli(root, "--write");
		expect(json.error).toBeUndefined();
		expect(json.ok).toBe(true);
		expect(await ask(root, requests)).toEqual(expected);
	});
});

describe("an interceptor that reads the context", () => {
	const READS = `const { url } = context.request; `;
	const timing = `@provide(Timing)
export class Timing implements IInterceptor {
	async intercept(context: any, next: any) { ${READS}const value = await next.handle(); console.log("SAW", url); return value; }
}`;
	const files = shop({
		Users: inModule(
			"Users",
			`@UseInterceptors(Timing) @Get("/") a() { return { a: 1 }; }`,
			timing,
		),
		// Stays on v4 meanwhile.
		Files: inModule(
			"Files",
			`@Post("/") @FileUpload({ fieldName: "a" }) a() { return { a: 1 }; }`,
		),
	});

	it("moves without that, and has it back in v5's form", async () => {
		const root = committed(files);
		const fix = run(root).findings.find(
			({ rule }) => rule === "express-interceptor",
		)!.fix;
		expect(fix).toMatch(/^Take that out, .* upgrade again with --write\./);

		edit(root, "src/users.ts", (text) =>
			text.replace(READS, "").replace(`console.log("SAW", url); `, ""),
		);
		commit(root);
		const { json } = cli(root, "--write");
		expect(json.error).toBeUndefined();
		expect(json.written).toContain("src/users.ts");
		expect(build(root)).toEqual([]);
		commit(root);

		edit(root, "src/users.ts", (text) =>
			text
				.replace(
					/intercept\([^]*?return value; \}/,
					`intercept(context: InterceptorContext, next: () => Promise<unknown>) { const value = await next(); console.log(context.route.path, new URL(context.request.url).pathname); return value; }`,
				)
				.replace(
					/^/,
					`import type { InterceptorContext } from "@expressots/core/next";\n`,
				),
		);
		edit(root, "src/app.ts", (text) =>
			text.replace(
				/(createApp\(\[UsersModule\], \{)/,
				`$1\n    middleware: [async (_request, _ctx, next) => { const answer = await next(); answer.headers.set("x-timed", "1"); return answer; }],`,
			),
		);
		expect(build(root)).toEqual([]);
		commit(root);
		const [answer] = await answers(root, [{ path: "/api/users" }]);
		expect(answer).toMatchObject({ status: 200, body: { a: 1 } });
		expect(answer.headers["x-timed"]).toBe("1");
		const again = run(root).findings;
		expect(
			again.filter(({ rule }) => rule === "express-interceptor"),
		).toEqual([]);
	});
});

describe("a test of both halves", () => {
	it("blocks the last run until its fallback is gone", () => {
		const root = committed({
			...shop({
				Cart: inModule(
					"Cart",
					`@Get("/") a(@request() req: any) { return { a: req.headers.a }; }`,
				),
				Health: HEALTH,
			}),
			"test/v4.ts": `import { createTestApp } from "@expressots/core/testing";
import { App } from "../src/app";
export const v4 = () => createTestApp(App);
`,
		});
		expect(cli(root, "--write").json.error).toBeUndefined();
		const { fix } = run(root).findings.find(
			({ rule }) => rule === "v4-test",
		)!;
		const serving = /serve\(app, .*?\) \}\)/.exec(fix)![0];
		const both = `import { serve } from "@expressots/micro/node";
import { App, app } from "../src/app";
export const both = async () => ${serving};
`;
		fs.writeFileSync(path.join(root, "test/both.ts"), both);
		expect(build(root)).toEqual([]);
		edit(root, "src/cart.ts", (text) =>
			text
				.replace("@request() req: any", "")
				.replace("req.headers.a", "1"),
		);
		commit(root);

		expect(fix).toContain(
			"The last run of upgrade blocks until you take fallback and App out of that test.",
		);
		const blocked = cli(root, "--write").json;
		expect(blocked.written ?? []).toEqual([]);
		expect(JSON.stringify(blocked)).toContain("test/both.ts");

		edit(root, "test/both.ts", (text) =>
			text
				.replace(/, fallback: .*\(\) \}/, " }")
				.replace("{ App, app }", "{ app }"),
		);
		commit(root);
		const last = cli(root, "--write");
		expect(last.json.error).toBeUndefined();
		expect(last.status).toBe(0);
		expect(build(root)).toEqual([]);
	});
});
