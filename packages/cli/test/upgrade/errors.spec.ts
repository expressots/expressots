/** What stops the command: exit status 2, with a fix; and what it loads. */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { formatReport } from "../../src/upgrade/report";
import { upgrade } from "../../src/upgrade/upgrade";
import { UpgradeError } from "../../src/upgrade/upgrade-error";
import { RANGE_5 } from "../../src/utils/version";
import { appWith, CLI, fixture, project, removeProjects, run } from "./project";
import { LIMIT, TEST_LIMIT } from "./running";

jest.setTimeout(TEST_LIMIT);
afterAll(removeProjects);

const failure = (cwd: string, options?: Parameters<typeof run>[1]) => {
	try {
		run(cwd, options);
	} catch (error) {
		if (error instanceof UpgradeError)
			return { message: error.message, fix: error.fix };
		throw error;
	}
	throw new Error("It ran.");
};

/** Put a package of our own in place of a linked one. */
const replace = (root: string, name: string, files: Record<string, string>) => {
	const at = path.join(root, "node_modules", name);
	fs.unlinkSync(at);
	fs.mkdirSync(at);
	for (const [file, text] of Object.entries(files))
		fs.writeFileSync(path.join(at, file), text);
};

it("needs an ExpressoTS project", () => {
	expect(failure(os.tmpdir()).message).toContain("No expressots.config.ts");
});

it("needs a core with the v5 API", () => {
	const root = fixture("preset");
	replace(root, "@expressots/core", {
		"package.json": `{ "name": "@expressots/core", "version": "4.5.2", "exports": { ".": "./index.js" } }`,
	});
	expect(failure(root)).toEqual({
		message:
			"@expressots/core 4.5.2 does not have the v5 API; it comes with 4.6.",
		fix: `Set "@expressots/core": "npm:@expressots/compat@${RANGE_5}" in package.json, "@expressots/adapter-express" and "@expressots/shared" to "${RANGE_5}", and install (with npm: npm install "@expressots/core@npm:@expressots/compat@${RANGE_5}").`,
	});
	fs.rmSync(path.join(root, "node_modules/@expressots/core"), {
		recursive: true,
	});
	expect(failure(root).fix).toContain("npm install");
});

it("names core in the install where npm keeps the other package", () => {
	const root = fixture("preset");
	const asked = `npm:@expressots/compat@${RANGE_5}`;
	fs.writeFileSync(
		path.join(root, "package.json"),
		JSON.stringify({ dependencies: { "@expressots/core": asked } }),
	);
	replace(root, "@expressots/core", {
		"package.json": `{ "name": "@expressots/core", "version": "5.0.0", "exports": { "./next": "./index.js" } }`,
	});
	const { message, fix } = failure(root);
	expect(message).toContain("@expressots/core 5.0.0 is installed.");
	expect(fix).toContain(
		`(with npm: npm install "@expressots/core@${asked}"), then run upgrade again.`,
	);
});

it("uses its own TypeScript where the project's has no compiler API", () => {
	const root = fixture("preset");
	const before = run(root);
	replace(root, "typescript", {
		"package.json": `{ "name": "typescript", "version": "7.1.2", "main": "index.js" }`,
		"index.js": `exports.version = "7.1.2";`,
	});
	expect(run(root).modules).toEqual(before.modules);
});

it("uses its own TypeScript where the project has none", () => {
	const root = fixture("preset");
	fs.unlinkSync(path.join(root, "node_modules/typescript"));
	expect(run(root).modules).toHaveLength(1);
});

it("needs an application, and modules it has", () => {
	expect(
		failure(project({ "src/main.ts": "export const a = 1;\n" })).message,
	).toContain("No class here extends AppExpress");
	expect(failure(fixture("shop"), { modules: ["UsersModule"] })).toEqual({
		message: "This application has no module UsersModule.",
		fix: "Name one of: UserModule, OrderModule, FileModule, WelcomeModule.",
	});
});

