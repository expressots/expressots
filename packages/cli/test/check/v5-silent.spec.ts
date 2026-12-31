/**
 * What a v5 project gets wrong and only a request shows, or nothing at all: a
 * listener nobody lists, a path and a schema that do not fit, a handler that
 * cannot be called, a controller that changes itself, and a lifecycle method
 * with another name. Each fix is followed to the letter, and the application
 * asked again.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { meantMethod } from "../../src/check/v5-classes";
import {
	CORE,
	TSX,
	check,
	folder,
	inBothModes,
	link,
	project,
	run,
	type Outcome,
} from "../support/v5-project";

// Every test below starts tsx.
jest.setTimeout(330_000);

/** The `summary` and `fix` of each mistake of a failed check. */
const said = ({ error }: Outcome): Array<{ summary: string; fix: string }> =>
	(error?.message ?? "").split("\n\n").map((one) => ({
		summary: one.split("\n")[0],
		fix: /^ {2}Fix: (.*)$/m.exec(one)?.[1] ?? "",
	}));

/** Asks an application for some addresses, as `GET /a 200 ok`. */
async function ask(
	dir: string,
	...addresses: Array<string>
): Promise<Array<string>> {
	fs.writeFileSync(
		path.join(dir, "src/ask.ts"),
		`import { app } from "./app.js";
void (async () => {
	for (const address of ${JSON.stringify(addresses)}) {
		const [method, url] = address.split(" ");
		const answer = await app.handler(new Request("http://x" + url, { method }), {} as never, { waitUntil() {} } as never);
		console.log("> " + address + " " + answer.status + " " + (await answer.text()).slice(0, 40));
	}
	process.exit(0);
})();
`,
	);
	const { stdout, stderr } = await run([TSX, "src/ask.ts"], dir);
	const lines = stdout.split("\n").filter((line) => line.startsWith("> "));
	if (lines.length === 0) throw new Error(stderr);
	return lines.map((line) => line.slice(2));
}

describe("a listener that no module lists", () => {
	const code = `
class Paid { constructor(readonly id = 1) {} }
@onEvent(Paid) export class Heard { handle() {} }
@onEvent(Paid) export class Lost { handle() {} }
@onEvent(Paid) export abstract class Base { handle() {} }
@controller("/a") class A {
	// Created with A, and subscribed all the same to nothing.
	private readonly lost = inject(Lost);
	@GET("/", { public: true }) list() { return "ok"; }
}
export const app = createApp([createModule([A, Heard])]);
`;
	it("is a warning with its event, and none once it is listed", async () => {
		for (const { outcome, printed } of await inBothModes(code)) {
			expect(outcome.ok).toBe(true);
			expect(outcome.warnings).toEqual([
				expect.objectContaining({
					code: "EXP4002",
					summary:
						"Lost is in no module of this application, so it never hears Paid.",
					fix: "Add Lost to a createModule([...]), and that module to createApp([...]).",
				}),
			]);
			expect(printed).toContain("Requested by: src/app.ts:");
		}
		for (const { outcome } of await inBothModes(
			code.replace("[A, Heard]", "[A, Heard, Lost]"),
		))
			expect(outcome).not.toHaveProperty("warnings");
	});

	it("is a warning without the source of an event that has no name", async () => {
		const { outcome } = await check(
			project(
				"standard",
				`
@onEvent(class { constructor(readonly id = 1) {} }) export class Lost { handle() {} }
export const app = createApp([createModule([])]);
`,
			),
		);
		expect(outcome.warnings?.map(({ summary }) => summary)).toEqual([
			"Lost is in no module of this application, so it never hears its event.",
		]);
	});

	it("is told apart from a listed one of the same name", async () => {
		const dir = project(
			"standard",
			`
class Paid {}
@onEvent(Paid) export class Mail { handle() {} }
export const app = createApp([createModule([Mail])]);
`,
		);
		fs.writeFileSync(
			path.join(dir, "src/other.ts"),
			`import { onEvent } from "@expressots/core";
class Sent {}
@onEvent(Sent) export class Mail { handle() {} }
`,
		);
		const { outcome } = await check(dir);
		expect(outcome.warnings).toHaveLength(1);
		expect(outcome.warnings![0].summary).toContain(
			"Of the 2 classes Mail (src/app.ts:4, src/other.ts:3) only 1 is in a module",
		);
	});
});

