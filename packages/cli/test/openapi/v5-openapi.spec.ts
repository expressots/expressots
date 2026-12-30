/**
 * `openapi` in a v5 project: the document is built from the
 * application's describe({ schemas: jsonSchemaOf }), never from its source.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	findSecret,
	markComputedDefaults,
	type DescribedRoute,
} from "../../src/check/v5-schemas";
import { refusedOption } from "../../src/openapi/v5";
import {
	buildV5Document,
	listIncomplete,
	toTemplate,
	type DescribedApp,
} from "../../src/openapi/v5-document";
import { diffV5Documents } from "../../src/openapi/v5-drift";

// The end-to-end tests start the CLI, and through it tsx, a few times each.
jest.setTimeout(190_000);

type Route = DescribedApp["routes"][number];

const route = (over: Partial<Route>): Route => ({
	method: "GET",
	path: "/",
	controller: "UserController",
	handler: "get",
	status: 200,
	validates: Object.keys(over.schemas ?? {}),
	guards: [],
	...over,
});

const INFO = { title: "T", version: "1.0.0" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const build = (...routes: Array<Route>): any =>
	buildV5Document({ routes }, INFO);
/** The same with what the application itself describes. */
const buildApp = (
	app: Omit<DescribedApp, "routes">,
	...routes: Array<Route>
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
): any => buildV5Document({ ...app, routes }, INFO);

const text = { type: "string" };
const object = (properties: Record<string, object>, ...required: string[]) => ({
	type: "object",
	properties,
	required,
});

describe("paths", () => {
	it("writes micro's patterns as templates", () => {
		expect(toTemplate("/users/:id").template).toBe("/users/{0}");
		const { paths } = build(
			route({ path: "/files/:name.:ext", handler: "a" }),
			route({ path: "/static/*rest", handler: "b" }),
			route({ path: "/v:major/{x}", handler: "c" }),
		);
		expect(Object.keys(paths)).toEqual([
			"/files/{name}.{ext}",
			"/static/{rest}",
			"/v{major}/%7Bx%7D",
		]);
		expect(paths["/static/{rest}"].get.parameters).toEqual([
			{
				name: "rest",
				in: "path",
				required: true,
				description: "The rest of the path, slashes included.",
				schema: text,
			},
		]);
	});

	it("puts two methods under one path when only a name differs", () => {
		const { paths } = build(
			route({ path: "/users/:id" }),
			route({
				path: "/users/:userId",
				method: "DELETE",
				handler: "remove",
				schemas: { params: object({ userId: { type: "integer" } }) },
			}),
		);
		expect(Object.keys(paths)).toEqual(["/users/{id}"]);
		expect(paths["/users/{id}"].delete.parameters).toEqual([
			{
				name: "id",
				in: "path",
				required: true,
				schema: { type: "integer" },
			},
		]);
	});

	it("gives a repeated name to its last place, as micro does", () => {
		const { paths } = build(route({ path: "/a/:id/b/:id" }));
		expect(Object.keys(paths)).toEqual(["/a/{id_1}/b/{id}"]);
	});

	it("says which route it cannot show", () => {
		const document = build(
			route({ path: "/files/*rest", handler: "all" }),
			route({ path: "/files/:id", handler: "one" }),
		);
		expect(Object.keys(document.paths)).toEqual(["/files/{rest}"]);
		expect(listIncomplete(document)).toEqual([
			"/files/{rest}: GET /files/:id is not shown: OpenAPI cannot tell its path from this one.",
		]);
	});
});

