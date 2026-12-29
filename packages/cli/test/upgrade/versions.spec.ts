/**
 * What `upgrade` writes for 5.0: v4's API under core's name while anything of
 * v4 stays, and plain `@expressots/core` once nothing does.
 */

import { spawn } from "node:child_process";
import { within } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as path from "node:path";
import { formatReport } from "../../src/upgrade/report";
import { upgrade } from "../../src/upgrade/upgrade";
import { write } from "../../src/upgrade/write";
import { RANGE_5 } from "../../src/utils/version";
import {
	appWith,
	CLI,
	installAt5,
	project,
	removeProjects,
	run,
} from "./project";
import { answers, build, cli, committed, git, tree } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_060_000);
afterAll(removeProjects);

const PACKAGE = JSON.stringify(
	{
		name: "shop",
		dependencies: {
			"@expressots/adapter-express": "^4.6.0",
			"@expressots/core": "^4.6.0",
			"@expressots/shared": "^4.6.0",
		},
	},
	null,
	2,
);
const moduleOf = (name: string, path: string) =>
	`import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
@controller("${path}") export class ${name} { @Get("/") a() { return { ${name}: process.env.SHOP_NAME ?? "none" }; } }
export const ${name}Module = CreateModule([${name}]);
`;
const files = (more: Record<string, string> = {}) => ({
	"package.json": PACKAGE,
	"src/a.ts": moduleOf("A", "/a"),
	"src/b.ts": moduleOf("B", "/b"),
	"src/app.ts": appWith("[AModule, BModule]", {
		before: `import { AModule } from "./a";\nimport { BModule } from "./b";`,
	}),
	...more,
});
const reader = (root: string) => (file: string) =>
	fs.readFileSync(path.join(root, file), "utf8");
const dependencies = (root: string) =>
	JSON.parse(reader(root)("package.json")).dependencies;
const ALIAS = `npm:@expressots/compat@${RANGE_5}`;

it("goes to compat with the first module, and to plain core with the last", async () => {
	const root = committed(files());
	const read = reader(root);
	expect(cli(root, "AModule", "--write").json).toMatchObject({ ok: true });
	expect(dependencies(root)).toEqual({
		"@expressots/adapter-express": RANGE_5,
		"@expressots/core": ALIAS,
		"@expressots/micro": RANGE_5,
		"@expressots/shared": RANGE_5,
	});
	expect(read("src/a.ts")).toContain('from "@expressots/core/next"');
	expect(read("src/env.ts")).toContain('from "@expressots/core"');

	git(root, "add", "-A");
	git(root, "commit", "-qm", "a");
	const last = cli(root, "--write").json;
	expect(last).toMatchObject({
		ok: true,
		next: [`npm install "@expressots/core@${RANGE_5}"`],
	});
	expect(last.notes?.[0]).toMatch(/^Install before anything else/);
	const left = dependencies(root);
	expect(left["@expressots/core"]).toBe(RANGE_5);
	expect(left["@expressots/micro"]).toBe(RANGE_5);
	expect(left["@expressots/adapter-express"]).toBeUndefined();
	const code = Object.entries(tree(root)).filter(([name]) =>
		name.startsWith("src/"),
	);
	for (const [, text] of code) expect(text).not.toContain("core/next");
	expect(read("src/b.ts")).toContain('from "@expressots/core"');
	expect(read("src/env.ts")).toContain("parseEnv");

	// A second run changes nothing, and the application runs on core alone.
	const again = run(root);
	expect(again.changes).toEqual([]);
	expect(again.findings).toEqual([]);
	fs.writeFileSync(path.join(root, ".env"), 'SHOP_NAME="one shop"\n');
	expect(build(root)).toEqual([]);
	expect(
		(await answers(root, [{ path: "/api/a" }, { path: "/api/b" }])).map(
			({ body }) => body,
		),
	).toEqual([{ A: "one shop" }, { B: "one shop" }]);
});

it.each([
	[
		"a matcher",
		"createTestApp, setupExpressoTSMatchers",
		"{}",
		"expect(1).toHaveStatus(200);",
	],
	["an option", "createTestApp", "{ autoCleanup: true }", ""],
	[
		"another application",
		"createTestApp",
		"{ autoCleanup: false }",
		"import { AppExpress } from '@expressots/adapter-express';\nclass Own extends AppExpress {}\nexport const own = () => createTestApp(Own, { autoCleanup: false });",
	],
	[
		"a member of the result",
		"createTestApp",
		"{}",
		"void made().then((one) => one.port);",
	],
])(
	"keeps compat for a test that uses %s core 5 does not have",
	(_name, names, options, more) => {
		const root = project(
			files({
				"test/a.check.ts": `import { ${names} } from "@expressots/core/testing";
import { App } from "../src/app";
export const made = () => createTestApp(App, ${options});
${more}
`,
			}),
		);
		const { json, plan } = upgrade({ cwd: root, modules: [], without: [] });
		expect(json.ok).toBe(true);
		expect(json.notes?.join()).toContain("for test/a.check.ts:1.");
		const manifest = plan!.files.find(
			(one) => one.path === "package.json",
		)!;
		expect(manifest.last ?? manifest.after).toContain(ALIAS);
	},
);

