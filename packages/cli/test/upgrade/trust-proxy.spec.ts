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
			"a list of the environment",
			`process.env.PROXIES!.split(",").map((one) => one.trim())`,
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

	it("keeps the space before a spread of a list on several lines", () => {
		expect(
			main({
				before: `export const MORE = ["fd00::/8"];`,
				configure: `this.setTrustProxy([
            "10.0.0.0/8",
            ...MORE,
        ]);`,
			}),
		).toContain(`trustProxy: ["10.0.0.0/8", ...MORE]`);
	});

	it("keeps the last call v4 runs, whatever stands first in the class", () => {
		const both = {
			global: "this.setTrustProxy(1);\nthis.setTrustProxy(2);",
			configure: "",
		};
		expect(main(both)).toContain("trustProxy: 2 ");
		expect(
			main({ ...both, configure: "this.setTrustProxy(3);" }),
		).toContain("trustProxy: 3 ");
		// configureServices() runs last, and here it stands first.
		const swapped = appWith("[CreateModule([Home])]", {
			before: `import { Home } from "./home";`,
			configure: "this.setTrustProxy(3);",
		}).replace(
			/( {4}globalConfiguration\(\): void \{)([^}]*\n {4}\}\n)([^]*)\}\n$/,
			"$3$1 this.setTrustProxy(1);$2}\n",
		);
		expect(swapped.indexOf("setTrustProxy(3)")).toBeLessThan(
			swapped.indexOf("setTrustProxy(1)"),
		);
		expect(main({}, { "src/app.ts": swapped })).toContain("trustProxy: 3 ");
	});

	it("does not take a call v4 never comes to", () => {
		expect(
			main({
				global: "this.setTrustProxy(1);\nreturn;\nthis.setTrustProxy(9);",
			}),
		).toContain("trustProxy: 1 ");
	});
});

describe("names of the value", () => {
	const CONFIG = {
		"src/config.ts": `export const PROXIES = Number(process.env.PROXIES ?? 0);
export const HTTP_PORT = 8080;
`,
	};

	it("imports a const of another file, and app.ts no longer does", () => {
		const result = upgraded(
			{
				before: `import { PROXIES } from "./config";`,
				global: "this.setTrustProxy(PROXIES);",
			},
			CONFIG,
		);
		expect(blocked(result.findings)).toEqual([]);
		expect(text(result, "src/main.ts")).toContain("trustProxy: PROXIES,");
		expect(text(result, "src/main.ts")).toContain(
			`import { PROXIES } from "./config";`,
		);
		expect(text(result, "src/app.ts")).not.toContain("PROXIES");
	});

	it("imports it beside what main.ts has of that file, under the name app.ts gives it", () => {
		const written = main(
			{
				before: `import { PROXIES as HOPS } from "./config";`,
				global: "this.setTrustProxy(HOPS);",
			},
			{
				...CONFIG,
				"src/main.ts": `import { bootstrap } from "@expressots/core";
import { App } from "./app";
import { HTTP_PORT } from "./config";

void bootstrap(App, { port: HTTP_PORT });
`,
			},
		);
		expect(written).toContain(
			`import { HTTP_PORT, PROXIES as HOPS } from "./config";`,
		);
		expect(written).toContain(
			"serve(app, { port: HTTP_PORT, trustProxy: HOPS })",
		);
	});

	it("uses the name main.ts has for it already", () => {
		expect(
			main(
				{
					before: `import { PROXIES } from "./config";`,
					global: "this.setTrustProxy(PROXIES);",
				},
				{
					...CONFIG,
					"src/main.ts":
						`import { bootstrap } from "@expressots/core";
import { App } from "./app";
import { PROXIES as BEHIND } from "./config";

console.log;
void bootstrap(App, { port: 3000 + BEHIND });
`.replace("console.log;\n", ""),
				},
			),
		).toContain("serve(app, { port: 3000 + BEHIND, trustProxy: BEHIND })");
	});

	it("imports an exported const of app.ts beside the application", () => {
		const result = upgraded({
			before: `export const PROXIES = Number(process.env.PROXIES ?? 0);`,
			global: "this.setTrustProxy(PROXIES);",
		});
		expect(blocked(result.findings)).toEqual([]);
		expect(text(result, "src/main.ts")).toContain(
			`import { app, PROXIES } from "./app";`,
		);
	});

	it.each([
		["2", "2"],
		[`["10.0.0.0/8"]`, `["10.0.0.0/8"]`],
	])("writes out what app.ts keeps to itself: %s", (value, written) => {
		const result = upgraded({
			before: `const PROXIES = ${value};`,
			global: "this.setTrustProxy(PROXIES);",
		});
		expect(blocked(result.findings)).toEqual([]);
		expect(text(result, "src/main.ts")).toContain(`trustProxy: ${written}`);
		expect(text(result, "src/app.ts")).not.toContain("PROXIES");
	});

	it.each<[string, Hooks, string, ...Array<Record<string, string>>]>([
		[
			"a const app.ts does not export",
			{ before: "const PROXIES = Number(process.env.PROXIES);" },
			"Write export const PROXIES in src/app.ts.",
		],
		[
			"a list something else may change",
			{
				before: `const PROXIES = ["10.0.0.1"];\nPROXIES.push("10.0.0.2");`,
			},
			"Write export const PROXIES in src/app.ts.",
		],
		[
			"a variable",
			{ before: "export let PROXIES = 1;" },
			"a const that a file exports",
		],
		[
			"a const of the hook",
			{ global: "const PROXIES = Number(process.env.PROXIES);" },
			"Write the value in the call",
		],
		[
			"a name main.ts uses for something else",
			{ before: `import { PROXIES } from "./config";` },
			"Give the const PROXIES of src/config.ts another name.",
			{
				...CONFIG,
				"src/main.ts": `import { bootstrap } from "@expressots/core";
import { App } from "./app";
const PROXIES = 3000;
void bootstrap(App, { port: PROXIES });
`,
			},
		],
	])("stops at %s", (_, { global = "", ...hooks }, fix, ...[files]) => {
		const { findings } = upgraded(
			{ ...hooks, global: `${global}\nthis.setTrustProxy(PROXIES);` },
			files,
		);
		// One finding: the const of the hook has no other advice of its own.
		expect(blocked(findings)).toEqual([
			expect.objectContaining({
				rule: "trust-proxy",
				module: "*",
				message: expect.stringContaining(
					"this.setTrustProxy(PROXIES) into serve(app, { trustProxy: … }) in src/main.ts",
				),
				fix: expect.stringContaining(fix),
			}),
		]);
	});
});