describe("a path and a schema that do not fit", () => {
	it("fail with the line to write, which then answers", async () => {
		const code = `
import { z } from "zod";
const name = z.object({ name: z.string().optional() });
@controller("/users") class Users {
	@GET("/:id", { public: true, params: z.object({ userId: z.coerce.number() }) }) one() { return "ok"; }
	@GET("/:id/strict/:tab", { public: true, params: z.strictObject({ id: z.string() }) }) strict() { return "ok"; }
	@GET("/all/none", { public: true, params: z.object({ page: z.string() }) }) none() { return "ok"; }
	@GET("/find/body", { public: true, body: name }) find() { return "ok"; }
	@GET("/braces/{id}", { public: true }) braces() { return "ok"; }
	@GET("/:id/posts/:id", { public: true }) twice({ params }: { params: object }) { return params; }
}
export const app = createApp([createModule([Users])]);
`;
		const right = code
			.replace('@GET("/:id", ', '@GET("/:userId", ')
			.replace(
				"strictObject({ id: z.string() })",
				"strictObject({ id: z.string(), tab: z.string() })",
			)
			.replace('"/all/none"', '"/all/none/:page"')
			.replace("body: name", "query: name")
			.replace('"/braces/{id}"', '"/braces/:id"')
			.replace('"/:id/posts/:id"', '"/:id/posts/:postId"');
		const addresses = [
			"GET /users/7",
			"GET /users/7/strict/a",
			"GET /users/all/none",
			"GET /users/find/body",
			"GET /users/braces/7",
		];
		const wrong = project("standard", code);
		const [both, before, after, checked] = await Promise.all([
			inBothModes(code),
			ask(wrong, ...addresses),
			ask(
				project("standard", right),
				...addresses.map((one) => one.replace("none", "none/2")),
				"GET /users/7/posts/8",
			),
			inBothModes(right),
		]);
		// The trouble is real, and the fixes end it.
		expect(before.map((line) => line.split(" ")[2])).toEqual([
			"400",
			"400",
			"400",
			"400",
			"404",
		]);
		expect(after.map((line) => line.split(" ")[2])).toEqual(
			Array(6).fill("200"),
		);
		expect(after[5]).toContain('{"id":"7","postId":"8"}');
		for (const { outcome } of checked) {
			expect(outcome.error?.message).toBeUndefined();
			expect(outcome).not.toHaveProperty("warnings");
		}
		for (const { outcome, printed } of both) {
			expect(outcome).toMatchObject({
				ok: false,
				error: { code: "EXP4006" },
			});
			expect(said(outcome)).toEqual([
				{
					summary: `GET /users/:id (Users.one) answers every request with 400: its params schema asks for "userId", which the path does not have.`,
					fix: `Write @GET("/:userId", { ... }), or name the field "id" in the schema.`,
				},
				{
					summary: `GET /users/:id/strict/:tab (Users.strict) answers every request with 400: its params schema refuses "tab", which the path has.`,
					fix: `Add "tab" to the schema.`,
				},
				{
					summary: `GET /users/all/none (Users.none) answers every request with 400: its params schema asks for "page", which the path does not have.`,
					fix: `Write @GET("/all/none/:page", { ... }). Or, for what comes after the "?", name the schema "query" in place of "params".`,
				},
				{
					summary: `GET /users/find/body (Users.find) answers every request with 400: it has a body schema, and a GET request has no body.`,
					fix: `Name the schema "query" in place of "body", for what comes after the "?". Or write @POST("/find/body", { ... }).`,
				},
				{
					summary: `GET /users/braces/{id} (Users.braces) answers 404: its path has a parameter in braces.`,
					fix: `Write @GET("/braces/:id", { ... }) in place of "/braces/{id}".`,
				},
			]);
			for (const text of [
				`Warning: GET /users/:id/posts/:id (Users.twice) has ":id" twice in its path, so the first value is lost.`,
				`Fix: Write @GET("/:id/posts/:postId", { ... }) in place of "/:id/posts/:id".`,
			])
				expect(printed).toContain(text);
		}
	});

	it("are told of a prefix, and of defineController()", async () => {
		const code = `
import { defineController } from "@expressots/core";
import { z } from "zod";
@controller("/shops/:id") class Items {
	@GET("/items/:id", { public: true }) one() { return "ok"; }
}
@controller("/teams/{id}") class Teams {
	@GET("/", { public: true }) all() { return "ok"; }
}
const Data = defineController("/data", {
	routes: (route) => ({
		one: route.GET("/:id", { public: true, params: z.object({ key: z.string() }) }, () => "ok"),
	}),
});
export const app = createApp([createModule([Items, Teams, Data])], { prefix: "/v1" });
`;
		for (const { outcome, printed } of await inBothModes(code)) {
			expect(said(outcome).map(({ fix }) => fix)).toEqual([
				`Write @controller("/teams/:id") in place of "/teams/{id}".`,
				`Write route.GET("/:key", ...), or name the field "id" in the schema.`,
			]);
			for (const text of [
				`Warning: GET /v1/shops/:id/items/:id (Items.one) has ":id" twice in its path, so the first value is lost.`,
				`Fix: Write @GET("/items/:itemId", { ... }) in place of "/items/:id".`,
			])
				expect(printed).toContain(text);
		}
	});
});

