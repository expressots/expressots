/** What the application class, `main.ts` and the project's own files become. */

import * as fs from "node:fs";
import * as path from "node:path";
import { upgrade } from "../../src/upgrade/upgrade";
import { RANGE_5 } from "../../src/utils/version";
import { project, removeProjects, rules, run } from "./project";

jest.setTimeout(90_000);
afterAll(removeProjects);

const HOME = `import { controller, Get } from "@expressots/adapter-express";
@controller("/")
export class Home {
    @Get("/")
    a() {
        return { a: 1 };
    }
}
`;

const app = (
	hooks: string,
	before = "",
) => `import { AppExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { Home } from "./home";
${before}
export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([CreateModule([Home])]);
    async configureServices(): Promise<void> {
        ${hooks}
    }
}
`;

/** The files a project becomes, with the ones a test looks at. */
function become(files: Record<string, string>, remove: Array<string> = []) {
	const root = project({
		"src/home.ts": HOME,
		"src/app.ts": app(""),
		...files,
	});
	for (const name of remove) fs.rmSync(path.join(root, name));
	const { json, plan } = upgrade({ cwd: root, modules: [], without: [] });
	const blocked = json.findings.filter(({ level }) => level === "blocked");
	const texts = new Map(plan?.files.map(({ path, after }) => [path, after]));
	return {
		blocked,
		findings: json.findings,
		text: (name: string) => texts.get(name),
	};
}

const created = (text: string | undefined) =>
	text?.slice(text.indexOf("export const app")).trimEnd();