describe("operations", () => {
	it("keeps ids whatever the order, and tells shared names apart", () => {
		const routes = [
			route({ path: "/users/:id" }),
			route({ path: "/admin/users/:id" }),
			route({
				path: "/health",
				controller: "defineController(/health)",
				handler: "live",
			}),
		];
		const document = build(...routes);
		expect(JSON.stringify(document)).toBe(
			JSON.stringify(build(...[...routes].reverse())),
		);
		expect(
			Object.values(
				document.paths as Record<string, { get: object }>,
			).map((item) => (item.get as { operationId: string }).operationId),
		).toEqual([
			"UserController_get_get_admin_users_id",
			"health_live",
			"UserController_get_get_users_id",
		]);
	});

	it("declares 400 where validated and 401, 403 where guarded, with no role", () => {
		const document = build(
			route({
				path: "/a",
				guards: ["requireRoles(root-admin)"],
				status: 201,
				schemas: { query: object({ q: text }) },
			}),
			route({ path: "/b", handler: "open", status: 204 }),
		);
		const { a, b } = {
			a: document.paths["/a"].get,
			b: document.paths["/b"].get,
		};
		expect(Object.keys(a.responses)).toEqual(["201", "400", "401", "403"]);
		expect(a["x-guarded"]).toBe(true);
		expect(a).not.toHaveProperty("security");
		expect(Object.keys(b.responses)).toEqual(["204"]);
		expect(b.security).toEqual([]);
		expect(JSON.stringify(document)).not.toMatch(/root-admin|requireRoles/);
	});

	it("lists query and header fields, and says what it cannot list", () => {
		const { paths } = build(
			route({
				path: "/a",
				schemas: {
					query: {
						...object(
							{
								q: { ...text, description: "Words" },
								page: text,
							},
							"q",
						),
						"x-incomplete": "A custom check is not shown.",
					},
					headers: object(
						{ "x-tenant": text, authorization: text },
						"x-tenant",
					),
				},
			}),
			route({
				path: "/b",
				handler: "either",
				schemas: { query: { anyOf: [object({ a: text })] } },
			}),
		);
		const { parameters, ...a } = paths["/a"].get;
		expect(parameters).toEqual([
			{
				name: "q",
				in: "query",
				description: "Words",
				required: true,
				schema: text,
			},
			{ name: "page", in: "query", schema: text },
			{ name: "x-tenant", in: "header", required: true, schema: text },
		]);
		expect(a["x-incomplete"]).toEqual({
			query: "A custom check is not shown.",
		});
		expect(paths["/b"].get["x-incomplete"]).toEqual({
			query: "Its fields cannot be listed one by one.",
		});
	});

	it("shows the 204 of a route that declares no status", () => {
		const statuses = (status: number): Array<string> =>
			Object.keys(build(route({ status })).paths["/"].get.responses);
		expect(statuses(200)).toEqual(["200", "204"]);
		expect(statuses(202)).toEqual(["202"]);
	});

	it("requires a body unless the schema lets it be left out", () => {
		const body = object({ name: text }, "name");
		const { paths } = build(
			route({ path: "/a", method: "POST", schemas: { body } }),
			route({
				path: "/b",
				method: "POST",
				handler: "b",
				schemas: { body: { ...body, "x-optional": true } },
			}),
		);
		expect(paths["/a"].post.requestBody).toEqual({
			required: true,
			content: { "application/json": { schema: body } },
		});
		expect(paths["/b"].post.requestBody).toEqual({
			content: { "application/json": { schema: body } },
		});
	});

	it("describes a body with a file as a form", () => {
		const file = { type: "string", format: "binary" };
		const typeOf = (body: Record<string, unknown>): Array<string> =>
			Object.keys(
				build(route({ method: "POST", schemas: { body } })).paths["/"]
					.post.requestBody.content,
			);
		const form = ["multipart/form-data"];
		expect(typeOf(object({ a: text, file }))).toEqual(form);
		expect(typeOf(object({ a: { type: "array", items: file } }))).toEqual(
			form,
		);
		// z.file().mime([one, other]) and .nullable()
		expect(typeOf(object({ a: { anyOf: [file, file] } }))).toEqual(form);
		expect(
			typeOf({ allOf: [object({ a: text }), object({ file })] }),
		).toEqual(form);
		expect(
			typeOf({
				...object({ a: { $ref: "#/$defs/Avatar" } }),
				$defs: { Avatar: file },
			}),
		).toEqual(form);

		const json = ["application/json"];
		// A field that is named format, and lists that contain themselves.
		expect(typeOf(object({ format: { const: "binary" } }))).toEqual(json);
		expect(
			typeOf({
				...object({ a: { $ref: "#/$defs/List" } }),
				$defs: {
					List: { type: "array", items: { $ref: "#/$defs/List" } },
				},
			}),
		).toEqual(json);
	});

	it("declares 413 where the route reads a body, and nowhere else", () => {
		const lists413 = (over: Partial<Route>): boolean =>
			"413" in
			build(route(over)).paths["/"][(over.method ?? "GET").toLowerCase()]
				.responses;
		const body = object({ a: text });
		for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
			expect([method, lists413({ method })]).toEqual([method, true]);
			expect(lists413({ method, schemas: { body } })).toBe(true);
		}
		expect(lists413({})).toBe(false);
		expect(lists413({ schemas: { query: body } })).toBe(false);
		// Workers hand over the body of a GET.
		expect(lists413({ schemas: { body } })).toBe(true);

		expect(
			build(route({ method: "POST" })).components.responses
				.PayloadTooLarge.content,
		).toEqual({
			"application/problem+json": {
				schema: { $ref: "#/components/schemas/Problem" },
			},
		});
	});
});