describe("a handler that cannot be called", () => {
	it("fails, with the line to write", async () => {
		const wrong = `
@controller("/h") class H {
	@GET("/a", { public: true }) static a() { return "ok"; }
	@GET("/b", { public: true }) get b() { return "ok"; }
	@GET("/c", { public: true }) [Symbol.for("c")]() { return "ok"; }
	@GET("/d", { public: true }) d() { return "ok"; }
}
export const app = createApp([createModule([H])]);
`;
		const [standard, legacy, hidden, before, after] = await Promise.all([
			check(project("standard", wrong)),
			// A decorator of these cannot be written in TypeScript's older mode
			// for a getter, which core refuses by itself.
			check(
				project(
					"legacy",
					wrong.replace(/^.*(?:get b|Symbol).*$/gm, ""),
				),
			),
			check(project("standard", wrong.replace("static a()", "#a()"))),
			ask(project("standard", wrong), "GET /h/a", "GET /h/b"),
			ask(
				project(
					"standard",
					wrong
						.replace("static a()", "a()")
						.replace("get b()", "b()")
						.replace('[Symbol.for("c")]()', "list()"),
				),
				"GET /h/a",
				"GET /h/b",
				"GET /h/c",
			),
		]);
		expect(before.map((line) => line.split(" ")[2])).toEqual([
			"500",
			"500",
		]);
		expect(after.map((line) => line.split(" ")[2])).toEqual(
			Array(3).fill("200"),
		);
		expect(standard.outcome.error?.code).toBe("EXP1016");
		expect(said(standard.outcome)).toEqual([
			{
				summary:
					"GET /h/a (H.a) answers every request with 500: its handler cannot be called.",
				fix: `Write "a()" in place of "static a()".`,
			},
			expect.objectContaining({
				fix: `Write "b()" in place of "get b()".`,
			}),
			expect.objectContaining({
				fix: `Give the method a plain name, such as "list()".`,
			}),
		]);
		expect(said(legacy.outcome)).toEqual([
			{
				summary: "The route of H.a answers 404: its handler is static.",
				fix: `Write "a()" in place of "static a()".`,
			},
		]);
		expect(said(hidden.outcome)[0].fix).toBe(
			`Write "a()" in place of "#a()".`,
		);
	});
});

