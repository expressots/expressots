/**
 * What a guard answers, and whom v4 and v5 let in for it. The report says
 * what differs, so each statement of it is asked of both, with requests.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { removeProjects } from "./project";
import { answers, build, cli, committed, git } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_000_000);
afterAll(removeProjects);

/** What the guard returns, and the status in v4 and in v5. */
const VERDICTS: Array<[name: string, code: string, v4: number, v5: number]> = [
	["yes", "true", 200, 200],
	["promised", "Promise.resolve(true)", 200, 200],
	["one", "details.isStaff", 200, 403],
	["word", 'details.isStaff && "yes"', 200, 403],
	["allows", "GuardResult.allow()", 200, 403],
	["denies", "GuardResult.deny()", 403, 403],
	["none", "undefined", 403, 403],
	["zero", "0", 403, 403],
	["no", "false", 403, 403],
	// The fixes.
	["compared", "details.isStaff === 1", 200, 200],
	["unequal", "details.isStaff === true", 403, 403],
];
const DETAILS = "const details: any = { isStaff: 1 };";
const HEADERS = { "x-user": "ann" };

const V4_AUTH = `import { type AuthProvider } from "@expressots/adapter-express";
import { provide } from "@expressots/core";
@provide(Callers)
export class Callers implements AuthProvider {
    async getUser(req: any): Promise<any> {
        const id = req.headers["x-user"];
        return { details: { id, isStaff: 1 }, isAuthenticated: async () => Boolean(id), isInRole: async () => false, isResourceOwner: async () => false };
    }
}
`;
const AUTHENTICATOR = `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton()
export class HeaderAuthenticator implements Authenticator {
    authenticate(request: Request) {
        const id = request.headers.get("x-user");
        return id ? { details: { id, isStaff: 1 }, roles: [] } : undefined;
    }
}
`;
const V4_APP = (
	module: string,
) => `import { AppExpress, setupAuthorizationForExpress } from "@expressots/adapter-express";
import { AppContainer } from "@expressots/core";
import { Callers } from "./callers";
import { ${module} } from "./home";
export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([${module}]);
    globalConfiguration(): void { this.setGlobalRoutePrefix("/api"); }
    async configureServices(): Promise<void> {
        this.Middleware.setErrorHandler({ problemJson: true });
        setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, Callers);
    }
}
`;

describe("what a guard answers", () => {
	const ask = async (files: Record<string, string>) => {
		const root = committed(files);
		expect(build(root)).toEqual([]);
		const all = await answers(
			root,
			VERDICTS.map(([name]) => ({
				path: `/api/${name}`,
				headers: HEADERS,
			})),
		);
		return Object.fromEntries(
			VERDICTS.map(([name], n) => [name, all[n].status]),
		);
	};
	const table = (column: 2 | 3) =>
		Object.fromEntries(VERDICTS.map((one) => [one[0], one[column]]));

	it("lets in for whatever is truthy in v4, but a GuardResult that denies", async () => {
		expect(
			await ask({
				"src/callers.ts": V4_AUTH,
				"src/app.ts": V4_APP("HomeModule"),
				"src/home.ts": `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, Guard, GuardResult, type IGuard, RequireAuthentication, UseGuards } from "@expressots/core";
${DETAILS}
void GuardResult;
${VERDICTS.map(([name, code]) => `@Guard() export class Is_${name} implements IGuard { async canActivate(): Promise<any> { return ${code}; } }`).join("\n")}
@controller("/") export class Home {
${VERDICTS.map(([name]) => `@Get("/${name}") @RequireAuthentication() @UseGuards(Is_${name}) ${name}() { return { a: 1 }; }`).join("\n")}
}
export const HomeModule = CreateModule([Home]);
`,
			}),
		).toEqual(table(2));
	});

	it("lets in for true alone in v5", async () => {
		expect(
			await ask({
				"src/header.authenticator.ts": AUTHENTICATOR,
				"src/main.ts": `import { serve } from "@expressots/micro/node";
import { app } from "./app";
void serve(app, { port: Number(process.env.PORT) });
`,
				"src/app.ts": `import { GuardResult } from "@expressots/core";
import { controller, createApp, createModule, GET } from "@expressots/core/next";
import { HeaderAuthenticator } from "./header.authenticator";
${DETAILS}
@controller("/api") class Home {
${VERDICTS.map(([name, code]) => `@GET("/${name}", { guards: [{ name: "${name}", check: (): any => ${code} }] }) ${name}() { return { a: 1 }; }`).join("\n")}
}
export const app = createApp([createModule([Home])], { authenticate: HeaderAuthenticator });
`,
			}),
		).toEqual(table(3));
	});
});