describe("what the application says of all its routes", () => {
	const responses = (
		app: Omit<DescribedApp, "routes">,
		over: Partial<Route>,
	): Array<string> =>
		Object.keys(
			buildApp(app, route(over)).paths["/"][
				(over.method ?? "GET").toLowerCase()
			].responses,
		);

	it("lists no 413 where its limit is 0 and the route sets none", () => {
		const POST = { method: "POST", status: 201 };
		expect(responses({ maxBodySize: 0 }, POST)).toEqual(["201", "400"]);
		for (const [app, own] of [
			[{ maxBodySize: 0 }, { maxBodySize: 9 }],
			[{ maxBodySize: 9 }, {}],
			[{}, {}],
		])
			expect(responses(app, { ...POST, ...own })).toContain("413");
	});

	it("lists 400 where a body is read, as malformed JSON gets it without a schema", () => {
		for (const method of ["POST", "PUT", "PATCH", "DELETE"])
			expect(responses({}, { method })).toContain("400");
		expect(responses({}, {})).not.toContain("400");
	});

	const guarded = route({ path: "/a", guards: ["g"] });
	const open = route({ path: "/b", handler: "b" });

	it.each([
		["Bearer", "bearer"],
		["Basic", "basic"],
		['Bearer realm="api", error="invalid_token"', "bearer"],
		['  DIGEST  realm="x"', "digest"],
		["DPoP", "dpop"],
	])("writes the scheme a 401 names: %s", (scheme, name) => {
		const { paths, components } = buildApp({ scheme }, guarded, open);
		expect(components.securitySchemes).toEqual({
			[`${name}Auth`]: { type: "http", scheme: name },
		});
		expect(paths["/a"].get.security).toEqual([{ [`${name}Auth`]: [] }]);
		expect(paths["/a"].get["x-guarded"]).toBe(true);
		expect(paths["/b"].get.security).toEqual([]);
	});

	it.each([["Cookie"], ["Bearer2"], ["constructor"], [""], [undefined]])(
		"writes none for a name that is not registered: %s",
		(scheme) => {
			const { paths, components } = buildApp({ scheme }, guarded);
			expect(components).not.toHaveProperty("securitySchemes");
			expect(paths["/a"].get).not.toHaveProperty("security");
			expect(paths["/a"].get["x-guarded"]).toBe(true);
		},
	);

	it("writes no scheme when no route has a guard", () => {
		const document = buildApp({ scheme: "Bearer" }, open);
		expect(document).not.toHaveProperty("components");
	});
});