describe("app.ts", () => {
	it.each([
		[
			"no options",
			"",
			"export const app = createApp([createModule([Home])]);",
		],
		[
			"no more than v4 reads by default",
			"this.Middleware.parse();",
			"export const app = createApp([createModule([Home])], {\n    maxBodySize: 100 * 1024,\n});",
		],
		[
			"the larger of two limits",
			'this.Middleware.parse({ json: { limit: "3mb" }, urlencoded: { limit: 2048 } });',
			"export const app = createApp([createModule([Home])], {\n    maxBodySize: 3 * 1024 * 1024,\n});",
		],
		[
			"the limit of the first call, which v4 keeps",
			'this.Middleware.parse({ json: { limit: "3mb" } });\n        this.Middleware.parse({ cookies: true });',
			"export const app = createApp([createModule([Home])], {\n    maxBodySize: 3 * 1024 * 1024,\n});",
		],
		[
			"a parser only the second call adds",
			'this.Middleware.parse({ json: { limit: "3mb" }, urlencoded: false });\n        this.Middleware.parse({ json: { limit: "9mb" }, urlencoded: { limit: "4mb" } });',
			"export const app = createApp([createModule([Home])], {\n    maxBodySize: 4 * 1024 * 1024,\n});",
		],
		[
			"v5's own limit",
			'this.Middleware.parse({ json: { limit: "1mb" }, urlencoded: false });',
			"export const app = createApp([createModule([Home])]);",
		],
		[
			"a preset, with what overrides it",
			'this.Middleware.applyPreset("spa", { parse: { json: { limit: "8mb" } }, security: { headers: { xFrameOptions: "DENY" }, cors: { origin: ORIGINS, credentials: true, methods: "GET,POST" } } });',
			`export const app = createApp([createModule([Home])], {
    middleware: [secureHeaders({ xFrameOptions: "DENY" }), cors({ origin: ["https://a.example", "https://b.example"], credentials: true, methods: ["GET", "POST"] })],
    maxBodySize: 8 * 1024 * 1024,
});`,
		],
		[
			"an origin only the environment knows",
			"this.Middleware.security({ headers: false, cors: { origin: process.env.ORIGIN! } });",
			"export const app = createApp([createModule([Home])], {\n    middleware: [cors({ origin: process.env.ORIGIN! })],\n});",
		],
		["CORS turned off", 'this.Middleware.security("strict");', undefined],
	])("%s", (_name, hooks, after) => {
		const { blocked, text } = become({
			"src/app.ts": app(
				hooks,
				'export const ORIGINS = ["https://a.example", "https://b.example"];\n',
			),
		});
		if (after === undefined)
			// Its rate limit blocks; what matters is that cors() is not offered.
			return expect(JSON.stringify(blocked)).not.toMatch(/cors/i);
		expect(blocked).toEqual([]);
		expect(created(text("src/app.ts"))).toBe(after);
	});

	it("writes no CORS where v4 named no origin, installed or not, and says so", () => {
		const root = project({
			"src/home.ts": HOME,
			"src/app.ts": app('this.Middleware.security("standard");'),
		});
		fs.rmSync(path.join(root, "node_modules/cors"), { recursive: true });
		const { json, plan } = upgrade({ cwd: root, modules: [], without: [] });
		expect(
			created(
				plan?.files.find(({ path }) => path === "src/app.ts")?.after,
			),
		).toContain("middleware: [secureHeaders()],");
		expect(
			json.findings.find(({ rule }) => rule === "express-middleware")
				?.message,
		).toContain(
			"No other website can read the answers, as with @expressots/compat 5, because the code names none",
		);
	});

	it.each([
		[
			"a CORS option v5 lacks",
			"this.Middleware.security({ cors: { origin: true, preflightContinue: true } });",
		],
		[
			"a limit only running tells",
			"this.Middleware.parse({ json: { limit: process.env.LIMIT } });",
		],
	])("blocks on %s", (_name, hooks) => {
		expect(rules(become({ "src/app.ts": app(hooks) }).blocked)).toEqual([
			"blocked unknown-code",
		]);
	});

	it("blocks on a decorator, another file, and a name `app` that is taken", () => {
		const taken = become({
			"src/app.ts": app("", "export const app = 1;\n"),
		});
		expect(taken.blocked[0].message).toContain("a name `app` of its own");
		const decorated = become({
			"src/app.ts": app(
				"",
				"const mark = (_: unknown): void => undefined;",
			).replace("export class App", "@mark\nexport class App"),
		});
		expect(decorated.blocked[0].message).toContain(
			"has the decorator @mark",
		);
		const elsewhere = become({
			"src/app.ts": "export {};\n",
			"src/shop.ts": app(""),
			"src/main.ts":
				'import { bootstrap } from "@expressots/core";\nimport { App } from "./shop";\nvoid bootstrap(App);\n',
		});
		expect(elsewhere.blocked[0].message).toContain("is not in src/app.ts");
	});

	it("takes the comments of v4's lifecycle methods out with them, and leaves the others", () => {
		const { text } = become({
			"src/app.ts": app(
				'// The version.\n        this.setGlobalRoutePrefix("/v1");',
				`// The shop.

/**
 * Lifecycle order:
 *   configureServices → register middleware.
 */`,
			).replace(
				/\}\n$/,
				`    // Apart from the next one.

    /** Runs once the server listens. */
    async postServerInitialization(): Promise<void> {
        // Nothing to warm up.
    }
    // Closes nothing.
    async serverShutdown(): Promise<void> {}
}
`,
			),
			"src/main.ts": `import { bootstrap } from "@expressots/core";
import { App } from "./app";

// Mine.
/** \`bootstrap(App)\` runs \`configureServices\`. */
void bootstrap(App);
`,
		});
		const [, after] = text("src/app.ts")!.split('from "./home";\n');
		expect(after).toBe(`// The shop.

// The version.
// Apart from the next one.
export const app = createApp([createModule([Home])], {
    prefix: "/v1",
});
`);
		expect(text("src/main.ts")).toMatch(
			/"\.\/app";\n\n\/\/ Mine\.\nvoid serve\(/,
		);
	});

	it("keeps comments, CRLF, tabs, single quotes and a file without semicolons", () => {
		const text = app(
			"// why\n\t\tthis.setGlobalRoutePrefix('v1')",
			"/** Mine. */",
		)
			.replace(/"/g, "'")
			.replace(/;/g, "")
			.replace(/ {4}/g, "\t")
			.replace(
				"[CreateModule([Home])]",
				"[\n\t\t// first\n\t\tCreateModule([Home]),\n\t]",
			)
			.replace(/\n/g, "\r\n");
		const after = become({ "src/app.ts": text }).text("src/app.ts")!;
		expect(after.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
		expect(after.replace(/\r/g, ""))
			.toBe(`import { createApp, createModule } from '@expressots/core/next'
import { Home } from './home'
/** Mine. */
// why
export const app = createApp(
	[
		// first
		createModule([Home]),
	],
	{
		prefix: '/v1',
	},
)
`);
	});
});

describe("an authenticator", () => {
	const files = (list: string) => ({
		"src/app.ts": `import { AppExpress, setupAuthorizationForExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { Home } from "./home";
import { Old } from "./old";

export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([CreateModule([${list}])]);
    async configureServices(): Promise<void> {
        setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, Old);
    }
}
`,
		"src/old.ts": `import { provide } from "@expressots/core";
@provide(Old)
export class Old { async getUser(): Promise<any> { return {}; } }
`,
	});
	const own = {
		"src/token.ts": `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton()
export class Token implements Authenticator {
    authenticate() { return undefined; }
}
`,
	};

	it("denies by default, and leaves v4's out of the module and the imports", () => {
		const { text, blocked } = become({ ...files("Home, Old"), ...own });
		expect(blocked).toEqual([]);
		expect(text("src/app.ts"))
			.toBe(`import { createApp, createModule, requireAuth } from "@expressots/core/next";
import { Token } from "./token";
import { Home } from "./home";

export const app = createApp([createModule([Home])], {
    authenticate: Token,
    guards: [requireAuth()],
});
`);
		expect(text("src/home.ts")).toContain('@GET("/", { public: true })');
	});

	it("denies by default also before the project has written its own", () => {
		const { text, findings } = become(files("Home"));
		expect(text("src/app.ts")).toContain("guards: [requireAuth()],");
		expect(text("src/app.ts")).not.toContain("authenticate");
		expect(
			findings.find(({ rule }) => rule === "auth-provider")?.message,
		).toContain("the application starts without one");
	});
});

describe("main.ts", () => {
	const main = (body: string) =>
		`import { bootstrap, loadEnvSync } from "@expressots/core";\nimport { App } from "./app";\n${body}\n`;

	it("loads .env first, with the options it had", () => {
		const { text } = become({
			"src/main.ts": main(
				'const PORT = 8080;\n// The files\nloadEnvSync({ files: { staging: ".env.stage" } });\n\nawait bootstrap(App, { port: PORT /* fixed */ });',
			),
		});
		expect(text("src/main.ts"))
			.toBe(`import "./env"; // loads .env before app.ts builds the application

import { serve } from "@expressots/micro/node";
import { app } from "./app";
const PORT = 8080;
// The files

/* fixed */
await serve(app, { port: PORT });
`);
		expect(text("src/env.ts")).toBe(
			`import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// What v4's loadEnvSync() did: the last file wins, and a file wins over the
// shell, except for NODE_ENV.
const shell = process.env.NODE_ENV;
const names: Record<string, string> = { staging: ".env.stage" };
const own = names[shell ?? "development"] ?? \`.env.\${shell ?? "development"}\`;
for (const file of [".env", ".env.local", \`\${own}.local\`, own])
    if (existsSync(file))
        Object.assign(process.env, parseEnv(readFileSync(file, "utf8")));
if (shell) process.env.NODE_ENV = shell;
`,
		);
	});

	it("takes no file that is there, and blocks when both names are taken", () => {
		const taken = { "src/env.ts": "export {};\n" };
		const { text } = become(taken);
		expect(text("src/env.ts")).toBeUndefined();
		expect(text("src/load-env.ts")).toContain("parseEnv(");
		expect(text("src/main.ts")).toContain('import "./load-env";');
		const both = become({ ...taken, "src/load-env.ts": "export {};\n" });
		expect(both.blocked[0].message).toContain("are taken");
	});

	it.each([
		[
			"code that runs before the application",
			'process.env.MODE = "x";\nvoid bootstrap(App);',
		],
		[
			"options serve() does not have",
			'void bootstrap(App, { port: 1, currentEnvironment: "x" });',
		],
		[
			"options loadEnvSync() takes from a name",
			"const files = {};\nloadEnvSync({ files });\nvoid bootstrap(App);",
		],
		[
			"a declaration that calls the project",
			'import { warm } from "./warm";\nconst done = warm();\nvoid bootstrap(App);',
		],
	])("blocks on %s", (_name, body) => {
		const { blocked } = become({
			"src/main.ts": main(body),
			"src/warm.ts": "export const warm = () => 1;\n",
		});
		expect(rules(blocked)).toEqual(["blocked unknown-code"]);
		expect(blocked[0]).toMatchObject({ module: "*", file: "src/main.ts" });
	});
});

it("gives every file that names the class the value instead", () => {
	const { text, blocked } = become({
		"src/index.ts": 'export { App } from "./app";\n',
		"test/a.ts":
			'import { App } from "../src/app";\nexport const all = { App };\n',
		"test/b.ts":
			'import { App } from "../src";\nexport const f = (app = App) => app;\n',
		"test/c.ts":
			'import { App as Shop } from "../src/app";\nexport const shop = Shop;\n',
		"test/d.ts": "export const App = 1;\n",
	});
	expect(blocked).toEqual([]);
	expect(text("src/index.ts")).toBe('export { app } from "./app";\n');
	expect(text("test/a.ts")).toBe(
		'import { app } from "../src/app";\nexport const all = { App: app };\n',
	);
	expect(text("test/b.ts")).toBe(
		'import { app as application } from "../src";\nexport const f = (app = application) => app;\n',
	);
	expect(text("test/c.ts")).toBe(
		'import { app as Shop } from "../src/app";\nexport const shop = Shop;\n',
	);
	expect(text("test/d.ts")).toBeUndefined();
});

it("blocks where the class is used as a type, at its place", () => {
	const { blocked } = become({
		"test/a.ts": 'import { App } from "../src/app";\nexport let a: App;\n',
	});
	expect(blocked[0]).toMatchObject({ rule: "type-error", file: "test/a.ts" });
});

describe("the project's own files", () => {
	const PACKAGE = `{
    "name": "shop",
    "dependencies": {
        "@expressots/adapter-express": "^4.6.0",
        "@expressots/core": "^4.6.0",
        "express": "5.2.1"
    },
    "devDependencies": {
        "@types/express": "5.0.6"
    }
}
`;

	it("adds micro at core's version, and takes out what nothing imports", () => {
		const { text } = become({ "package.json": PACKAGE });
		expect(text("package.json")).toBe(`{
    "name": "shop",
    "dependencies": {
        "@expressots/core": "${RANGE_5}",
        "@expressots/micro": "${RANGE_5}"
    },
    "devDependencies": {
    }
}
`);
	});

	it("keeps what a file outside tsconfig.json still imports", () => {
		const { text } = become({
			"package.json": PACKAGE,
			"tools/serve.mjs": 'import express from "express";\nexpress();\n',
		});
		const after = JSON.parse(text("package.json")!);
		expect(after.dependencies).toEqual({
			"@expressots/core": RANGE_5,
			"@expressots/micro": RANGE_5,
			express: "5.2.1",
		});
		expect(after.devDependencies).toEqual({ "@types/express": "5.0.6" });
	});

	it("adds preview to the config, after a comment of the last entry", () => {
		const config = (tail: string) => `const config = {
    entryPoint: "main",
    sourceRoot: "src"${tail}
};
export default config;
`;
		const after = (tail: string) =>
			become({ "expressots.config.ts": config(tail) }).text(
				"expressots.config.ts",
			);
		expect(after(", // here")).toBe(
			config(', // here\n    preview: "v5",'),
		);
		expect(after("")).toBe(config(',\n    preview: "v5"'));
		// A line of slashes once took a regular expression longer than anyone waits.
		const line = `\n    ${"/".repeat(200)}\n    ${"/**/".repeat(50)}`;
		expect(after(line)).toBe(config(`,\n    preview: "v5"${line}`));
		expect(after(`${line},`)).toBe(config(`${line},\n    preview: "v5",`));
	});

	it("blocks where the config is no object", () => {
		const { blocked } = become({
			"expressots.config.ts": "export default JSON.parse('{}');\n",
		});
		expect(blocked).toMatchObject([
			{ rule: "unknown-code", file: "expressots.config.ts" },
		]);
	});

	it("does without a package.json", () => {
		const { blocked, text } = become({}, ["package.json"]);
		expect(blocked).toEqual([]);
		expect(text("src/app.ts")).toBeDefined();
	});
});

it("cleans up after v4's authenticator once it is deleted", () => {
	const root = project({
		"package.json":
			'{\n  "dependencies": {\n    "@expressots/adapter-express": "4.6.0",\n    "@expressots/core": "4.6.0"\n  }\n}\n',
		"expressots.config.ts":
			'export default { sourceRoot: "src", entryPoint: "main", preview: "v5" };\n',
		"src/main.ts": "export {};\n",
		"src/app.ts": `import { controller, createApp, createModule, GET } from "@expressots/core/next";
@controller("/") class Home { @GET("/") a() { return { a: 1 }; } }
export const app = createApp([createModule([Home])]);
`,
	});
	const { changes, next } = run(root);
	expect(changes.map(({ file }) => file)).toEqual([
		"package.json",
		"src/app.ts",
		"tsconfig.json",
	]);
	expect(next).toEqual(["expressots upgrade --write"]);
});