it.each([
	["the service", 'new AppError("Gone", 410, "shop")', true],
	["v4's options", 'new AppError("Gone", 410, undefined, {})', true],
	["a static", 'AppError.notFound("Gone")', true],
	["v5's arguments", 'new AppError("Gone", 410, { errorCode: "G" })', false],
	["two arguments", 'new AppError("Gone", 410)', false],
])(
	"knows whether an AppError with %s needs compat: %s",
	(_name, made, isOf4) => {
		const root = project(
			files({
				"src/gone.ts": `import { AppError } from "@expressots/core";

export const gone = (): Error => ${made};
`,
			}),
		);
		const { json, plan } = upgrade({ cwd: root, modules: [], without: [] });
		const manifest = plan!.files.find(
			({ path: name }) => name === "package.json",
		)!;
		const notes = json.notes?.join("\n") ?? "";
		if (isOf4) {
			expect(manifest.last ?? manifest.after).toContain(ALIAS);
			expect(notes).toContain("for src/gone.ts:3.");
			expect(notes).toContain(
				"new AppError(message, status, { errorCode",
			);
		} else {
			expect(manifest.last ?? manifest.after).not.toContain(ALIAS);
			expect(notes).not.toContain("AppError");
		}
	},
);

it.each(["@expressots/core/testing", "@expressots/core"])(
	"writes a test from %s for core 5 when it uses nothing else of v4",
	(from) => {
		const root = project(
			files({
				"test/a.check.ts": `import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "${from}";
import { App } from "../src/app";

setupExpressoTSMatchers();

export const one = (): Promise<TestAppResult> =>
    createTestApp(App, { autoCleanup: false, env: { A: "1" }, shutdown: true });
export const two = () => createTestApp(App, { autoCleanup: false, shutdown: true });
`,
			}),
		);
		const { json, plan } = upgrade({ cwd: root, modules: [], without: [] });
		expect(json.ok).toBe(true);
		const last = (path: string) => {
			const file = plan!.files.find((one) => one.path === path)!;
			return file.last ?? file.after;
		};
		expect(last("package.json")).not.toContain(ALIAS);
		expect(last("test/a.check.ts")).toBe(`import {
    createTestApp,
    TestAppResult,
} from "@expressots/core/testing";
import { app } from "../src/app";

export const one = (): Promise<TestAppResult> =>
    createTestApp(app, { env: { A: "1" } });
export const two = () => createTestApp(app);
`);
	},
);

it("moves a project of the 4.6 preview to plain core, once", () => {
	const root = project({
		"package.json": JSON.stringify({
			dependencies: {
				"@expressots/core": "^4.6.3",
				"@expressots/micro": "^4.6.3",
			},
			devDependencies: { "@expressots/shared": "^4.6.3" },
		}),
		"expressots.config.ts":
			'export default { sourceRoot: "src", entryPoint: "main", preview: "v5" };\n',
		"src/main.ts": `import { serve } from "@expressots/micro/node";
import { app } from "./app";
void serve(app, { port: 3000 });
`,
		"src/app.ts": `import { controller, createApp, createModule, GET } from "@expressots/core/next";
@controller("/") class Home { @GET("/") a() { return { a: 1 }; } }
export const app = createApp([createModule([Home])]);
`,
	});
	const { json, plan } = upgrade({ cwd: root, modules: [], without: [] });
	expect(json.ok).toBe(true);
	for (const { path: file, after, last } of plan!.files)
		fs.writeFileSync(path.join(root, file), last ?? after);
	expect(reader(root)("src/app.ts")).toContain('from "@expressots/core";');
	expect(dependencies(root)).toEqual({
		"@expressots/core": RANGE_5,
		"@expressots/micro": RANGE_5,
	});
	installAt5(root, "core");
	expect(run(root).changes).toEqual([]);
});

describe("the last write", () => {
	const plan = (root: string, last: Array<string>) => ({
		root,
		files: last.map((text, at) => {
			const file = ["src/a.ts", "src/b.ts"][at];
			const before = reader(root)(file);
			return { path: file, before, after: `${before}// 1\n`, last: text };
		}),
		app: "src/a.ts",
		needsMicro: false,
	});
	const V5 = (
		tail = "",
	) => `import { createApp } from "@expressots/core/next";
export const app = createApp([]);
${tail}`;
	const mixed = () =>
		committed({
			"expressots.config.ts":
				'export default { sourceRoot: "src", entryPoint: "main", preview: "v5" };\n',
			"src/a.ts": V5(),
			"src/b.ts": "export {};\n",
			"src/app.ts": "export {};\n",
			"src/main.ts": "export {};\n",
		});

	it("puts both writes back when it fails", async () => {
		const root = mixed();
		const before = tree(root);
		const real = fs.renameSync;
		let writes = 0;
		const spy = jest
			.spyOn(jest.requireActual<typeof fs>("node:fs"), "renameSync")
			.mockImplementation((from, to) => {
				// Both files of the first write, one of the last, then no more.
				if (++writes === 4) throw new Error("ENOSPC: no space left");
				real(from, to);
			});
		try {
			await expect(
				write(plan(root, [V5("// 2\n"), "// 2\n"])),
			).rejects.toThrow(/ENOSPC.*Every file is as it was/s);
		} finally {
			spy.mockRestore();
		}
		expect(tree(root)).toEqual(before);
	});
});

