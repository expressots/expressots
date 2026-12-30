/**
 * v4 signs callers in in more than one way, each on some of the routes. v5
 * does it in one, so a further kind of caller gets into each: `upgrade` names
 * them all, also those of modules written by hand, which it did not move.
 */

import type { Finding } from "../../src/upgrade/findings";
import { appWith, project, removeProjects, run } from "./project";

jest.setTimeout(120_000);
afterAll(removeProjects);

const V5 = `import { controller, createModule, defineController, GET, POST, requireAuth, requireRoles, StatusCode } from "@expressots/core/next";`;
const PROVIDER = `import { provide } from "@expressots/core";
@provide(TokenProvider) export class TokenProvider {
    async getUser(): Promise<any> {
        return { details: {}, isAuthenticated: () => true, isInRole: (role: string) => role === "admin" };
    }
}
`;
const AUTHENTICATOR = `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton()
export class Callers implements Authenticator {
    authenticate(request: Request) {
        const id = request.headers.get("x-user");
        return id ? { details: { id }, roles: [] } : undefined;
    }
}
`;
const PORTAL = `import { controller, Get, RequireAuthentication } from "@expressots/adapter-express";
@controller("/portal")
export class Portal { @Get("/") @RequireAuthentication() home() { return { a: 1 }; } }
`;
const HOOKS = {
	before: `import { requireSession } from "./functions";
import { Portal } from "./portal";
import { TokenProvider } from "./provider";`,
	configure: `this.Middleware.add({ path: "/home", middlewares: [requireSession] } as never);
        setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, TokenProvider);`,
};

/** A project with two kinds of caller, `Portal` on v4 and these modules on v5. */
const mixed = (
	files: Record<string, string>,
	modules = "[FileModule]",
	options = "authenticate: Callers, guards: [requireAuth()]",
	app: string = appWith("[CreateModule([Portal])]", HOOKS),
): string =>
	project({
		"src/packages.d.ts": `declare module "express" { export type Request = any; export type Response = any; export type NextFunction = () => void; }\n`,
		"src/functions.ts": `import type { NextFunction, Request, Response } from "express";
export function requireSession(req: Request, res: Response, go: NextFunction): void {
    if (req.session) go();
    else res.status(401).json({ no: "session" });
}
`,
		"src/provider.ts": PROVIDER,
		"src/callers.ts": AUTHENTICATOR,
		"src/portal.ts": PORTAL,
		...files,
		"src/app.ts": `import { createApp, requireAuth, requireRoles } from "@expressots/core/next";
import { Callers } from "./callers";
import * as all from "./files";
import { FileModule } from "./files";
${app}
void [all, requireAuth, requireRoles, Callers];
export const app = createApp(${modules}, { prefix: "/api", ${options} });
`,
	});

const said = (
	root: string,
	without = ["requireSession"],
): Finding | undefined =>
	run(root, { without }).findings.find(({ message }) =>
		message.startsWith("v4 signs callers in with"),
	);
const files = (members: string, more = "", options = ""): string => `${V5}
${more}
@controller("/files"${options})
export class Files { ${members} }
export const FileModule = createModule([Files, { provide: "x" as never, useValue: 1 }]);
void [defineController, GET, POST, requireAuth, requireRoles, StatusCode];
`;
const LIST = `@GET("/") list() { return { a: 1 }; }`;

it("names the routes of a module by hand beside one that moves", () => {
	const finding = said(
		mixed({
			"src/files.ts": files(`${LIST}
	@POST("/", { status: StatusCode.Created }) save() { return { a: 1 }; }
	@GET("/open", { public: true }) open() { return { a: 1 }; }
	@GET("/staff", { guards: [requireRoles("staff")] }) staff() { return { a: 1 }; }
	helper() { return 1; }`),
		}),
	);
	expect(finding).toMatchObject({
		level: "changed",
		rule: "middleware-dropped",
	});
	expect(finding?.message).toContain(
		"gets in where v4 asked for another: GET /api/portal, GET /api/files, POST /api/files, GET /api/files/staff (only with its role).",
	);
	expect(finding?.message).toMatch(/requireSession, TokenProvider/);
	expect(finding?.message).not.toMatch(/open|cannot read/);
	expect(finding?.fix).toContain(
		"do not deploy before each kind has its role",
	);
	expect(finding?.fix).toContain(
		"Where isInRole() lets an administrator into everything, give them a role only for the routes that asked for that role in v4, not for those a different check protected",
	);
});

