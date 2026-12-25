/** `setTrustProxy()` of v4 as `trustProxy` of `serve()`: what moves, and what is said where it does not. */

import type { Finding } from "../../src/upgrade/findings";
import { appWith, project, removeProjects, run } from "./project";

jest.setTimeout(60_000);
afterAll(removeProjects);

const HOME = `import { controller, Get } from "@expressots/adapter-express";
@controller("/")
export class Home {
    @Get("/") home() { return { a: 1 }; }
}
`;
const PORT = "Number(process.env.PORT ?? 3000)";

interface Hooks {
	global?: string;
	configure?: string;
	before?: string;
	members?: string;
}

/** An application with one controller, and this in its hooks. */
function upgraded(hooks: Hooks, files: Record<string, string> = {}) {
	return run(
		project({
			"src/home.ts": HOME,
			"src/app.ts": appWith("[CreateModule([Home])]", {
				...hooks,
				before: `import { Home } from "./home";\n${hooks.before ?? ""}`,
			}).replace(
				`this.setGlobalRoutePrefix("/api");`,
				`this.setGlobalRoutePrefix("/api");\n${hooks.global ?? ""}`,
			),
			...files,
		}),
	);
}

const blocked = (findings: ReadonlyArray<Finding>) =>
	findings.filter(({ level }) => level === "blocked");
const text = ({ changes }: ReturnType<typeof run>, name: string): string =>
	(changes.find(({ file }) => file === name)?.edits ?? [])
		.map((edit) => edit.new)
		.join("\n");
/** `main.ts` after the upgrade, which nothing may block. */
function main(hooks: Hooks, files: Record<string, string> = {}): string {
	const result = upgraded(hooks, files);
	expect(blocked(result.findings)).toEqual([]);
	return text(result, "src/main.ts");
}