it("puts a whole move back when a signal arrives before the last write", async () => {
	const root = committed(files());
	const before = tree(root);
	const child = spawn(process.execPath, [CLI, "upgrade", "--write"], {
		cwd: root,
	});
	const ended = within(
		child,
		90_000,
		new Promise((resolve) => child.on("exit", resolve)),
	);
	while (
		reader(root)("package.json") === PACKAGE &&
		child.exitCode === null &&
		child.signalCode === null
	)
		await new Promise((resolve) => setTimeout(resolve, 10));
	child.kill("SIGTERM");
	const status = await ended;
	if (process.platform === "win32") return;
	expect(status).toBe(130);
	expect(tree(root)).toEqual(before);
});

describe("custom scopes", () => {
	const scoped = (code: string, app = "", own = "") =>
		project(
			files({
				"src/a.ts": `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, inject, provide, provideInScope, Provider } from "@expressots/core";
${code}
@controller("/a") export class A { constructor(@inject(Prices) private readonly prices: Prices) {} @Get("/") a() { return { a: this.prices.all() }; } }
export const AModule = CreateModule([A]);
${own}`,
				"src/app.ts": appWith("[AModule, BModule]", {
					before: `import { AModule } from "./a";\nimport { BModule } from "./b";`,
					configure: app,
				}),
			}),
		);
	const reports = (root: string) =>
		run(root).findings.filter(({ fix }) =>
			fix?.includes("@provideSingleton()"),
		);
	const CLASS = "export class Prices { all() { return [1]; } }";

	it.each([
		["provideInScope()", `@provideInScope(Prices, "tenant") ${CLASS}`],
		["Provider()", `@Provider({ scope: "tenant" }) ${CLASS}`],
	])("reports a class with %s once", (_name, code) => {
		const found = reports(scoped(code));
		expect(found).toHaveLength(1);
		expect(found[0]).toMatchObject({
			level: "blocked",
			file: "src/a.ts",
			fix: expect.stringContaining("tenant's or user's id in each call"),
		});
	});

	it("reports ProviderManager in the application class", () => {
		const root = scoped(
			`@provide(Prices) ${CLASS}`,
			`this.Provider.register(AModule, "tenant");`,
		);
		expect(reports(root)).toMatchObject([
			{ level: "blocked", file: "src/app.ts" },
		]);
	});

	it("does not take another register() or inScope() for one", () => {
		const root = scoped(
			`@provide(Prices) ${CLASS}`,
			"",
			`const other = { register: (a: string, b: string) => a + b, inScope: (a: string) => a };
export const x = other.register("x", "tenant") + other.inScope("tenant");
`,
		);
		expect(reports(root)).toEqual([]);
		expect(run(root).ok).toBe(true);
	});

	it("does not block for a class whose file nothing imports", () => {
		const root = project(
			files({
				"src/unused.ts": `import { provideInScope } from "@expressots/core";
@provideInScope(Old, "tenant") export class Old {}
`,
			}),
		);
		expect(reports(root)).toEqual([]);
		expect(run(root).ok).toBe(true);
	});
});

describe("CORS", () => {
	const app = (configure: string) => {
		const root = project(
			files({
				"src/app.ts": appWith("[AModule, BModule]", {
					before: `import { AModule } from "./a";\nimport { BModule } from "./b";`,
					configure,
				}),
			}),
		);
		const report = upgrade({ cwd: root, modules: [], without: [] });
		return {
			app: report.plan?.files.find(
				({ path: file }) => file === "src/app.ts",
			)?.after,
			said: formatReport(report).join("\n"),
			json: report.json,
		};
	};

	it("writes none where v4 named no origin, and says what to write", () => {
		const {
			app: code,
			said,
			json,
		} = app(
			`this.Middleware.security({ headers: false, rateLimit: false });`,
		);
		expect(
			json.findings.filter(({ level }) => level === "blocked"),
		).toEqual([]);
		expect(code).toBeDefined();
		expect(code).not.toContain("cors(");
		expect(said).toContain('cors({ origin: "https://app.example.com" })');
	});

	it.each(['{ origin: "*" }', "{ origin: true }", "true"])(
		"keeps cors: %s",
		(cors) => {
			const { app: code } = app(
				`this.Middleware.security({ headers: false, cors: ${cors}, rateLimit: false });`,
			);
			expect(code).toContain('cors({ origin: "*" })');
		},
	);
});