it("needs the types of ExpressoTS's own packages", () => {
	const root = fixture("shop");
	const file = path.join(root, "tsconfig.json");
	const tsconfig = JSON.parse(fs.readFileSync(file, "utf8"));
	delete tsconfig.compilerOptions.paths;
	fs.writeFileSync(file, JSON.stringify(tsconfig));
	// Linked from a checkout that is not built: the package without its lib.
	const manifest = `{ "name": "x", "version": "4.6.0", "main": "./lib/index.js", "exports": { ".": "./lib/index.js", "./next": "./lib/next.js" } }`;
	for (const name of ["@expressots/core", "@expressots/adapter-express"])
		replace(root, name, { "package.json": manifest });
	const { message, fix } = failure(root);
	expect(message).toMatch(
		/^src\/\S+:\d+ imports "@expressots\/\S+", and its types are not there/,
	);
	expect(fix).toContain("npm install");
	expect(fix).toContain("build it there");
});

it("names the import that hides the application", () => {
	const root = fixture("shop");
	fs.unlinkSync(path.join(root, "src/app.ts"));
	expect(failure(root)).toEqual({
		message:
			'No class here extends AppExpress, but src/main.ts:2 imports "./app", which is not there.',
		fix: "Install the project's packages, or restore the file. Then run upgrade again.",
	});
});

it("blocks while an import has no type, but not on plain JavaScript", () => {
	const root = fixture("preset", {
		"src/uses.ts": `import { readFileSync } from "node:fs";
import plain from "plain";
import { Pool } from "pg";
import "./styles.css";
export * from "./generated";
export const all = [readFileSync, plain, Pool];
`,
	});
	const at = path.join(root, "node_modules/plain");
	fs.mkdirSync(at);
	fs.writeFileSync(path.join(at, "package.json"), `{ "name": "plain" }`);
	fs.writeFileSync(path.join(at, "index.js"), "module.exports = 1;");
	const { ok, findings, modules } = run(root);
	expect(ok).toBe(false);
	expect(modules.map(({ status }) => status)).toEqual(["blocked"]);
	expect(
		findings
			.filter(({ rule }) => rule === "unresolved-import")
			.map(({ level, module, line, fix }) => [level, module, line, fix]),
	).toEqual([
		[
			"blocked",
			"*",
			3,
			"Install the project's packages (npm install). Then run upgrade again.",
		],
		[
			"blocked",
			"*",
			5,
			"Restore the file, or generate it if a tool writes it. Then run upgrade again.",
		],
	]);
});

it("says where the application is no TypeScript, and not that all is done", () => {
	const root = project({
		"src/done.ts": `import { createModule } from "@expressots/core/next";
export const DoneModule = createModule([]);
`,
		"src/app.ts": `${appWith("[]").replace("configContainer([])", "configContainer([)")}`,
	});
	expect(() => run(root)).toThrow(
		expect.objectContaining({
			message: expect.stringMatching(
				/^src\/app\.ts:5 is not valid TypeScript, .*TS1/,
			),
			fix: expect.stringContaining("compiles"),
		}),
	);
});

it("does not say that all is done where it cannot find v4's modules", () => {
	const root = project({
		"src/done.ts": `import { createModule } from "@expressots/core/next";
export const DoneModule = createModule([]);
`,
		"src/app.ts": appWith("[]").replace(/ = this\.configContainer.*/, ";"),
	});
	const report = upgrade({ cwd: root, modules: [], without: [] });
	expect(report.json.ok).toBe(false);
	expect(formatReport(report)[0]).toMatch(/^Nothing was changed: no module/);
});

it("refuses where it finds no module, and says where it looked", () => {
	const root = project({ "src/app.ts": appWith("[]") });
	const { message, fix } = failure(root);
	expect(message).toBe(
		"upgrade found no module: configContainer() of App, src/app.ts:4, lists none, and no createModule() of v5 is in src/ (2 files).",
	);
	expect(fix).toContain("this.configContainer([UserModule, …])");
	expect(failure(root, { modules: ["UserModule"] }).message).toBe(message);
});