describe("components", () => {
	const post = (path: string, body: object): Route =>
		route({
			path,
			method: "POST",
			handler: path.slice(1),
			schemas: { body: body as Record<string, unknown> },
		});
	const ref = (name: string) => ({ $ref: `#/$defs/${name}` });

	it("moves definitions, shares equal ones, and renames the others", () => {
		const document = build(
			post("/a", {
				...ref("User"),
				$defs: { User: object({ a: text }) },
			}),
			post("/b", {
				...ref("User"),
				$defs: { User: object({ a: text }) },
			}),
			post("/c", {
				...ref("User"),
				$defs: { User: object({ c: text }) },
			}),
			// A name the document uses itself.
			post("/d", {
				...ref("Problem"),
				$defs: { Problem: object({ d: text }) },
			}),
		);
		const used = (path: string): string =>
			document.paths[path].post.requestBody.content["application/json"]
				.schema.$ref;
		expect(used("/a")).toBe("#/components/schemas/User");
		expect(used("/b")).toBe(used("/a"));
		expect(used("/c")).toBe(
			"#/components/schemas/UserController_c_body_User",
		);
		expect(used("/d")).toBe(
			"#/components/schemas/UserController_d_body_Problem",
		);
		expect(document.components.schemas.User).toEqual(object({ a: text }));
	});

	it("follows a schema that contains itself, and leaves values alone", () => {
		const document = build(
			post(
				"/tree",
				object({
					kids: { type: "array", items: { $ref: "#" } },
					$ref: { type: "string", default: { $ref: "#" } },
				}),
			),
		);
		const name = "UserController_tree_body";
		const self = { $ref: `#/components/schemas/${name}` };
		expect(
			document.paths["/tree"].post.requestBody.content["application/json"]
				.schema,
		).toEqual(self);
		expect(document.components.schemas[name].properties).toEqual({
			kids: { type: "array", items: self },
			$ref: { type: "string", default: { $ref: "#" } },
		});
	});

	it("leaves out what nothing refers to", () => {
		expect(build(route({}))).not.toHaveProperty("components");
	});
});

describe("drift", () => {
	const before = (): Record<string, any> =>
		// eslint-disable-line
		build(
			route({
				path: "/a",
				guards: ["g"],
				schemas: { query: object({}) },
			}),
			route({ path: "/b", handler: "b" }),
		);

	it("ignores info, formatting and what was added by hand", () => {
		const committed = before();
		committed.info = { version: "9", title: "Other" };
		committed.servers = [{ url: "https://api.example.com" }];
		committed.components.securitySchemes = {
			bearer: { type: "http", scheme: "bearer" },
		};
		committed.paths["/a"].get.security = [{ bearer: [] }];
		expect(diffV5Documents(committed, before())).toEqual([]);
	});

	describe("of the scheme", () => {
		const withScheme = (scheme?: string): Record<string, any> =>
			buildApp({ scheme }, route({ path: "/a", guards: ["g"] }));

		it("is told once to a document from before the scheme was written", () => {
			expect(diffV5Documents(withScheme(), withScheme("Bearer"))).toEqual(
				["GET /a: security changed"],
			);
			expect(
				diffV5Documents(withScheme("Bearer"), withScheme("Bearer")),
			).toEqual([]);
		});

		it("is told when the authenticator names another", () => {
			expect(
				diffV5Documents(withScheme("Basic"), withScheme("Bearer")),
			).toEqual(["GET /a: security changed"]);
		});

		it("ignores one written by hand, alone or beside the application's", () => {
			for (const security of [
				[{ session: [] }],
				[{ bearerAuth: [] }, { apiKey: [] }],
				[{ bearerAuth: [], tenant: [] }],
				[{ bearerAuth: [] }, {}],
			]) {
				const committed = withScheme("Bearer");
				committed.paths["/a"].get.security = security;
				committed.components.securitySchemes = {
					session: { type: "apiKey", in: "cookie", name: "sid" },
				};
				expect(
					diffV5Documents(committed, withScheme("Bearer")),
				).toEqual([]);
				expect(
					diffV5Documents(committed, withScheme("Cookie"), "Cookie"),
				).toEqual([]);
			}
		});

		it("is told when the authenticator's new one is not registered", () => {
			const now = withScheme("Cookie");
			for (const scheme of ["Bearer", 'Basic realm="api"'])
				expect(
					diffV5Documents(withScheme(scheme), now, "Cookie"),
				).toEqual(["GET /a: security changed"]);
			expect(diffV5Documents(now, now, "Cookie")).toEqual([]);
			// Core 4.6.0 does not say which scheme there is.
			expect(diffV5Documents(withScheme("Bearer"), now)).toEqual([]);
		});

		it("ignores one written by hand under a name the command uses", () => {
			const now = withScheme("Cookie");
			for (const entry of [
				{ type: "http", scheme: "bearer", bearerFormat: "JWT" },
				{ type: "apiKey", in: "header", name: "x-api-key" },
				undefined,
			]) {
				const committed = withScheme("Bearer");
				committed.components.securitySchemes = { bearerAuth: entry };
				expect(diffV5Documents(committed, now, "Cookie")).toEqual([]);
			}
			const committed = withScheme("Bearer");
			committed.paths["/a"].get.security = [{ bearerAuth: ["read"] }];
			expect(diffV5Documents(committed, now, "Cookie")).toEqual([]);
		});

		it("does not hide that a route was opened, or closed", () => {
			const opened = buildApp(
				{ scheme: "Bearer" },
				route({ path: "/a" }),
			);
			const committed = withScheme("Bearer");
			committed.paths["/a"].get.security = [{ session: [] }];
			expect(diffV5Documents(committed, opened)[0]).toMatch(
				/^GET \/a: .*security/,
			);
			expect(diffV5Documents(opened, withScheme("Bearer"))[0]).toMatch(
				/^GET \/a: .*security/,
			);
		});
	});

	it("names each route that differs, and how", () => {
		const now = build(
			route({
				path: "/a",
				schemas: { query: object({ q: text }) },
			}),
			route({ path: "/c", handler: "c" }),
		);
		expect(diffV5Documents(before(), now)).toEqual([
			"GET /a: responses, x-guarded, parameters, security changed",
			"GET /b: no longer in the application",
			"GET /c: not in the document",
			"components.schemas.Problem: no longer in the application",
			"components.responses.Forbidden: no longer in the application",
			"components.responses.Unauthorized: no longer in the application",
		]);
	});
});

