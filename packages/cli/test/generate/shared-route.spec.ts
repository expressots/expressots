/**
 * Two generated controllers of one feature share a route in v4, `POST /user`
 * and `GET /user`. A real application answers both over HTTP, and a guard on
 * one of them says nothing about the other. Without a layout two features do,
 * `POST /create` and `GET /create`.
 */

import * as fs from "node:fs";
import * as path from "node:path";

const loadConfigMock = jest.fn();

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => loadConfigMock() },
}));
jest.mock("../../src/utils/cli-ui", () => ({
	...jest.requireActual("../../src/utils/cli-ui"),
	printSuccess: jest.fn(),
	printWarning: jest.fn(),
	printGenerateSuccess: jest.fn(),
}));

import { createTemplate } from "../../src/generate/form";
import { appWith, project, removeProjects } from "../upgrade/project";
import { answers, build } from "../upgrade/running";

const originalCwd = process.cwd();
afterEach(() => {
	process.chdir(originalCwd);
	removeProjects();
});

const AUTH = `import { injectable } from "@expressots/core";

@injectable()
export class HeaderAuth {
    async getUser(req: { headers: Record<string, string> }) {
        const id = req.headers["x-user"];
        return {
            details: id ? { id } : null,
            isAuthenticated: async () => id !== undefined,
            isInRole: async () => false,
            isResourceOwner: async () => false,
        };
    }
}
`;

it.each([
	["create", { anonymous: { POST: 401, GET: 200 }, door: "POST" }],
	["list", { anonymous: { POST: 201, GET: 401 }, door: "GET" }],
])(
	"a guard on %s alone",
	async (guarded, { anonymous, door }) => {
		const root = project(
			{
				"package.json": `{"dependencies":{"zod":"4","@expressots/adapter-express":"^5.0.0"}}`,
				"src/header-auth.ts": AUTH,
				"src/app.ts": appWith("[CreateModule([])]", {
					before: `import { HeaderAuth } from "./header-auth";`,
					configure:
						"setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, HeaderAuth as never);",
				}),
			},
			undefined,
			undefined,
			true,
		);
		process.chdir(root);
		loadConfigMock.mockResolvedValue({
			sourceRoot: "src",
			opinionated: true,
			scaffoldPattern: "kebab-case",
		});
		await createTemplate({
			schematic: "service",
			path: "user/create",
			method: "post",
		});
		await createTemplate({
			schematic: "service",
			path: "user/list",
			method: "get",
		});
		process.chdir(originalCwd);
		const edit = (file: string, from: RegExp, to: string): void => {
			const text = fs.readFileSync(path.join(root, file), "utf8");
			expect(text).toMatch(from);
			fs.writeFileSync(path.join(root, file), text.replace(from, to));
		};
		// tsc leaves an alias as it is, and Node does not know it.
		edit("src/app.ts", /@useCases\//, "./useCases/");
		edit("src/useCases/user/list.usecase.ts", /"Use Case"/, `"List"`);
		// The guard of a class, and a middleware in its @controller().
		edit(
			`src/useCases/user/${guarded}.controller.ts`,
			/@controller\("\/user"\)/,
			`@RequireAuthentication()
@controller("/user", ((_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
    res.setHeader("x-door", "yes");
    next();
}) as never)`,
		);
		edit(
			`src/useCases/user/${guarded}.controller.ts`,
			/import \{ inject \}/,
			"import { inject, RequireAuthentication }",
		);
		expect(build(root)).toEqual([]);

		const post = {
			method: "POST",
			path: "/api/user",
			body: "{}",
			headers: { "content-type": "application/json" },
		};
		const get = { method: "GET", path: "/api/user" };
		const member = { "x-user": "ann" };
		const found = await answers(root, [
			post,
			get,
			{ ...post, headers: { ...post.headers, ...member } },
			{ ...get, headers: member },
		]);
		expect(found.map(({ status }) => status)).toEqual([
			anonymous.POST,
			anonymous.GET,
			201,
			200,
		]);
		expect(found.slice(2).map(({ headers }) => headers["x-door"])).toEqual(
			door === "POST" ? ["yes", undefined] : [undefined, "yes"],
		);
		// Each its own handler.
		expect(found.slice(2).map(({ body }) => body)).toEqual([
			"Use Case",
			"List",
		]);
	},
	120_000,
);

it("without a layout, two features answer one path", async () => {
	const root = project(
		{
			"package.json": `{"dependencies":{"@expressots/adapter-express":"^5.0.0"}}`,
			"src/app.ts": appWith(
				"[CreateModule([UserCreateController, BillCreateController, CreateController])]",
				{
					before: `import { UserCreateController } from "./user/create.controller";
import { BillCreateController } from "./bill/create.controller";
import { CreateController } from "./shop/create.controller";`,
				},
			),
		},
		undefined,
		undefined,
		true,
	);
	process.chdir(root);
	loadConfigMock.mockResolvedValue({
		sourceRoot: "src",
		opinionated: false,
		scaffoldPattern: "kebab-case",
	});
	for (const [schematic, target, method] of [
		["service", "user/create", "post"],
		["service", "bill/create", "get"],
		["controller", "shop/create", "delete"],
	])
		await createTemplate({ schematic, path: target, method });
	process.chdir(originalCwd);
	expect(
		build(root, { noImplicitAny: true, strictPropertyInitialization: true }),
	).toEqual([]);

	const found = await answers(
		root,
		["POST", "GET", "DELETE", "PUT"].map((method) => ({
			method,
			path: "/api/create",
		})),
	);
	expect(found.map(({ status, body }) => [status, body])).toEqual([
		[201, "Ok"],
		[200, "Ok"],
		// The adapter's answer to every DELETE.
		[204, ""],
		[404, expect.anything()],
	]);
}, 120_000);