describe("a controller that changes itself", () => {
	const code = `
@controller("/s") class SeenController {
	private n = 0;
	readonly items: ReadonlyArray<string> = Object.freeze([]);
	@GET("/n", { public: true }) count() { return String(++this.n); }
	@GET("/push", { public: true }) add() { (this.items as Array<string>).push("x"); return "ok"; }
}
export const app = createApp([createModule([SeenController])]);
`;
	it("fails, and the provider in the fix keeps the state", async () => {
		const outcomes = await inBothModes(code);
		for (const { outcome } of outcomes) {
			expect(outcome.error).toMatchObject({
				code: "EXP1010",
				summary:
					"SeenController changes what every request shares, and a request that does it fails: this.n in count() and this.items.push() in add().",
				requestedBy: "src/app.ts:6",
				fix: `With provideSingleton and inject of "@expressots/core", write above SeenController: @provideSingleton() class SeenState { n = 0; items: Array<string> = []; } In SeenController, write private readonly state = inject(SeenState); in place of "n" and "items", and this.state.n and this.state.items in place of this.n and this.items.`,
			});
		}
		// The two lines as the fix has them.
		const [, provider, field] =
			/above SeenController: (.*\}) In .*?, write (.*?;) in place/.exec(
				outcomes[0].outcome.error!.fix!,
			)!;
		const right = code
			.replace("@controller", `${provider}\n@controller`)
			.replace("private n = 0;", field)
			.replace(/\n.*Object\.freeze.*/, "")
			.replace("++this.n", "++this.state.n")
			.replace("(this.items as Array<string>)", "this.state.items");
		const [before, after, ...checked] = await Promise.all([
			ask(project("standard", code), "GET /s/n", "GET /s/push"),
			ask(
				project("standard", right),
				"GET /s/n",
				"GET /s/n",
				"GET /s/push",
			),
			check(project("standard", right)),
			check(project("legacy", right)),
		]);
		expect(before.map((line) => line.split(" ")[2])).toEqual([
			"500",
			"500",
		]);
		expect(after).toEqual([
			"GET /s/n 200 1",
			"GET /s/n 200 2",
			"GET /s/push 200 ok",
		]);
		for (const { outcome } of checked)
			expect(outcome.error?.message).toBeUndefined();
	});

	/** A controller with one route, which waits so that two callers overlap. */
	const visits = (field: string, body: string, input: string): string => `
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import { requireAuth } from "@expressots/core";
@provideSingleton() class Callers {
	authenticate(request: Request) { return { details: { name: request.headers.get("x-user") }, roles: [] }; }
}
const visit = { guards: [requireAuth], body: z.object({ name: z.string() }) } as const;
@controller("/v") class VisitController {
	${field}
	@POST("/", visit) async add({ ${input} }: any) {
		${body}
	}
}
export const app = createApp([createModule([VisitController])], { authenticate: Callers } as never);
`;
	/** Two callers at the same time; each answer, sorted. */
	const together = async (code: string): Promise<Array<string>> => {
		const dir = project("standard", code);
		fs.writeFileSync(
			path.join(dir, "src/both.ts"),
			`import { app } from "./app.js";
void (async () => {
	const answers = await Promise.all(["ann", "bob"].map(async (who) => {
		const answer = await app.handler(new Request("http://x/v", {
			method: "POST",
			headers: { "x-user": who, "content-type": "application/json" },
			body: JSON.stringify({ name: who }),
		}), {} as never, { waitUntil() {} } as never);
		return "> " + who + " " + answer.status + " " + (await answer.text());
	}));
	console.log(answers.join("\\n"));
	process.exit(0);
})();
`,
		);
		const { stdout, stderr } = await run([TSX, "src/both.ts"], dir);
		const lines = stdout
			.split("\n")
			.filter((line) => line.startsWith("> "))
			.map((line) => line.slice(2));
		if (lines.length === 0) throw new Error(stderr);
		return lines;
	};
	/** The provider and the field of a fix, put where it says. */
	const withProvider = (code: string, fix: string): string => {
		const [, provider, line, name] =
			/above VisitController: (.*\}) In .*?, write (.*?;) in place of "(\w+)"/.exec(
				fix,
			)!;
		return code
			.replace("@controller", `${provider}\n@controller`)
			.replace(new RegExp(`\\t${name}\\b.*;`), `\t${line}`)
			.replaceAll(`this.${name}`, `this.state.${name}`);
	};

	const PROVIDER = /provideSingleton|VisitState/;
	for (const [title, field, body, input, fix, apply, answers] of [
		[
			"this.user = principal",
			"user: any;",
			"this.user = principal; await wait(50); return { user: this.user.details };",
			"principal",
			`In add(), take out "this.user = principal;", and write principal in place of this.user.`,
			(code: string) =>
				code
					.replace("this.user = principal;", "")
					.replaceAll("this.user", "principal"),
			[
				'ann 200 {"user":{"name":"ann"}}',
				'bob 200 {"user":{"name":"bob"}}',
			],
		],
		[
			"const name = body.name; this.name = name",
			'name = "";',
			"const name = body.name; this.name = name; await wait(50); return { name: this.name };",
			"body",
			`In add(), take out "this.name = name;", and write name in place of this.name.`,
			(code: string) =>
				code
					.replace("this.name = name;", "")
					.replaceAll("this.name", "name"),
			['ann 200 {"name":"ann"}', 'bob 200 {"name":"bob"}'],
		],
		[
			"this.name = a value made from the body",
			'name = "";',
			"this.name = body.name.toUpperCase(); await wait(50); return { name: this.name };",
			"body",
			`In add(), write "const name =" in place of "this.name =", and name in place of this.name after it.`,
			(code: string) =>
				code
					.replace("this.name =", "const name =")
					.replaceAll("this.name", "name"),
			['ann 200 {"name":"ANN"}', 'bob 200 {"name":"BOB"}'],
		],
		[
			"this.name set in a branch",
			'name = "nobody";',
			"if (body.name) this.name = body.name; await wait(50); return { name: this.name };",
			"body",
			`In add(), write "let name = "nobody";" as the first line, and name in place of this.name below it.`,
			(code: string) =>
				code
					.replace("if (body", 'let name = "nobody"; if (body')
					.replaceAll("this.name", "name"),
			['ann 200 {"name":"ann"}', 'bob 200 {"name":"bob"}'],
		],
	] as const)
		it(`is given a local variable, and no provider, for ${title}`, async () => {
			const code = visits(field, body, input);
			const [both, before, after, checked] = await Promise.all([
				inBothModes(code),
				together(code),
				together(apply(code)),
				check(project("standard", apply(code))),
			]);
			for (const { outcome } of both) {
				expect(outcome.error?.code).toBe("EXP1010");
				expect(outcome.error?.fix).toBe(
					`${fix} A method that needs the value gets it as an argument.`,
				);
				expect(outcome.error?.message).not.toMatch(PROVIDER);
			}
			expect(before.join()).toMatch(/ann 500 .*bob 500 /);
			// Each caller gets their own.
			expect(after).toEqual(answers);
			expect(checked.outcome.error?.message).toBeUndefined();
		});

	for (const [title, field, body, total] of [
		[
			"this.count++",
			"count = 0;",
			"this.count++; await wait(50); return { all: this.count };",
			'{"all":2}',
		],
		[
			"this.items.push(body)",
			"items: ReadonlyArray<unknown> = Object.freeze([]);",
			"(this.items as Array<unknown>).push(body); await wait(50); return { all: this.items };",
			'{"all":[{"name":"ann"},{"name":"bob"}]}',
		],
		[
			"a cache by key",
			"items: Record<string, unknown> = Object.freeze({});",
			"this.items[body.name] = body; await wait(50); return { all: Object.keys(this.items) };",
			'{"all":["ann","bob"]}',
		],
	])
		it(`is given a provider for ${title}`, async () => {
			const code = visits(field, body, "body");
			const both = await inBothModes(code);
			for (const { outcome } of both) {
				expect(outcome.error?.code).toBe("EXP1010");
				expect(outcome.error?.fix).toMatch(
					/^With provideSingleton and inject/,
				);
			}
			const right = withProvider(code, both[0].outcome.error!.fix!);
			const [after, { outcome }] = await Promise.all([
				together(right),
				check(project("standard", right)),
			]);
			expect(after).toEqual([`ann 200 ${total}`, `bob 200 ${total}`]);
			expect(outcome.error?.message).toBeUndefined();
		});

	it("is given both where it cannot be told, the local variable first", async () => {
		for (const [field, body, first] of [
			[
				'last = "";',
				"this.last = String(await wait(1, 7)); return { last: this.last };",
				`In add(), write "const last =" in place of "this.last =", and last in place of this.last after it.`,
			],
			[
				"total = 0;",
				"this.total += body.name.length; return { total: this.total };",
				`In add(), write "let total = 0;" as the first line, and total in place of this.total below it.`,
			],
			[
				'url = "";',
				"this.url = env.URL; return {};",
				`In add(), write "const url =" in place of "this.url =", and url in place of this.url after it.`,
			],
		]) {
			const { outcome } = await check(
				project("standard", visits(field, body, "body, env")),
			);
			expect(outcome.error?.fix).toContain(
				`For what belongs to one request: ${first} A method that needs the value gets it as an argument. Only for what all requests share: With provideSingleton and inject`,
			);
		}
	});

	it("gives each field of one controller its own fix", async () => {
		const { outcome } = await check(
			project(
				"standard",
				visits(
					"count = 0; user: unknown;",
					"this.count++; this.user = principal; return this.user;",
					"principal",
				),
			),
		);
		expect(outcome.error?.fix).toMatch(
			/^In add\(\), take out "this\.user = principal;".* With provideSingleton .*class VisitState \{ count = 0; \}/,
		);
		expect(outcome.error?.fix).not.toContain("state.user");
	});

	it("is a warning in a method that no route is known to reach", async () => {
		for (const { outcome } of await inBothModes(`
class Base { last = ""; protected note(text: string) { this.last = text; } }
@controller("/s") class S extends Base {
	@GET("/", { public: true }) list() { return "ok"; }
}
export const app = createApp([createModule([S])]);
`)) {
			expect(outcome.ok).toBe(true);
			expect(outcome.warnings).toEqual([
				expect.objectContaining({
					code: "EXP1010",
					summary: expect.stringContaining("this.last in note()"),
				}),
			]);
		}
	});

	it("is none where the change works", async () => {
		const works = `
@provideSingleton() class Store { n = 0; items: Array<string> = []; }
@controller("/s") class S {
	private readonly store = inject(Store);
	private ready = 0;
	private readonly order = Object.freeze(["a"]);
	constructor() { this.prepare(); }
	private prepare() { this.ready = 1; }
	set last(text: string) { this.store.items.push(text); }
	@GET("/", { public: true }) list() {
		let n = this.ready; n++;
		this.store.n++;
		this.last = "x";
		const items = [...this.order]; items.push("b");
		(this.order as Array<string>).sort();
		return String(n + this.store.n + items.length);
	}
}
@controller("/r", { scope: "request" }) class R {
	private n = 0;
	@GET("/", { public: true }) list() { return String(++this.n); }
}
export const app = createApp([createModule([S, R])]);
`;
		// A #private field is not frozen; the older mode knows none.
		const hidden = `
@controller("/m") class M {
	#n = 0;
	@GET("/", { public: true }) list() { return String(++this.#n); }
}
export const app = createApp([createModule([M])]);
`;
		const [both, one, answers] = await Promise.all([
			inBothModes(works),
			check(project("standard", hidden)),
			ask(project("standard", works), "GET /s", "GET /r"),
		]);
		expect(answers).toEqual(["GET /s 200 5", "GET /r 200 1"]);
		for (const { outcome } of [...both, one]) {
			expect(outcome.error?.message).toBeUndefined();
			expect(outcome).not.toHaveProperty("warnings");
		}
	});
});