describe("what the loader takes out", () => {
	const described = (schema: object): Array<DescribedRoute> => [
		{
			method: "POST",
			path: "/a",
			schemas: { body: schema as Record<string, unknown> },
		},
	];

	it("marks a default that is computed, and keeps the others", () => {
		const make = (at: string) =>
			described({
				properties: {
					at: { type: "string", default: at },
					size: { type: "number", default: 1 },
					// A field named as the keyword.
					default: { type: "string", default: at },
				},
			});
		const first = make("10:00:00.001");
		markComputedDefaults(first, make("10:00:00.011"));
		const computed = {
			type: "string",
			"x-incomplete": "The default is computed for each request.",
		};
		expect(first[0].schemas?.body.properties).toEqual({
			at: computed,
			size: { type: "number", default: 1 },
			default: computed,
		});
	});

	it("finds a secret from the environment, by its name or as a URL", () => {
		const env = {
			API_KEY: "k-123456789",
			DATABASE: "postgres://app:hunter2@db/app",
			REGION: "eu-central-1",
			DB_PASS: "short",
		};
		const at = (value: string) =>
			findSecret(described({ default: value }), env)?.variable;
		expect(at("Bearer k-123456789")).toBe("API_KEY");
		expect(at("postgres://app:hunter2@db/app")).toBe("DATABASE");
		expect(at("eu-central-1")).toBeUndefined();
		expect(at("short")).toBeUndefined();
	});

	it("takes no part of a word for the name of a secret", () => {
		for (const [name, expected] of [
			["KEYBOARD", undefined],
			["COMPASS_MODE", undefined],
			["PWD", undefined],
			["STRIPE_KEY", "STRIPE_KEY"],
			["sessionSecret", "sessionSecret"],
		] as const)
			expect(
				findSecret(described({ default: "qwertz-de" }), {
					[name]: "qwertz-de",
				})?.variable,
			).toBe(expected);
	});
});

it("refuses the options that only the v4 scanner has", () => {
	const out = "openapi.json";
	expect(refusedOption({ out })).toBeUndefined();
	expect(refusedOption({ out, src: "./src" })).toContain("--app");
	expect(refusedOption({ out, "global-prefix": "" })).toContain("prefix");
	expect(refusedOption({ out, "api-version": "2" })).toContain("remove it");
});