describe("a call of its own moves into serve()", () => {
	it.each([
		["a number", "1"],
		["false", "false"],
		["a list", `["10.0.0.0/8", "fd00::/8"]`],
		["the environment", "Number(process.env.PROXIES ?? 0)"],
		["a condition", "process.env.PROXY ? 1 : false"],
		[
			"all that may be in it",
			`(process.env.A || process.env["B"]) === "1" ? ["10.0.0.0/8"] : parseInt(process.env.C ?? "1", 10)`,
		],
	])("%s", (_, value) => {
		for (const hooks of [
			{ global: `this.setTrustProxy(${value});` },
			{ configure: `this.setTrustProxy(${value});` },
		]) {
			const written = main(hooks).replace(/\s+/g, " ");
			expect(written).toMatch(/serve\(app, \{ port: /);
			expect(written).toContain(`${PORT}, trustProxy: ${value}`);
		}
	});

	it("takes the call out of app.ts, on one line where it fits", () => {
		const result = upgraded({ global: "this.setTrustProxy(1);" });
		expect(result.findings.map(({ rule }) => rule)).not.toContain(
			"trust-proxy",
		);
		expect(text(result, "src/app.ts")).not.toContain("setTrustProxy");
		expect(text(result, "src/main.ts")).toContain(
			`void serve(app, { port: ${PORT}, trustProxy: 1 });`,
		);
	});

	it("breaks the lines of a long one, and keeps the port", () => {
		expect(
			main(
				{
					configure: `this.setTrustProxy([
            "10.0.0.0/8",
            "192.168.0.0/16",
        ]);`,
				},
				{
					"src/main.ts": `import { bootstrap } from "@expressots/core";
import { App } from "./app";

void bootstrap(App, { port: Number(process.env.HTTP_PORT) });
`,
				},
			),
		).toContain(`void serve(app, {
    port: Number(process.env.HTTP_PORT),
    trustProxy: ["10.0.0.0/8", "192.168.0.0/16"],
});`);
	});

	it.each<[string, string, Hooks]>([
		["app.ts exports", "2", { before: "export const PROXIES = 2;" }],
		["app.ts keeps to itself", "2", { before: "const PROXIES = 2;" }],
		["the hook has", "false", { global: "const PROXIES = false;" }],
		[
			"another file exports",
			"3",
			{ before: `import { BEHIND as PROXIES } from "./config";` },
		],
	])("writes out a const %s", (_, value, { before, global = "" }) => {
		const result = upgraded(
			{ before, global: `${global}\nthis.setTrustProxy(PROXIES);` },
			{ "src/config.ts": "export const BEHIND = 3;\n" },
		);
		expect(blocked(result.findings)).toEqual([]);
		expect(text(result, "src/main.ts")).toContain(`trustProxy: ${value} }`);
		expect(text(result, "src/app.ts")).not.toContain("setTrustProxy");
	});
});

/** The one finding on proxies. It offers no value: that is for whoever knows what decides. */
function proxies(hooks: Hooks, files: Record<string, string> = {}): Finding {
	const result = upgraded(hooks, files);
	const found = result.findings.filter(({ rule }) => rule === "trust-proxy");
	expect(found).toHaveLength(1);
	expect(found[0]).toBe(result.findings[0]);
	expect(found[0]).toMatchObject({ level: "blocked", module: "*" });
	expect(found[0].message).toContain("v4 counts the last call that runs.");
	const { fix } = found[0];
	expect(fix).toMatch(/^Do this first/);
	expect(fix).toContain("false where it ran no call");
	expect(fix).toMatch(/Then run upgrade again\.$/);
	expect(fix).not.toMatch(/setTrustProxy\((?!<value>|\))/);
	expect(fix).not.toContain("trustProxy:");
	expect(result.changes).toEqual([]);
	return found[0];
}
const ORDER = "the order they run in decides";
const DIRECT = "if (process.env.DIRECT) this.setTrustProxy(false);";

describe("all else blocks, with one finding that comes first", () => {
	it.each<[string, Hooks, string[]]>([
		[
			"two plain calls",
			{ global: "this.setTrustProxy(1);\nthis.setTrustProxy(2);" },
			[
				"`this.setTrustProxy(1);`, src/app.ts:",
				"`this.setTrustProxy(2);`",
			],
		],
		[
			"one in each hook",
			{
				global: "this.setTrustProxy(1);",
				configure: "this.setTrustProxy(3);",
			},
			["`this.setTrustProxy(1);`", "`this.setTrustProxy(3);`", ORDER],
		],
		[
			"behind an if",
			{ global: DIRECT },
			["`this.setTrustProxy(false);`", "no plain statement"],
		],
		[
			"in a loop",
			{ global: "for (const one of [1, 2]) this.setTrustProxy(one);" },
			["no plain statement"],
		],
		[
			"with &&",
			{ global: "process.env.PROXY && this.setTrustProxy(1);" },
			["`process.env.PROXY && this.setTrustProxy(1);`"],
		],
		[
			"by a method",
			{
				global: "this.proxies();",
				members:
					"private proxies(): void { if (process.env.DIRECT) return; this.setTrustProxy(1); }",
			},
			["no plain statement"],
		],
		[
			"by a function that is given the application",
			{
				before: "const proxies = (app: App): void => app.setTrustProxy(1);",
				configure: "proxies(this);",
			},
			["`app.setTrustProxy(1)`"],
		],
		[
			"once v4 listens",
			{
				members:
					"async postServerInitialization(): Promise<void> { this.setTrustProxy(1); }",
			},
			["no plain statement", ORDER],
		],
		[
			"in a field",
			{ members: "private proxied = this.setTrustProxy(1);" },
			["no plain statement"],
		],
		[
			"in brackets",
			{ global: `this["setTrustProxy"](1);` },
			["no plain statement"],
		],
		[
			"with call()",
			{ global: "this.setTrustProxy.call(this, false);" },
			["`this.setTrustProxy.call(this, false);`"],
		],
		[
			"handed on",
			{ global: "const set = this.setTrustProxy;\nvoid set;" },
			["`const set = this.setTrustProxy;`"],
		],
		[
			"a method of its own",
			{
				configure: "this.setTrustProxy(1);",
				members:
					"override setTrustProxy(to: number): void { super.setTrustProxy(to); }",
			},
			["`super.setTrustProxy(to);`", ORDER],
		],
	])("%s", (_name, hooks, named) => {
		const { message } = proxies(hooks);
		for (const one of named) expect(message).toContain(one);
	});

	it.each([
		["a return", "if (process.env.DIRECT) return;"],
		["a throw", "if (!process.env.HOST) { throw new Error(); }"],
		["an await", "await Promise.resolve();"],
		["code of the project", "connect();"],
		["a try", "try { this.setGlobalRoutePrefix('/api'); } catch {}"],
	])("after %s", (_, line) => {
		const { message } = proxies({
			before: "const connect = (): void => {};",
			configure: `${line}\nthis.setTrustProxy(1);`,
		});
		expect(message).toContain("What stands before it may keep it");
		expect(message).toContain(`\`${line}\``);
	});

	it("but not after code of an earlier hook, or v4's own calls", () => {
		const { findings } = upgraded({
			before: "const connect = (): void => {};",
			global: "connect();",
			configure: "this.setTrustProxy(1);",
		});
		expect(blocked(findings).map(({ rule }) => rule)).toEqual(["app-hook"]);
	});

	it.each<[string, string, string?]>([
		["a list app.ts keeps", "PROXIES", `const PROXIES = ["10.0.0.1"];`],
		["a spread", "[...PROXIES]", `const PROXIES = ["10.0.0.1"];`],
		["a variable", "PROXIES", "let PROXIES = 1; PROXIES = 2;"],
		[
			"a const that reads",
			"HOPS",
			"export const HOPS = process.env.CDN ? 2 : 1;",
		],
		["a property", "cfg.hops", "export const cfg = { hops: 1 };"],
		["a function", "hops()", "const hops = (): number => 1;"],
		["a method of a value", `process.env.PROXIES!.split(",")`],
		["what waits", "await Promise.resolve(1)"],
		["true", "true as never"],
		[
			"a const in an expression",
			"process.env.CDN ? TWO : 1",
			"const TWO = 2;",
		],
		[
			"a Number of its own",
			"Number(process.env.HOPS)",
			"const Number = (_: unknown): number => 9;",
		],
	])("with a value of %s", (_, ...[value, before]) => {
		const { message } = proxies({
			before,
			configure: `this.setTrustProxy(${value});`,
		});
		expect(message).toContain(`Its value is none that moves: ${value}`);
	});

	it("names a call outside the class, and a method that is not v4's", () => {
		const { message, fix } = proxies(
			{ configure: "this.setTrustProxy(1);" },
			{
				"src/gateway.ts": `export class Gateway { setTrustProxy(_to: number): void {} }
new Gateway().setTrustProxy(1);
`,
			},
		);
		expect(message).toContain("src/gateway.ts:1 `setTrustProxy`");
		expect(message).toContain(
			"src/gateway.ts:2 `new Gateway().setTrustProxy(1);`",
		);
		expect(fix).toContain("Rename a setTrustProxy that is not v4's.");
	});

	it("gives no other advice about the line itself", () => {
		const { findings } = upgraded({
			global: "this.setTrustProxy.call(this, false);",
		});
		expect(blocked(findings).map(({ rule }) => rule)).toEqual([
			"trust-proxy",
		]);
	});
});

/** Where v5 once believed an address that v4 does not. */
describe("what a review found over HTTP", () => {
	const HOPS = `import { provideSingleton } from "@expressots/core";
@provideSingleton(Hops)
export class Hops { constructor() { process.env.HOPS = "2"; } }
`;
	it.each<[string, Hooks, Record<string, string>, string[]]>([
		[
			"a provider that sets the variable",
			{ configure: "this.setTrustProxy(Number(process.env.HOPS ?? 1));" },
			{ "src/hops.ts": HOPS },
			['src/hops.ts:3 `process.env.HOPS = "2";`'],
		],
		[
			"a provider that sets a property",
			{
				before: `import { cfg } from "./cfg";`,
				configure: "this.setTrustProxy(cfg.hops);",
			},
			{
				"src/cfg.ts": "export const cfg = { hops: 1 };\n",
				"src/hops.ts": HOPS.replace(
					'process.env.HOPS = "2"',
					"cfg.hops = 2",
				).replace("\n", `\nimport { cfg } from "./cfg";\n`),
			},
			["Its value is none that moves: cfg.hops"],
		],
		[
			"a list that grows after the call",
			{
				before: `export const PROXIES = ["127.0.0.1"];
const open = (): void => void PROXIES.push("203.0.113.0/24");`,
				configure: "this.setTrustProxy(PROXIES); open();",
			},
			{},
			["Its value is none that moves: PROXIES"],
		],
		[
			"an async globalConfiguration() that ends last",
			{
				before: "const open = async (): Promise<void> => {};",
				global: "void open().then(() => this.setTrustProxy(false));",
				configure: "this.setTrustProxy(1);",
			},
			{},
			["this.setTrustProxy(false)", "`this.setTrustProxy(1);`", ORDER],
		],
		[
			"a const that reads the variable before .env is loaded",
			{
				before: `import { HOPS } from "./config";`,
				configure: "this.setTrustProxy(HOPS);",
			},
			{
				"src/config.ts":
					"export const HOPS = process.env.CDN ? 2 : 1;\n",
			},
			["Its value is none that moves: HOPS", "before .env is loaded"],
		],
		[
			"a helper that may return first",
			{
				global: "this.proxies();",
				members: `private proxies(): void {
    if (process.env.DIRECT) return;
    this.setTrustProxy(1);
}`,
			},
			{},
			["It is no plain statement directly in globalConfiguration()"],
		],
		[
			"call()",
			{ global: "this.setTrustProxy.call(this, false);" },
			{},
			["It is no plain statement directly in globalConfiguration()"],
		],
	])("blocks %s", (_name, hooks, files, named) => {
		const { message } = proxies(hooks, files);
		for (const one of named) expect(message).toContain(one);
	});

	it("blocks the await itself too", () => {
		const { message } = proxies(
			{ configure: "this.setTrustProxy(1);" },
			{
				"src/app.ts": appWith("[]", {
					before: "const open = async (): Promise<void> => {};",
					global: "await open();\nthis.setTrustProxy(false);",
					configure: "this.setTrustProxy(1);",
				} as never).replace(
					/globalConfiguration\(\)[^{]*\{/,
					"async globalConfiguration(): Promise<void> {\nawait open();\nthis.setTrustProxy(false);\n",
				),
			},
		);
		expect(message).toContain("`this.setTrustProxy(false);`");
		expect(message).toContain("does not wait for an async");
	});
});

describe("a value of process.env", () => {
	const HOPS = {
		configure: "this.setTrustProxy(Number(process.env.HOPS ?? 1));",
	};
	const moved = "trustProxy: Number(process.env.HOPS ?? 1)";

	it.each([
		`process.env.HOPS = "2";`,
		`process.env["HOPS"] ??= "2";`,
		`(process.env as Record<string, string>).HOPS = "2";`,
		`globalThis.process.env.HOPS = "2";`,
		`[process.env.HOPS] = ["2"];`,
		`({ hops: process.env.HOPS } = { hops: "2" });`,
		`for (process.env.HOPS of ["2"]);`,
		`delete process.env.HOPS;`,
		`Object.assign(process.env, { HOPS: "2" });`,
		`export const env = process.env;`,
		`const { env } = process; env.HOPS = "2";`,
		`const { ...env } = process.env; void env;`,
		`import { env } from "node:process"; env.HOPS = "2";`,
		`import node from "node:process"; node.env.HOPS = "2";`,
		`process.loadEnvFile();`,
		`import { loadEnvSync } from "@expressots/core"; export const load = () => loadEnvSync({ force: true });`,
		`import { loadEnvSync as load } from "@expressots/core"; load();`,
	])("blocks where a file has: %s", (code) => {
		const { message } = proxies(HOPS, {
			"src/late.ts": `${code}\nexport {};\n`,
		});
		expect(message).toContain("Its value reads process.env");
		expect(message).toContain("src/late.ts:1");
	});

	it("moves where files only read it", () => {
		expect(
			main(HOPS, {
				"src/late.ts": `import process from "node:process";
const { PORT } = process.env;
export const all = { ...process.env, PORT, on: typeof process, port: process.env.PORT };
export const isSet = process.env.A === "1" || !process.env["B"];
process.on("exit", () => {});
class Queue { process(_: () => void): void {} }
new Queue().process(() => {});
type Env = typeof process.env;
export type { Env };
`,
			}).replace(/\s+/g, " "),
		).toContain(moved);
	});

	it("does not mind who writes to it with a value written out", () => {
		expect(
			main(
				{ configure: "this.setTrustProxy(1);" },
				{ "src/late.ts": `process.env.HOPS = "2";\nexport {};\n` },
			),
		).toContain("trustProxy: 1 ");
	});

	const MAIN = `import { App } from "./app";
import { bootstrap, loadEnvSync } from "@expressots/core";
`;
	it.each<[string, boolean, Record<string, string>]>([
		[
			"after bootstrap()",
			false,
			{ "src/main.ts": `${MAIN}void bootstrap(App);\nloadEnvSync();\n` },
		],
		[
			"before it",
			true,
			{ "src/main.ts": `${MAIN}loadEnvSync();\nvoid bootstrap(App);\n` },
		],
		[
			"by a file main.ts imports first",
			true,
			{
				"src/env.ts": `import { loadEnvSync } from "@expressots/core";\nloadEnvSync();\n`,
				"src/main.ts": `import "./env";\n\n${MAIN.replace(", loadEnvSync", "")}void bootstrap(App);\n`,
			},
		],
	])("with .env loaded %s", (_, isMoved, files) => {
		if (isMoved)
			expect(main(HOPS, files).replace(/\s+/g, " ")).toContain(moved);
		else expect(proxies(HOPS, files).message).toContain("src/main.ts:4");
	});
});

describe("Express's own setting", () => {
	it.each([
		`(this as any).app.set("trust proxy", 1);`,
		`(this as any).app.enable("trust proxy");`,
		`if (process.env.PROXY) (this as any).app.set("trust proxy", "loopback");`,
	])("is not turned into the other: %s", (configure) => {
		const result = upgraded({ configure });
		const [finding, ...others] = blocked(result.findings);
		expect(others).toEqual([]);
		expect(finding).toMatchObject({ rule: "trust-proxy", module: "*" });
		expect(finding.message).toContain("trust proxy");
		for (const said of [
			"this.setTrustProxy(<value>)",
			"the number of proxies in front",
			"false where it is off",
			"Its true lets a client choose",
			"has a port or is no address",
			"fewer entries than there are proxies",
		])
			expect(finding.fix).toContain(said);
	});

	it("blocks a call beside it, wherever it stands", () => {
		const { message, fix } = proxies(
			{ configure: "this.setTrustProxy(1);" },
			{
				"src/own.ts": `export const own = (app: { disable(name: string): void }): void => app.disable("trust proxy");\n`,
			},
		);
		expect(message).toContain('src/own.ts:1 `app.disable("trust proxy")`');
		expect(fix).toContain("Express's setting does not count");
	});

	it("is named where another file sets it, and blocks nothing there", () => {
		const { findings } = upgraded(
			{},
			{
				"src/own.ts": `export const own = (app: { set(name: string, to: unknown): void }): void => app.set("trust proxy", 1);\n`,
			},
		);
		expect(findings).toContainEqual(
			expect.objectContaining({
				level: "changed",
				rule: "trust-proxy",
				file: "src/own.ts",
			}),
		);
		expect(blocked(findings)).toEqual([]);
	});
});

describe("a project on both", () => {
	const HEAD = `import { controller, Get, response } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
`;
	const both = (hooks: Hooks): Record<string, string> => ({
		"src/moves.ts": `${HEAD}
@controller("/moves") export class Moves { @Get("/") list() { return { a: 1 }; } }
export const MovesModule = CreateModule([Moves]);
`,
		"src/stays.ts": `${HEAD}
@controller("/stays") export class Stays {
    @Get("/") v4(@response() res: { json(value: unknown): number }) { return res.json(1); }
}
export const StaysModule = CreateModule([Stays]);
`,
		"src/app.ts": appWith("[MovesModule, StaysModule]", {
			...hooks,
			before: `import { MovesModule } from "./moves";
import { StaysModule } from "./stays";
${hooks.before ?? ""}`,
		}),
	});

	it("gives it to serve(), and v4 keeps its call", () => {
		const result = run(
			project(both({ configure: "this.setTrustProxy(1);" })),
		);
		expect(result.modules.map(({ status }) => status)).toEqual([
			"ready",
			"blocked",
		]);
		expect(text(result, "src/main.ts")).toContain(`    await serve(app, {
        port: ${PORT},
        trustProxy: 1,
        fallback: await v4.getRequestListener(),
    });`);
		const { edits } = result.changes.find(
			({ file }) => file === "src/app.ts",
		)!;
		expect(edits.map((edit) => edit.old).join("\n")).not.toContain(
			"setTrustProxy",
		);
	});

	/** After a first run: `serve()` as given, and more to move. */
	const later = (
		setting: string,
		serve: string,
		modules = "[MovesModule, StaysModule]",
		before = "",
	) =>
		run(
			project({
				...both({}),
				"expressots.config.ts": `const config = { sourceRoot: "src", entryPoint: "main", preview: "v5" };
export default config;
`,
				"src/done.ts": `import { controller, createModule, GET } from "@expressots/core/next";
@controller("/done") export class Done { @GET("/") a() { return { a: 1 }; } }
export const DoneModule = createModule([Done]);
`,
				"src/app.ts": `${appWith(modules, {
					before: `import { createApp } from "@expressots/core/next";
import { DoneModule } from "./done";
import { MovesModule } from "./moves";
import { StaysModule } from "./stays";
export const used = [MovesModule, StaysModule];
${before}`,
					configure: setting,
				}).replace(
					"export const used = [MovesModule, StaysModule];\n",
					modules.includes("Stays") ? "" : "void StaysModule;\n",
				)}
export const app = createApp([DoneModule], { prefix: "/api" });
`,
				"src/main.ts": `import { serve } from "@expressots/micro/node";
import { App, app } from "./app";

async function main(): Promise<void> {
    const v4 = new App();
    await serve(app, ${serve});
}

void main();
`,
			}),
		);
	const FALLBACK = "fallback: await v4.getRequestListener()";

	it("adds what an earlier run did not write", () => {
		expect(
			text(
				later("this.setTrustProxy(1);", `{ port: 3000, ${FALLBACK} }`),
				"src/main.ts",
			),
		).toContain(`{ port: 3000, trustProxy: 1, ${FALLBACK} }`);
	});

	it("keeps it when the class goes", () => {
		for (const serve of [
			`{ port: 3000, ${FALLBACK} }`,
			`{ port: 3000, trustProxy: 1, ${FALLBACK} }`,
		]) {
			const result = later(
				"this.setTrustProxy(1);",
				serve,
				"[MovesModule]",
			);
			// The one is Stays, which the project no longer lists.
			expect(blocked(result.findings).map(({ rule }) => rule)).toEqual([
				"unlisted-controller",
			]);
			expect(text(result, "src/main.ts")).toContain(
				"void serve(app, { port: 3000, trustProxy: 1 });",
			);
			expect(text(result, "src/app.ts")).not.toContain("setTrustProxy");
		}
	});

	it.each([
		["another number", "trustProxy: 2", "give both the same value"],
		["no trust", "trustProxy: false", "give both the same value"],
		[
			"options it cannot read",
			"trustProxy: 1, ...options",
			"take a spread away",
		],
	])("stops where serve() has %s", (_, own, fix) => {
		const result = later(
			"this.setTrustProxy(1);",
			`{ ${own}, ${FALLBACK} }`,
			undefined,
			"export const options = {};",
		);
		expect(blocked(result.findings)).toContainEqual(
			expect.objectContaining({
				rule: "trust-proxy",
				file: "src/main.ts",
				module: "*",
				fix: expect.stringContaining(fix),
			}),
		);
		expect(result.changes).toEqual([]);
	});

	it("leaves a trustProxy that only serve() has", () => {
		const result = later("", `{ trustProxy: 1, ${FALLBACK} }`);
		expect(result.findings.map(({ rule }) => rule)).not.toContain(
			"trust-proxy",
		);
		expect(text(result, "src/main.ts")).toBe("");
	});
});