describe("a lifecycle method with another name", () => {
	it("is a warning with the right one", async () => {
		for (const { outcome } of await inBothModes(`
@provideSingleton() class Pool { boostrap() {} onModuleDestroy() {} }
@provide() class Mailer { onModuleInit() {} }
@controller("/a") class A {
	private readonly pool = inject(Pool);
	private readonly mailer = inject(Mailer);
	@GET("/", { public: true }) list() { return "ok"; }
}
export const app = createApp([createModule([A])]);
`)) {
			expect(outcome.ok).toBe(true);
			expect(
				outcome
					.warnings!.map(({ code, summary, fix }) => [
						code,
						summary,
						fix,
					])
					.sort(),
			).toEqual([
				[
					"EXP1016",
					"Nothing calls boostrap() of Pool.",
					`Write "bootstrap()" in place of "boostrap()".`,
				],
				[
					"EXP1016",
					"Nothing calls onModuleDestroy() of Pool.",
					`Write "shutdown()" in place of "onModuleDestroy()".`,
				],
				[
					"EXP1016",
					"Nothing calls onModuleInit() of Mailer.",
					`Write "bootstrap()" in place of "onModuleInit()", and mark Mailer with @provideSingleton().`,
				],
			]);
		}
	});

	it("is none where the project calls it, or beside the right one", async () => {
		for (const { outcome } of await inBothModes(`
@provideSingleton() class Pool { bootstrap() { this.boostrap(); } boostrap() {} shutdown() {} shutDown() {} }
@provideSingleton() class Jobs { bootstrapJobs() {} shutdownJobs() {} start() {} stop() {} }
@controller("/a") class A {
	private readonly pool = inject(Pool);
	private readonly jobs = inject(Jobs);
	@GET("/", { public: true }) list() { return "ok"; }
}
export const app = createApp([createModule([A])]);
`)) {
			expect(outcome.error?.message).toBeUndefined();
			expect(outcome).not.toHaveProperty("warnings");
		}
	});

	it("knows the names that are near, and no other", () => {
		for (const [name, meant] of [
			["boostrap", "bootstrap"],
			["bootStrap", "bootstrap"],
			["onApplicationBootstrap", "bootstrap"],
			["shutDown", "shutdown"],
			["shutdwon", "shutdown"],
			["beforeApplicationShutdown", "shutdown"],
			["bootstrap", undefined],
			["shutdownPool", undefined],
			["onShutdown", "shutdown"],
			["start", undefined],
			["close", undefined],
			["boot", undefined],
			["constructor", undefined],
		])
			expect([name, meantMethod(name!)]).toEqual([name, meant]);
	});
});