const CLI = path.resolve(__dirname, "../../bin/cli.js");
const CORE = path.resolve(__dirname, "../../../core");
const BIN = path.resolve(__dirname, "../../node_modules/.bin");

const APP = `import { z } from "zod";
import { GET, POST, controller, createApp, createModule, requireRoles } from "@expressots/core/next";

const Create = z.object({ name: z.string(), at: z.string().default(() => new Date().toISOString()) });

@controller("/users")
class UserController {
  @GET("/:id", { public: true })
  get({ params }: { params: Record<string, string> }) { return params; }
  @POST("/", { body: Create, status: 201, guards: [requireRoles("root-admin")] })
  create({ body }: { body: z.infer<typeof Create> }) { return body; }
}
class Nobody { authenticate() { return undefined; } }

export const app = createApp([createModule([UserController])], { prefix: "/api", authenticate: Nobody });
`;

describe("expressots openapi, end to end", () => {
	let dir: string;

	const run = (args: Array<string>, env: Record<string, string> = {}) =>
		spawnSync(process.execPath, [CLI, "openapi", ...args], {
			cwd: dir,
			encoding: "utf8",
			env: {
				...process.env,
				PATH: `${BIN}${path.delimiter}${process.env.PATH ?? ""}`,
				...env,
			},
			timeout: 60_000,
		});
	const read = (file: string): string =>
		fs.readFileSync(path.join(dir, file), "utf8");
	const edit = (from: string, to: string): void =>
		fs.writeFileSync(
			path.join(dir, "src", "app.ts"),
			read("src/app.ts").replace(from, to),
		);

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-v5-openapi-"));
		fs.mkdirSync(path.join(dir, "src"));
		fs.mkdirSync(path.join(dir, "node_modules", "@expressots"), {
			recursive: true,
		});
		fs.symlinkSync(
			CORE,
			path.join(dir, "node_modules", "@expressots", "core"),
			"junction",
		);
		fs.symlinkSync(
			fs.realpathSync(path.join(CORE, "node_modules", "zod")),
			path.join(dir, "node_modules", "zod"),
			"junction",
		);
		fs.writeFileSync(
			path.join(dir, "package.json"),
			`{"name":"v5-openapi","version":"2.1.0","private":true}`,
		);
		fs.writeFileSync(
			path.join(dir, "tsconfig.json"),
			`{"compilerOptions":{"target":"ES2022","module":"node16","moduleResolution":"node16","strict":true}}`,
		);
		fs.writeFileSync(
			path.join(dir, "expressots.config.ts"),
			`export default { entryPoint: "main", sourceRoot: "src", scaffoldPattern: "kebab-case", opinionated: true, preview: "v5" };\n`,
		);
		fs.writeFileSync(path.join(dir, "src", "app.ts"), APP);
		fs.writeFileSync(
			path.join(dir, "src", "main.ts"),
			`throw new Error("main.ts ran");\n`,
		);
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("writes the same document twice, and fails once a schema changes", () => {
		const first = run(["--title", "Users"]);
		expect(first.stderr).toContain(
			"POST /api/users body.at: The default is computed for each request.",
		);
		expect(first.status).toBe(0);
		const written = read("openapi.json");
		const document = JSON.parse(written);
		expect(document.info).toEqual({ title: "Users", version: "2.1.0" });
		expect(Object.keys(document.paths)).toEqual([
			"/api/users",
			"/api/users/{id}",
		]);
		expect(written).not.toContain("root-admin");
		// No route here sets maxBodySize: the limit is the default one.
		expect(document.paths["/api/users"].post.responses).toHaveProperty(
			"413",
		);
		expect(
			document.paths["/api/users/{id}"].get.responses,
		).not.toHaveProperty("413");
		// `Nobody` names no scheme, so its 401 says Bearer.
		expect(document.components.securitySchemes).toEqual({
			bearerAuth: { type: "http", scheme: "bearer" },
		});
		expect(document.paths["/api/users"].post.security).toEqual([
			{ bearerAuth: [] },
		]);

		const again = run(["--title", "Users"]);
		expect(again.status).toBe(0);
		expect(read("openapi.json")).toBe(written);

		edit("name: z.string()", "name: z.string().max(9)");
		const drift = run(["--fail-on-drift", "openapi.json"]);
		expect(drift.status).toBe(1);
		expect(drift.stderr).toContain("POST /api/users: requestBody changed");
		expect(read("openapi.json")).toBe(written);
	});

	it("writes nothing with --fail-on-drift, so what was added by hand stays", () => {
		expect(run([]).status).toBe(0);
		const document = JSON.parse(read("openapi.json"));
		document.servers = [{ url: "https://api.example.com" }];
		const byHand = JSON.stringify(document);
		fs.writeFileSync(path.join(dir, "openapi.json"), byHand);

		const passed = run([
			"--fail-on-drift",
			"openapi.json",
			"--out",
			"new/other.json",
		]);
		expect(passed.stderr).toBe("");
		expect(passed.status).toBe(0);
		expect(passed.stdout).toContain(
			"openapi.json matches the application: 2 routes. Nothing was written.",
		);
		expect(read("openapi.json")).toBe(byHand);
		expect(fs.existsSync(path.join(dir, "new"))).toBe(false);
	});

	it("reads the same document from an ESM project", () => {
		expect(run([]).status).toBe(0);
		const written = read("openapi.json");
		fs.writeFileSync(
			path.join(dir, "package.json"),
			`{"name":"v5-openapi","version":"2.1.0","private":true,"type":"module"}`,
		);
		const esm = run(["--out", "esm.json"]);
		expect(esm.stderr).not.toContain("No document written");
		expect(read("esm.json")).toBe(written);
	});

	it("says so when the project's core is too old to describe schemas", () => {
		const core = path.join(dir, "node_modules", "@expressots", "core");
		fs.unlinkSync(core);
		fs.mkdirSync(core);
		fs.writeFileSync(
			path.join(core, "package.json"),
			`{"name":"@expressots/core","exports":{"./next":"./next.js"}}`,
		);
		fs.writeFileSync(
			path.join(core, "next.js"),
			`exports.createApp = () => ({ handler() {}, describe: () => ({ modules: [], routes: [], providers: [] }) });\n`,
		);
		fs.writeFileSync(
			path.join(dir, "src", "app.ts"),
			`import { createApp } from "@expressots/core/next";\nexport const app = createApp();\n`,
		);
		const result = run([]);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("Fix: upgrade @expressots/core");
		expect(fs.existsSync(path.join(dir, "openapi.json"))).toBe(false);
	});

	it("writes nothing when a path holds a secret, and never prints it", () => {
		edit('@GET("/:id"', "@GET(`/hook/${process.env.BOT_SALT}`");
		fs.writeFileSync(path.join(dir, ".env"), "BOT_SALT=17:Ab/cd-9876\n");
		const result = run([]);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain(
			"The path of GET /api/users/hook/<BOT_SALT> holds the value of BOT_SALT",
		);
		expect(result.stdout + result.stderr).not.toContain("cd-9876");
		expect(fs.existsSync(path.join(dir, "openapi.json"))).toBe(false);

		// The same value under a name that is no secret's.
		fs.writeFileSync(path.join(dir, ".env"), "AUTHOR=x\n");
		expect(run([], { BOT_SALT: "", DESIGN: "hook-page" }).status).toBe(0);
	});

	it("writes nothing when a schema holds a secret, and never prints it", () => {
		edit(
			"name: z.string()",
			"name: z.string().default(process.env.API_KEY!)",
		);
		// As a project keeps it: the loader reads .env.
		fs.writeFileSync(path.join(dir, ".env"), "API_KEY=k-123456789\n");
		const result = run([]);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain(
			"The body schema of POST /api/users holds the value of API_KEY",
		);
		expect(result.stdout + result.stderr).not.toContain("k-123456789");
		expect(fs.existsSync(path.join(dir, "openapi.json"))).toBe(false);
	});
});