describe("a guard that returns any", () => {
	const HOME = `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, Guard, type GuardContext, type IGuard, RequireAuthentication, UseGuards } from "@expressots/core";
import { decide } from "./helpers";

@Guard()
export class Field implements IGuard {
    async canActivate(context: GuardContext): Promise<boolean> {
        const details = context.principal.details as any;
        return details.isStaff;
    }
}
@Guard()
export class Helped implements IGuard {
    async canActivate(context: GuardContext): Promise<boolean> {
        return decide((context.principal.details as any).isStaff === 1);
    }
}
@controller("/home")
export class Home {
    @Get("/field") @RequireAuthentication() @UseGuards(Field) field() { return { a: 1 }; }
    @Get("/helped") @RequireAuthentication() @UseGuards(Helped) helped() { return { a: 1 }; }
}
export const HomeModule = CreateModule([Home]);
`;

	it("blocks, says that v5 refuses, and with its fix answers as v4", async () => {
		const root = committed({
			"package.json": `{ "name": "any", "private": true, "dependencies": { "zod": "^4.0.0" } }\n`,
			"src/callers.ts": V4_AUTH,
			"src/header.authenticator.ts": AUTHENTICATOR,
			"src/app.ts": V4_APP("HomeModule"),
			"src/home.ts": HOME,
			"src/helpers.ts": `import { GuardResult } from "@expressots/core";
export const decide = (ok: boolean): any => (ok ? GuardResult.allow() : GuardResult.deny());
`,
		});
		const asked = ["field", "helped"].flatMap((name) =>
			[HEADERS, {}].map((headers) => ({
				path: `/api/home/${name}`,
				headers,
			})),
		);
		const statuses = async () => {
			expect(build(root)).toEqual([]);
			return (await answers(root, asked)).map(({ status }) => status);
		};
		const v4 = await statuses();
		expect([v4[0], v4[2]]).toEqual([200, 200]);

		const { json } = cli(root);
		const blocked = json.findings.filter(
			({ level }) => level === "blocked",
		);
		expect(blocked.map(({ rule }) => rule).sort()).toEqual([
			"express-guard",
			"express-guard",
		]);
		const [field] = blocked;
		expect(field.message).toContain(
			"v5 lets a caller in for true alone, and refuses all others",
		);
		expect(field.fix).toContain("details.isStaff === true");
		const edit = (file: string, from: string, to: string): void => {
			const at = path.join(root, "src", file);
			const text = fs.readFileSync(at, "utf8");
			expect(text).toContain(from);
			fs.writeFileSync(at, text.replace(from, to));
		};
		edit(
			"home.ts",
			"return details.isStaff;",
			"return details.isStaff === 1;",
		);
		fs.writeFileSync(
			path.join(root, "src/helpers.ts"),
			"export const decide = (ok: boolean): boolean => ok;\n",
		);
		git(root, "commit", "-qam", "fixes");
		expect(await statuses()).toEqual(v4);
		const written = cli(root, "--write").json;
		expect(written.error).toBeUndefined();
		expect(written.ok).toBe(true);
		expect(await statuses()).toEqual(v4);
	});
});
