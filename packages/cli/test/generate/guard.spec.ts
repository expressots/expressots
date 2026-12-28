/**
 * The guard `expressots generate` writes, in an application that runs. It
 * refuses every request until its check is written, and then lets in whom the
 * check does: in v4's two layouts, after `expressots upgrade`, and in v5.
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
	printError: jest.fn(),
	printSuccess: jest.fn(),
	printWarning: jest.fn(),
	printGenerateSuccess: jest.fn(),
}));

import { createTemplate } from "../../src/generate/form";
import { appWith, removeProjects, rules } from "../upgrade/project";
import { answers, build, cli, committed, git } from "../upgrade/running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(820_000);

const originalCwd = process.cwd();
afterEach(() => {
	process.chdir(originalCwd);
	jest.restoreAllMocks();
	removeProjects();
});

const g = async (
	root: string,
	name: string,
	config: Record<string, unknown>,
): Promise<void> => {
	loadConfigMock.mockResolvedValue({
		sourceRoot: "src",
		scaffoldPattern: "kebab-case",
		...config,
	});
	process.chdir(root);
	try {
		await createTemplate({ schematic: "guard", path: name, method: "get" });
	} finally {
		process.chdir(originalCwd);
	}
};

/** Without a caller, with a header that proves nothing, and with callers. */
const HEADERS: Array<Record<string, string>> = [
	{},
	{ authorization: "Bearer anything" },
	{ "x-user": "ann", authorization: "Bearer anything" },
	{ "x-user": "admin" },
];
const REQUESTS = HEADERS.map((headers) => ({ path: "/api/door", headers }));

/** All of `strict`, which the template's own settings loosen. */
const STRICT = { noImplicitAny: true, strictPropertyInitialization: true };

/** What the application answers, once it compiles. */
const asked = async (root: string) => {
	fs.rmSync(path.join(root, "dist"), { recursive: true, force: true });
	expect(build(root, STRICT)).toEqual([]);
	return answers(root, REQUESTS);
};
const statuses = (found: Awaited<ReturnType<typeof asked>>) =>
	found.map(({ status }) => status);

/** Write the check that the file's own comment has as its example. */
const writeCheck = (file: string): void => {
	const text = fs.readFileSync(file, "utf8");
	const [, example] = /\/\/ (context\.principal.*)\.$/m.exec(text)!;
	fs.writeFileSync(file, text.replace("return false;", `return ${example};`));
};

const AUTH = `import type { AuthProvider } from "@expressots/adapter-express";
import { provide } from "@expressots/core";

@provide(HeaderAuth)
export class HeaderAuth implements AuthProvider {
    async getUser(req: { headers: Record<string, unknown> }) {
        const id = req.headers["x-user"];
        return {
            details: { id },
            isAuthenticated: async () => id !== undefined,
            isInRole: async (role: string) => id === role,
            isResourceOwner: async () => false,
        };
    }
}
`;
/** What `upgrade` asks for: the same answer, for v5. */
const AUTHENTICATOR = `import { type Authenticator, provideSingleton } from "@expressots/core/next";

@provideSingleton()
export class HeaderAuthenticator implements Authenticator {
    authenticate(request: Request) {
        const id = request.headers.get("x-user");
        return id ? { details: { id }, roles: [id] } : undefined;
    }
}
`;

const v4 = (guard: string): string =>
	committed({
		"src/header-auth.ts": AUTH,
		"src/header.authenticator.ts": AUTHENTICATOR,
		"src/door.controller.ts": `import { controller, Get } from "@expressots/adapter-express";
import { UseGuards } from "@expressots/core";
import { AdminGuard } from "./${guard}";

@UseGuards(AdminGuard)
@controller("/door")
export class DoorController {
    @Get("/")
    open() {
        return { open: true };
    }
}
`,
		"package.json": `{"dependencies":{"@expressots/adapter-express":"^5.0.0"}}`,
		"src/app.ts": appWith("[CreateModule([DoorController])]", {
			before: `import { DoorController } from "./door.controller";
import { HeaderAuth } from "./header-auth";`,
			configure:
				"setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, HeaderAuth);",
		}),
	});