it("names them where nothing else moves", () => {
	const finding = said(
		mixed(
			{
				"src/files.ts": files(LIST),
				"src/portal.ts": PORTAL.replace(
					"@Get",
					"@Get(process.env.P!) a() { return { a: 1 }; }\n@Get",
				),
			},
			"[FileModule]",
		),
	);
	expect(finding?.message).toContain("for another: GET /api/files.");
});

it("names the routes that have to be written by hand before they are", () => {
	const app = appWith("[CreateModule([Portal]), CreateModule([Upload])]", {
		...HOOKS,
		before: `${HOOKS.before}\nimport { Upload } from "./upload";`,
	});
	const finding = said(
		mixed(
			{
				"src/files.ts": files(LIST),
				"src/upload.ts": `import { controller, FileUpload, Post, RequireAuthentication } from "@expressots/adapter-express";
@controller("/upload")
export class Upload { @Post("/") @RequireAuthentication() @FileUpload({ fieldName: "a" }) save() { return { a: 1 }; } }
`,
			},
			"[FileModule]",
			undefined,
			app,
		),
	);
	expect(finding?.message).toContain(
		"Still on v4, and the same once you write them for v5: POST /api/upload.",
	);
});

// What stands in the project, what the message names, and as what.
it.each<[string, string, string, RegExp]>([
	[
		"a path",
		files(`@GET(process.env.P!) list() { return { a: 1 }; }`),
		"[FileModule]",
		/cannot read: the path of Files\.list \(FileModule, src\/files\.ts:\d+\)\./,
	],
	[
		"the controller's path",
		files(LIST).replace('"/files"', "process.env.P!"),
		"[FileModule]",
		/cannot read: the path of Files \(FileModule, src\/files\.ts:\d+\)\./,
	],
	[
		"a route's options",
		files(
			`@GET("/", shared) list() { return { a: 1 }; }`,
			"declare const shared: { public: boolean };",
		),
		"[FileModule]",
		/for another: .*GET \/api\/files\. .*cannot read: the guards of GET \/api\/files \(FileModule, /,
	],
	[
		"options with a spread",
		files(
			`@GET("/", { public: true, ...shared }) list() { return { a: 1 }; }`,
			"declare const shared: { public: boolean };",
		),
		"[FileModule]",
		/for another: .*GET \/api\/files\. .*the guards of GET \/api\/files/,
	],
	[
		"a decorator around the route's",
		files(
			`@Read() list() { return { a: 1 }; }`,
			`const Read = () => GET("/read");`,
		),
		"[FileModule]",
		/whether `@Read\(\)` makes Files\.list a route \(FileModule, /,
	],
	[
		"a controller as data",
		`${files(LIST)}
export const Data = createModule([defineController("/data", { routes: ({ GET }) => ({ all: GET("/", {}, () => 1) }) })]);`,
		"[FileModule, all.Data]",
		/cannot read: its routes \(all\.Data, src\/app\.ts:\d+\)/,
	],
	[
		"a controller as data, in a list",
		files(LIST).replace(
			"createModule([Files,",
			'createModule([Files, defineController("/data", { routes: () => ({}) }),',
		),
		"[FileModule]",
		/the routes of `defineController\("\/data".*` \(FileModule, /,
	],
	[
		"a module a function makes",
		`${files(LIST)}\nexport const make = () => FileModule;`,
		"[all.make()]",
		/cannot read: its routes \(all\.make\(\), src\/app\.ts:\d+\)/,
	],
])("names the module and the file where it cannot read %s", (...given) => {
	const [, text, modules, expected] = given;
	const finding = said(mixed({ "src/files.ts": text }, modules));
	expect(finding?.message).toMatch(expected);
	expect(finding?.fix).toContain("which role its guards ask for");
});

it("follows names, spreads, conditions and combineModules()", () => {
	const text = files(LIST).replace(
		"createModule,",
		"combineModules, createModule,",
	).concat(`
@controller("/more") export class More { @GET("/", options) list() { return { a: 1 }; } }
const options = { guards: [staff] };
const staff = requireRoles("staff");
const list = [More];
export const Both = combineModules(FileModule, createModule([...(process.env.X ? list : [])]));`);
	const finding = said(
		mixed(
			{ "src/files.ts": text },
			"[...both]",
			undefined,
			`${appWith("[CreateModule([Portal])]", HOOKS)}
import { Both } from "./files";
const both = [Both];`,
		),
	);
	expect(finding?.message).toContain(
		"GET /api/files, GET /api/more (only with its role).",
	);
	expect(finding?.message).not.toContain("cannot read");
});

it("names only what asks for a caller where createApp() does not", () => {
	const text = files(
		`${LIST} @GET("/own", { guards: [requireAuth()] }) own() { return { a: 1 }; }`,
	);
	const at = (options: string) =>
		said(mixed({ "src/files.ts": text }, "[FileModule]", options))?.message;
	expect(at("authenticate: Callers")).toContain("GET /api/files/own.");
	expect(at("authenticate: Callers")).not.toContain("GET /api/files,");
	// It cannot tell what stands in there, so each may ask.
	expect(
		at("authenticate: Callers, guards: [...(all as any).guards]"),
	).toContain("GET /api/files, GET /api/files/own.");
});

it("says nothing where v4 has one kind of caller", () => {
	const app = appWith("[CreateModule([Portal])]", {
		...HOOKS,
		configure: HOOKS.configure.split("\n")[1],
	});
	expect(
		said(
			mixed({ "src/files.ts": files(LIST) }, undefined, undefined, app),
			[],
		),
	).toBeUndefined();
});

describe("@FileUpload()", () => {
	const fix = (decorators: string, configure = "") =>
		run(
			project({
				"src/app.ts": appWith("[CreateModule([Upload])]", {
					before: `import { controller, FileUpload, Http, Post, Put } from "@expressots/adapter-express";
const MAX = 5 * 1024;
void [Http, Post, Put, MAX];
@controller("/upload") class Upload { ${decorators} save() { return { a: 1 }; } }`,
					configure,
				}),
			}),
		).findings.find(({ rule }) => rule === "no-v5-form")?.fix;

	it("names limits.fileSize and 201, where the route has them", () => {
		const both = fix(
			`@Post("/") @FileUpload({ fieldName: "a" }, { limits: { fileSize: MAX, files: 1 } })`,
		);
		expect(both).toContain("limits.fileSize, `5 * 1024`,");
		expect(both).toContain("avatar.size > limit");
		expect(both).toContain("write status: 201");
		expect(
			fix(`@Http(201) @Put("/") @FileUpload({ fieldName: "a" })`),
		).toContain("status: 201");
		const none = fix(
			`@Http(200) @Post("/") @FileUpload({ fieldName: "a" }, { limits: { files: 1 } })`,
		);
		expect(none).toContain("maxBodySize is for the whole form");
		expect(none).not.toMatch(/fileSize|201/);
	});

	it("names the size Middleware.upload() sets, unless the route has its own", () => {
		const all = `this.Middleware.upload({ limits: { fileSize: 9000 } } as never);`;
		expect(
			fix(`@Post("/") @FileUpload({ fieldName: "a" })`, all),
		).toContain("limits.fileSize, `9000`,");
		expect(
			fix(
				`@Post("/") @FileUpload({ fieldName: "a" }, { limits: { fileSize: 1000 } })`,
				all,
			),
		).toContain("limits.fileSize, `1000`,");
	});
});