describe("the v5 examples", () => {
	const EXAMPLES = path.resolve(__dirname, "../../../../examples");
	/** What an example installs and this repository does not, unconnected. */
	const FAKES: Record<string, string> = {
		jsonwebtoken: "exports.sign = exports.verify = () => {};",
		pg: "exports.Pool = class { on() {} }; exports.DatabaseError = class {};",
		ioredis: "exports.Redis = class { on() {} };",
		bullmq: "exports.Queue = exports.Worker = class { on() {} };",
		"@prisma/client":
			"exports.PrismaClient = class {}; exports.Prisma = {};",
	};
	const v5 = fs
		.readdirSync(EXAMPLES)
		.filter((name) => {
			const file = path.join(EXAMPLES, name, "package.json");
			if (!fs.existsSync(file)) return false;
			const text = fs.readFileSync(file, "utf8");
			// One of micro() alone has no class that check could judge.
			return (
				text.includes(`"@expressots/core"`) &&
				!text.includes("@expressots/compat")
			);
		})
		.sort();

	it("have none of it", async () => {
		expect(v5.length).toBeGreaterThan(10);
		const one = async (name: string): Promise<void> => {
			const from = path.join(EXAMPLES, name);
			const dir = folder(
				Object.fromEntries(
					Object.entries(FAKES).map(([fake, text]) => [
						`node_modules/${fake}/index.js`,
						text,
					]),
				),
			);
			for (const part of [
				"src",
				"package.json",
				"tsconfig.json",
				"expressots.config.ts",
			])
				fs.cpSync(path.join(from, part), path.join(dir, part), {
					recursive: true,
				});
			link(dir);
			for (const other of ["micro", "auth"])
				fs.symlinkSync(
					path.join(CORE, "..", other),
					path.join(dir, "node_modules/@expressots", other),
					"junction",
				);
			const { outcome, printed } = await check(dir, {
				// Each of them asks for some of these.
				APP_ORIGIN: "http://localhost:3000",
				DATABASE_URL: "postgresql://localhost/none",
				REDIS_URL: "redis://localhost:1",
				...Object.fromEntries(
					[
						"JWT_SECRET",
						"AUTH_SECRET",
						"DEMO_PASSWORD",
						"DB_PASSWORD",
						"API_TOKEN",
						"GOOGLE_CLIENT_ID",
						"GOOGLE_CLIENT_SECRET",
						"GITHUB_CLIENT_ID",
						"GITHUB_CLIENT_SECRET",
					].map((key) => [key, "x".repeat(48)]),
				),
			});
			if (!outcome.ok) throw new Error(`${name}: ${printed}`);
			expect([name, outcome.warnings]).toEqual([name, undefined]);
		};
		// Four at a time: each starts a process.
		const left = [...v5];
		await Promise.all(
			Array.from({ length: 4 }, async () => {
				for (let name = left.shift(); name; name = left.shift())
					await one(name);
			}),
		);
	});
});