describe.each([
	["opinionated", true, "guards/admin.guard"],
	["nonopinionated", false, "admin.guard"],
])("g guard, %s", (_layout, opinionated, guard) => {
	it("refuses every request, and once written lets in whom it says", async () => {
		const root = v4(guard);
		await g(root, "Admin", { opinionated });
		const untouched = await asked(root);
		expect(statuses(untouched)).toEqual([403, 403, 403, 403]);
		for (const { headers, body } of untouched) {
			expect(headers["cache-control"]).toBe("no-store");
			expect(body).toMatchObject({ detail: "Access denied" });
			expect(JSON.stringify(body)).not.toMatch(/admin|guard/i);
		}

		writeCheck(path.join(root, `src/${guard}.ts`));
		const written = await asked(root);
		expect(statuses(written)).toEqual([403, 403, 403, 200]);
		expect(written[3].body).toEqual({ open: true });
	});

	it.each([
		["untouched", [401, 401, 403, 403]],
		["written", [401, 401, 403, 200]],
	])(
		"%s, answers the same after expressots upgrade",
		async (state, after) => {
			const root = v4(guard);
			await g(root, "Admin", { opinionated });
			if (state === "written")
				writeCheck(path.join(root, `src/${guard}.ts`));
			git(root, "add", "-A");
			git(root, "commit", "-qm", "guard");
			const { status, json } = cli(root, "--write");
			expect(json.error).toBeUndefined();
			expect(status).toBe(0);
			expect(
				rules(json.findings).filter((rule) =>
					rule.startsWith("blocked"),
				),
			).toEqual([]);
			// As in v4, but for v5's 401 to a request without a caller.
			expect(statuses(await asked(root))).toEqual(after);
		},
	);

	it("does not take the name of the interface it imports", async () => {
		const root = v4(guard);
		const exit = jest.spyOn(process, "exit").mockImplementation(() => {
			throw new Error("exit");
		});
		await expect(g(root, "i", { opinionated })).rejects.toThrow("exit");
		expect(exit).toHaveBeenCalledWith(1);
		await g(root, "app/i", { opinionated });
		const folder = opinionated ? "src/guards/app" : "src/app";
		expect(
			fs.readFileSync(path.join(root, folder, "i.guard.ts"), "utf8"),
		).toContain("export class AppIGuard implements IGuard {");
	});
});

it("g guard, v5: refuses every request, and once written lets in whom it says", async () => {
	const root = committed({
		"src/header.authenticator.ts": AUTHENTICATOR,
		"src/door.controller.ts": `import { controller, createModule, GET } from "@expressots/core/next";
import { adminGuard } from "./guards/admin.guard";

@controller("/door")
export class DoorController {
    @GET("/", { guards: [adminGuard] })
    open() {
        return { open: true };
    }
}

export const DoorModule = createModule([DoorController]);
`,
		"src/app.ts": `import { createApp } from "@expressots/core/next";
import { DoorModule } from "./door.controller";
import { HeaderAuthenticator } from "./header.authenticator";

export const app = createApp([DoorModule], { prefix: "/api", authenticate: HeaderAuthenticator });
`,
		"src/main.ts": `import { serve } from "@expressots/micro/node";
import { app } from "./app";

void serve(app, { port: Number(process.env.PORT) });
`,
		"tsconfig.json": JSON.stringify({
			compilerOptions: {
				target: "ES2022",
				lib: ["ES2022", "DOM"],
				module: "node16",
				moduleResolution: "node16",
				strict: true,
				skipLibCheck: true,
				types: ["node"],
			},
			include: ["src/**/*.ts"],
		}),
	});
	await g(root, "Admin", { opinionated: true, preview: "v5" });
	const untouched = await asked(root);
	expect(statuses(untouched)).toEqual([401, 401, 403, 403]);
	for (const { headers, body } of untouched) {
		expect(headers["cache-control"]).toBe("no-store");
		expect(JSON.stringify(body)).not.toMatch(/admin/i);
	}

	writeCheck(path.join(root, "src/guards/admin.guard.ts"));
	expect(statuses(await asked(root))).toEqual([401, 401, 403, 200]);
});