/** The one finding on proxies, which offers no value: that is for whoever knows what decides. */
function proxies(hooks: Hooks, files: Record<string, string> = {}): Finding {
	const result = upgraded(hooks, files);
	const found = result.findings.filter(({ rule }) => rule === "trust-proxy");
	expect(found).toHaveLength(1);
	expect(found[0]).toMatchObject({ level: "blocked", module: "*" });
	expect(found[0].message).toContain("setTrustProxy()");
	expect(found[0].message).toContain(
		"without it v5 would count every client",
	);
	expect(found[0].fix).toContain("this.setTrustProxy(<one expression>)");
	expect(found[0].fix).toContain("that of the last call that runs");
	expect(result.changes).toEqual([]);
	return found[0];
}
const DIRECT = "if (process.env.DIRECT) this.setTrustProxy(false);";
const CDN = "if (process.env.CDN) this.setTrustProxy(2);";

describe("calls that cannot move are named in one finding", () => {
	it.each<[string, Hooks, string, string[]]>([
		[
			"behind an if",
			{ configure: "if (process.env.PROXY) this.setTrustProxy(1);" },
			"this call by one single statement in configureServices()",
			["`process.env.PROXY`"],
		],
		[
			"behind an if that changes an earlier one",
			{ global: "this.setTrustProxy(1);", configure: CDN },
			"all these calls by one single statement in configureServices()",
			["`this.setTrustProxy(1);`", `\`${CDN}\``, "`process.env.CDN`"],
		],
		[
			"behind two ifs that do not know of each other",
			{ global: `this.setTrustProxy(1);\n${DIRECT}\n${CDN}` },
			"all these calls by one single statement in globalConfiguration()",
			[
				"`this.setTrustProxy(1);`",
				`\`${DIRECT}\``,
				`\`${CDN}\``,
				"What decides: `process.env.DIRECT`, `process.env.CDN`.",
			],
		],
		[
			"behind an if, before a plain one that wins",
			{ global: DIRECT, configure: "this.setTrustProxy(1);" },
			"all these calls by one single statement in configureServices()",
			[`\`${DIRECT}\``, "`this.setTrustProxy(1);`"],
		],
		[
			"in both arms",
			{
				global: "if (process.env.CDN) this.setTrustProxy(2); else this.setTrustProxy(1);",
			},
			"in globalConfiguration()",
			["`process.env.CDN`"],
		],
		[
			"in a loop",
			{ global: "for (const one of [1, 2]) this.setTrustProxy(one);" },
			"in globalConfiguration()",
			["`[1, 2]`"],
		],
		[
			"with &&",
			{ global: "process.env.PROXY && this.setTrustProxy(1);" },
			"in globalConfiguration()",
			["`process.env.PROXY`"],
		],
		[
			"by a method",
			{
				global: "this.proxies();",
				members:
					"private proxies(): void { if (process.env.PROXY) this.setTrustProxy(1); }",
			},
			"in globalConfiguration()",
			[
				"`this.proxies();` (which gets to src/app.ts:",
				"`process.env.PROXY`",
			],
		],
		[
			"by a function that is given the application",
			{
				before: "const proxies = (app: App): void => app.setTrustProxy(1);",
				configure: "proxies(this);",
			},
			"in configureServices()",
			["`proxies(this);` (which gets to src/app.ts:"],
		],
		[
			"once v4 listens",
			{
				members:
					"async postServerInitialization(): Promise<void> { if (process.env.DIRECT) return; this.setTrustProxy(1); }",
			},
			"in configureServices()",
			[
				"(in postServerInitialization(), after the start)",
				"`if (process.env.DIRECT) return;`",
			],
		],
		[
			"by a method that only another file can call",
			{ members: "proxies(): void { this.setTrustProxy(1); }" },
			"in configureServices()",
			["`this.setTrustProxy(1)` (in a method that no hook calls)"],
		],
		[
			"in a field",
			{ members: "private proxied = this.setTrustProxy(1);" },
			"in configureServices()",
			[],
		],
	])("%s", (_name, hooks, place, named) => {
		const { message, fix } = proxies(hooks);
		expect(fix).toContain(place);
		for (const one of named) expect(message).toContain(one);
		// No value is offered: it may be wrong.
		expect(fix).not.toMatch(/setTrustProxy\((?!<|\))/);
		expect(fix).not.toContain("trustProxy:");
	});

	it("knows a call by its name in brackets", () => {
		expect(main({ global: `this["setTrustProxy"](1);` })).toContain(
			"trustProxy: 1 ",
		);
	});

	it.each<[string, string, string]>([
		["whether", "if (process.env.DIRECT) return;", "1"],
		["whether", "if (!process.env.HOST) { throw new Error(); }", "1"],
		[
			"with what",
			`process.env.HOPS = process.env.DIRECT ? "0" : "1";`,
			"Number(process.env.HOPS)",
		],
		["with what", "connect();", "Number(process.env.HOPS)"],
	])("after a line that decides %s it runs: %s", (_name, line, value) => {
		const hooks = {
			before: "const connect = (): void => {};",
			global: `${line}\nthis.setTrustProxy(${value});`,
		};
		const { message, fix } = proxies(hooks);
		expect(message).toContain(`\`${line}\``);
		expect(fix).toMatch(
			/in globalConfiguration\(\), above src\/app\.ts:\d+:/,
		);
		const other = blocked(upgraded(hooks).findings).filter(
			({ rule }) => rule !== "trust-proxy",
		);
		expect(other).toHaveLength(1);
		expect(other[0].fix).toMatch(
			/^This line can decide .* do the step of trust-proxy first/,
		);
	});

	it("says so of a line of an earlier hook, and puts the statement above it", () => {
		const { fix } = proxies({
			global: `process.env.HOPS = "2";`,
			configure: "this.setTrustProxy(Number(process.env.HOPS));",
		});
		expect(fix).toContain("in globalConfiguration(), above src/app.ts:");
	});

	it("leaves the step of a line that decides nothing as it is", () => {
		const { findings } = upgraded({
			before: "const connect = (): void => {};",
			global: "connect();\nthis.setTrustProxy(1);",
		});
		expect(blocked(findings)).toEqual([
			expect.objectContaining({
				rule: "app-hook",
				fix: expect.stringMatching(/^Move it to bootstrap\(\)/),
			}),
		]);
	});

	it("names the setting in the step of a line that changes what it read", () => {
		const { findings } = upgraded({
			global: "this.setTrustProxy(Number(process.env.HOPS));",
			configure: `process.env.HOPS = "2";`,
		});
		expect(blocked(findings)).toEqual([
			expect.objectContaining({
				rule: "app-hook",
				fix: expect.stringMatching(
					/^This line can change what the call at src\/app\.ts:\d+ reads/,
				),
			}),
		]);
	});

	it("does not drop code whose result only a call that never runs uses", () => {
		const { findings } = upgraded({
			before: "const open = (): number => 1;",
			global: "const x = open();\nreturn;\nthis.setTrustProxy(x);",
		});
		expect(blocked(findings)).toEqual([
			expect.objectContaining({
				rule: "app-hook",
				message: expect.stringContaining("const x = open();"),
			}),
		]);
	});

	it.each([
		["code of the project", "proxies()", "proxies() may not mean the same"],
		["the application itself", "this.hops()", "this.hops() may not"],
		["what waits", "await Promise.resolve(1)", "may not mean the same"],
		["what v4 refuses", "true as never", "v4 refuses the value true"],
		["a name for a range", `["loopback", -1] as never`, "v4 refuses"],
	])("with a value of %s", (_, value, message) => {
		const { findings } = upgraded({
			before: "export function proxies(): number { return 1; }",
			members: "private hops(): number { return 1; }",
			configure: `this.setTrustProxy(${value});`,
		});
		expect(blocked(findings)).toEqual([
			expect.objectContaining({
				rule: "trust-proxy",
				message: expect.stringContaining(message),
				fix: expect.stringContaining("this.setTrustProxy("),
			}),
		]);
	});

	it("names the middleware beside it too, and a call outside the class", () => {
		const { findings } = upgraded(
			{
				before: `const audit = (_a: unknown, _b: unknown, next: () => void) => next();`,
				configure:
					"if (process.env.PROXY) { this.setTrustProxy(1); this.Middleware.add(audit); }",
			},
			{
				"src/late.ts": `import type { App } from "./app";
export const late = (app: App): void => app.setTrustProxy(2);
`,
			},
		);
		expect(blocked(findings).map(({ rule, file }) => [rule, file])).toEqual(
			expect.arrayContaining([
				["express-middleware", "src/app.ts"],
				["trust-proxy", "src/app.ts"],
			]),
		);
		const own = findings.filter(({ rule }) => rule === "trust-proxy");
		expect(own).toHaveLength(1);
		expect(own[0].message).toContain(
			"src/late.ts:2 `app.setTrustProxy(2)` (outside App)",
		);
	});

	it("leaves a method of that name of another class alone", () => {
		const result = upgraded(
			{},
			{
				"src/gateway.ts": `export class Gateway { setTrustProxy(_to: number): void {} }
new Gateway().setTrustProxy(1);
`,
			},
		);
		expect(blocked(result.findings)).toEqual([]);
		expect(text(result, "src/main.ts")).not.toContain("trustProxy");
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
		expect(finding.message).toContain(`Express's own "trust proxy"`);
		for (const said of [
			"this.setTrustProxy(<one expression>)",
			"the number of proxies in front, as 1",
			"has a port or is no address",
			"fewer entries than there are proxies",
		])
			expect(finding.fix).toContain(said);
		// A provider has no Express application.
		expect(finding.fix).not.toContain("bootstrap()");
		expect(finding.fix.includes("Express's true lets a client")).toBe(
			configure.includes("enable"),
		);
	});

	it.each([`disable("trust proxy")`, `set("trust proxy", false)`])(
		"is false, and not 1, where it is off: %s",
		(call) => {
			const { fix } = proxies({
				configure: `(this as any).app.${call};`,
			});
			expect(fix).toContain("this.setTrustProxy(false)");
			expect(fix).not.toContain("as 1");
		},
	);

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

	it("imports a const of app.ts beside both", () => {
		const result = run(
			project(
				both({
					before: "export const PROXIES = Number(process.env.PROXIES ?? 0);",
					configure: "this.setTrustProxy(PROXIES);",
				}),
			),
		);
		const written = text(result, "src/main.ts");
		expect(written).toMatch(
			/import \{ App, (app, PROXIES|PROXIES, app) \}/,
		);
		expect(written).toContain("trustProxy: PROXIES,");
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
		["another number", "trustProxy: 2", "Give both the same value"],
		["no trust", "trustProxy: false", "Give both the same value"],
		["options it cannot read", "...options", "trustProxy: 1."],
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
