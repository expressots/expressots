/**
 * "Overwrite?" as a script or CI answers it: the command as a process of its
 * own, with a shell's pipes.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "../../../../scripts/test-support/child-process";

jest.setTimeout(90_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");
const LAYOUTS = {
	v5: {
		dependencies: { "@expressots/core": "^5.0.0" },
		app: `import { createApp } from "@expressots/core";

export const app = createApp([]);
`,
	},
	v4: {
		dependencies: {
			"@expressots/core": "npm:@expressots/compat@^5.0.0",
			"@expressots/adapter-express": "^5.0.0",
		},
		app: `import { AppExpress } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

export class App extends AppExpress {
    readonly container = this.configContainer([CreateModule([])]);
}
`,
	},
};

let dir: string;
let project: string;
beforeEach(() => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), "g-overwrite-"));
	project = path.join(dir, "project");
	fs.mkdirSync(path.join(project, "src"), { recursive: true });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Runs the command between what is before it and after it in a shell script. */
const g = (before: string, after = "") => {
	fs.writeFileSync(
		path.join(dir, "g.sh"),
		`${before} "$1" "$2" g service user/create post ${after}\n`,
	);
	const { status, stdout, stderr } = spawnSync(
		"sh",
		["../g.sh", process.execPath, CLI],
		{ cwd: project, encoding: "utf8" },
	);
	return { status, said: stdout + stderr };
};
const tree = (): Record<string, string> =>
	Object.fromEntries(
		fs
			.readdirSync(project, { recursive: true, encoding: "utf8" })
			.filter((file) => fs.statSync(path.join(project, file)).isFile())
			.map((file) => [
				file,
				fs.readFileSync(path.join(project, file), "utf8"),
			]),
	);

// A shell with `yes` is not on every Windows.
const posix = process.platform === "win32" ? describe.skip : describe;

posix.each(Object.entries(LAYOUTS))("%s", (_, { dependencies, app }) => {
	let written: Array<string>;
	let mine: Record<string, string>;

	beforeEach(() => {
		const files = {
			"package.json": JSON.stringify({ dependencies }),
			"tsconfig.json": `{"compilerOptions":{}}`,
			"expressots.config.ts": `export default { entryPoint: "main", sourceRoot: "src", scaffoldPattern: "kebab-case", opinionated: true };\n`,
			"src/app.ts": app,
		};
		for (const [file, text] of Object.entries(files))
			fs.writeFileSync(path.join(project, file), text);
		expect(g("", "</dev/null").status).toBe(0);
		// Two of its files are there, with other text. The rest is not.
		written = Object.keys(tree())
			.filter((file) => /\.(controller|usecase|dto)\.ts$/.test(file))
			.sort();
		expect(written.length).toBeGreaterThan(1);
		const [first, second, ...rest] = written;
		for (const file of [first, second])
			fs.writeFileSync(path.join(project, file), "// mine\n");
		for (const file of rest) fs.rmSync(path.join(project, file));
		mine = tree();
	});

	it("overwrites every file with `yes |`", () => {
		const { status, said } = g("yes |");
		expect(said.match(/Overwrite\?/g)!.length).toBeGreaterThan(1);
		expect(status).toBe(0);
		const now = tree();
		for (const file of written) expect(now[file]).toMatch(/export/);
	});

	it("takes an answer that is the last thing in the input", () => {
		// The second file is new again, so there is one question.
		fs.rmSync(path.join(project, written[1]));
		expect(g("printf y |").status).toBe(0);
		expect(tree()[written[0]]).toMatch(/export/);
	});

	it.each(["echo n |", "printf n |"])("writes nothing after `%s`", (n) => {
		const { status, said } = g(n);
		expect(said).toContain("Overwrite?");
		expect(said).not.toContain("exists already");
		expect(status).toBe(1);
		expect(tree()).toEqual(mine);
	});

	it.each([
		["is empty", "", "</dev/null"],
		["is a pipe that closes at once", ": |", ""],
		["ends after the first of two answers", "echo y |", ""],
	])(
		"writes nothing and names the file where the input %s",
		(_, before, after) => {
			const { status, said } = g(before, after);
			expect(said).toContain("Overwrite?");
			expect(said).toMatch(
				/src\/\S+\.ts exists already\. Nothing was written\./,
			);
			expect(status).toBe(1);
			expect(tree()).toEqual(mine);
		},
	);
});