it("finds a syntax error outside sourceRoot, where nothing is in it", () => {
	const root = project({
		"test/app.ts": appWith("[]").replace("export class", "export clas"),
	});
	fs.writeFileSync(path.join(root, "src/main.ts"), "export const a = 1;\n");
	expect(failure(root).message).toMatch(
		/^test\/app\.ts:4 is not valid TypeScript, /,
	);
	fs.unlinkSync(path.join(root, "test/app.ts"));
	expect(failure(root).message).toContain("It looked in src/ (1 file).");
});

it("needs a config and a package.json it can read, and names the line", () => {
	const root = fixture("preset");
	const manifest = path.join(root, "package.json");
	const good = fs.readFileSync(manifest, "utf8");
	fs.writeFileSync(manifest, '{\n  "name": \n');
	expect(failure(root).message).toMatch(/^package\.json:\d cannot be read: /);
	fs.writeFileSync(manifest, good);
	fs.writeFileSync(
		path.join(root, "expressots.config.ts"),
		'export default {\n  sourceRoot "src",\n};\n',
	);
	expect(failure(root).message).toMatch(
		/^expressots\.config\.ts:2 cannot be read: /,
	);
});

it("needs a tsconfig.json it can read", () => {
	const root = fixture("preset");
	fs.writeFileSync(path.join(root, "tsconfig.json"), "{ nope");
	expect(failure(root).message).toContain("tsconfig.json:1 cannot be read");
	fs.unlinkSync(path.join(root, "tsconfig.json"));
	expect(failure(root).message).toContain("has no tsconfig.json");
});

it("exits 2, as one JSON object or as text with its fix", () => {
	const root = fixture("shop");
	const cli = (...args: Array<string>) =>
		spawnSync(process.execPath, [CLI, "upgrade", "Nope", ...args], {
			cwd: root,
			encoding: "utf8",
			timeout: LIMIT,
		});
	const json = cli("--json");
	expect(json.status).toBe(2);
	expect(JSON.parse(json.stdout)).toEqual({
		ok: false,
		error: {
			name: "UpgradeError",
			message: "This application has no module Nope.",
			fix: "Name one of: UserModule, OrderModule, FileModule, WelcomeModule.",
		},
	});
	const text = cli();
	expect(text.status).toBe(2);
	expect(text.stdout).toBe("");
	expect(text.stderr).toContain("\n  Fix: Name one of: UserModule");
});

it("runs none of the project's code", () => {
	const root = fixture("preset", {
		"expressots.config.ts": `throw new Error("the config ran");\nexport default { entryPoint: "main", sourceRoot: "src" };\n`,
	});
	expect(run(root).modules).toHaveLength(1);
});

it("leaves the compiler and its own code out of every other command", () => {
	const script = `process.argv.push("--version"); process.on("exit", () => {
		const loaded = Object.keys(require.cache).map((file) => file.replace(/\\\\/g, "/"));
		process.stderr.write(JSON.stringify(loaded.filter((file) => /\\/typescript\\/|\\/upgrade\\//.test(file)).map((file) => file.split("/").pop())));
	}); require(${JSON.stringify(CLI)});`;
	const result = spawnSync(process.execPath, ["-e", script, "cli"], {
		encoding: "utf8",
		timeout: LIMIT,
	});
	expect(JSON.parse(result.stderr)).toEqual([
		"index.js",
		"cli.js",
		"upgrade-error.js",
	]);
});

it("takes --without more than once, as its findings name one at a time", () => {
	const root = fixture("preset");
	const { status, stderr, stdout } = spawnSync(
		process.execPath,
		[
			CLI,
			"upgrade",
			"--json",
			"--without",
			"rateLimit",
			"--without",
			"rate-limit",
		],
		{ cwd: root, encoding: "utf8", timeout: LIMIT },
	);
	expect(stderr).not.toContain("error of its own");
	expect(status).not.toBe(2);
	expect(JSON.parse(stdout).findings).toBeInstanceOf(Array);
});
