/**
 * The two ways a v4 project loads `.env`: `loadEnvSync()` in `main.ts`, below
 * the imports, and `import "./env"` above them, as the starters have it. Both
 * go to v5, and run before and after.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as ts from "typescript";
import {
	appWith,
	project,
	removeProjects,
	rules,
	run,
	TEMPLATES,
} from "./project";
import { answers, build, cli, committed } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(670_000);
afterAll(removeProjects);

const starter = (file: string): string =>
	fs.readFileSync(path.join(TEMPLATES, "application/src", file), "utf8");
const FILES = {
	"package.json": `{ "name": "forms", "private": true, "dependencies": { "zod": "^4.0.0" } }\n`,
	".env": "JWT_SECRET=from-dotenv\n",
	"src/app.ts": appWith("[CreateModule([Home, Keys])]", {
		before: 'import { Home, Keys } from "./home";',
	}),
	"src/home.ts": `import { controller, Get } from "@expressots/adapter-express";
import { inject, provideSingleton } from "@expressots/core";

const SECRET = process.env.JWT_SECRET;

@provideSingleton(Keys)
export class Keys {
    readonly secret = process.env.JWT_SECRET;
}

@controller("/home")
export class Home {
    constructor(@inject(Keys) private readonly keys: Keys) {}
    @Get("/")
    get() {
        return { onLoad: String(SECRET), inProvider: String(this.keys.secret) };
    }
}
`,
};
const NEW = {
	"src/main.ts": starter("main.ts"),
	"src/env.ts": starter("env.ts"),
};

it.each<[string, Record<string, string>, string, Array<string>]>([
	["below the imports", {}, "undefined", ["env-order"]],
	["in the starters' src/env.ts", NEW, "from-dotenv", []],
])(
	"takes a project to v5 that loads .env %s",
	async (_name, form, onLoad, named) => {
		const root = committed({ ...FILES, ...form });
		const ask = async () => {
			expect(build(root)).toEqual([]);
			const [{ body }] = await answers(root, [{ path: "/api/home" }]);
			return body;
		};
		const read = (file: string) =>
			fs.readFileSync(path.join(root, file), "utf8");
		expect(await ask()).toEqual({ onLoad, inProvider: "from-dotenv" });

		const { json, status } = cli(root, "--write");
		expect(json.error).toBeUndefined();
		expect(status).toBe(0);
		expect(
			json.findings
				.filter(({ rule }) => rule === "env-order")
				.map(({ rule }) => rule),
		).toEqual(named);
		expect(read("src/main.ts")).toMatch(/^import "\.\/env";.*\n\nimport /);
		expect(read("src/main.ts").match(/\.\/env"/g)).toHaveLength(1);
		// v5 has no loadEnvSync(): Node reads the same files.
		expect(read("src/env.ts")).toContain("parseEnv(");
		expect(read("src/env.ts")).not.toContain("@expressots/core");
		expect(fs.existsSync(path.join(root, "src/load-env.ts"))).toBe(false);
		expect(await ask()).toEqual({
			onLoad: "from-dotenv",
			inProvider: "from-dotenv",
		});
		expect(sorted(read("src/main.ts"))).toMatch(/^import "\.\/env";/);
	},
);

/** What VS Code's "Organize Imports" makes of a file. */
function sorted(text: string): string {
	const name = "/main.ts";
	const service = ts.createLanguageService({
		getScriptFileNames: () => [name],
		getScriptVersion: () => "1",
		getScriptSnapshot: (file) =>
			file === name ? ts.ScriptSnapshot.fromString(text) : undefined,
		getCurrentDirectory: () => "/",
		getCompilationSettings: () => ({}),
		getDefaultLibFileName: () => "/lib.d.ts",
		fileExists: (file) => file === name,
		readFile: () => undefined,
	});
	const [changes] = service.organizeImports(
		{ type: "file", fileName: name },
		{},
		{},
	);
	return [...(changes?.textChanges ?? [])]
		.reverse()
		.reduce(
			(all, { span, newText }) =>
				all.slice(0, span.start) +
				newText +
				all.slice(span.start + span.length),
			text,
		);
}

it.each(["application", "application-with-events"])(
	"keeps src/env.ts first in templates/%s when an editor sorts the imports",
	(name) => {
		const main = fs.readFileSync(
			path.join(TEMPLATES, name, "src/main.ts"),
			"utf8",
		);
		expect(sorted(main)).toMatch(/^import "\.\/env";/);
	},
);

it("blocks where .env is imported after app.ts, which v5 builds on import", () => {
	const main = (first: string, second: string) =>
		project({
			...FILES,
			...NEW,
			"src/main.ts": `${first}\n\nimport { bootstrap } from "@expressots/core";\n${second}\nvoid bootstrap(App);\n`,
		});
	const app = 'import { App } from "./app";';
	const env = 'import "./env";';
	const blocked = (root: string) =>
		run(root).findings.filter(({ level }) => level === "blocked");
	const [late, ...more] = blocked(main("", `${app}\n${env}`));
	expect(more).toEqual([]);
	expect(rules([late])).toEqual(["blocked unknown-code"]);
	expect(late.fix).toContain("Make it the first import of src/main.ts");
	expect(blocked(main(env, app))).toEqual([]);
	expect(blocked(main("", `${app}\nimport "reflect-metadata";`))).toEqual([]);
});
