/** What stops the command: exit status 2, with a fix; and what it loads. */

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { UpgradeError } from "../../src/upgrade/upgrade-error";
import { CLI, fixture, project, removeProjects, run } from "./project";

jest.setTimeout(60_000);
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
		fix: "Update @expressots/core and @expressots/adapter-express to 4.6 or later.",
	});
	fs.rmSync(path.join(root, "node_modules/@expressots/core"), {
		recursive: true,
	});
	expect(failure(root).fix).toContain("npm install");
});

it("needs a TypeScript with a compiler API", () => {
	const root = fixture("preset");
	replace(root, "typescript", {
		"package.json": `{ "name": "typescript", "version": "7.1.2", "main": "index.js" }`,
		"index.js": `exports.version = "7.1.2";`,
	});
	expect(failure(root)).toEqual({
		message: "TypeScript 7.1.2 has no compiler API for tools.",
		fix: "npm i -D typescript@5.9.3, upgrade, then move back.",
	});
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

it("needs a tsconfig.json it can read", () => {
	const root = fixture("preset");
	fs.writeFileSync(path.join(root, "tsconfig.json"), "{ nope");
	expect(failure(root).message).toContain("tsconfig.json cannot be read");
	fs.unlinkSync(path.join(root, "tsconfig.json"));
	expect(failure(root).message).toContain("has no tsconfig.json");
});

it("exits 2, as one JSON object or as text with its fix", () => {
	const root = fixture("shop");
	const cli = (...args: Array<string>) =>
		spawnSync(process.execPath, [CLI, "upgrade", "Nope", ...args], {
			cwd: root,
			encoding: "utf8",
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
	});
	expect(JSON.parse(result.stderr)).toEqual([
		"index.js",
		"cli.js",
		"upgrade-error.js",
	]);
});
