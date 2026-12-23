/**
 * `expressots llms`: v5's guidance alone in a v5 preview project, the
 * package's llms.txt as it is anywhere else.
 */

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { v5Guidance } from "../../src/llms/v5";

jest.setTimeout(60_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");
const CORE = path.resolve(__dirname, "../../../core");
const BIN = path.resolve(__dirname, "../../node_modules/.bin");
const LLMS = fs.readFileSync(path.join(CORE, "llms.txt"), "utf8");

describe("v5Guidance", () => {
	it("keeps the v5 sections, and leaves v4's out", () => {
		const text = v5Guidance(LLMS, "core/llms.txt") as string;
		for (const heading of LLMS.match(/^## v5 preview.*$/gm) ?? [])
			expect(text).toContain(heading);
		expect(text).not.toContain("await bootstrap(App)");
		expect(text).not.toContain("| EXP4002 |");
		expect(text).toContain("modules still on v4");
		expect(text.length).toBeLessThan(LLMS.length / 2);
	});

	it("gives nothing for a file with no v5 sections", () => {
		expect(v5Guidance("# core\n\n## Docs\n", "x")).toBeUndefined();
	});
});

describe("expressots llms", () => {
	let dir: string;
	const run = (...args: Array<string>) =>
		spawnSync(process.execPath, [CLI, ...args], {
			cwd: dir,
			encoding: "utf8",
			env: {
				...process.env,
				PATH: `${BIN}${path.delimiter}${process.env.PATH ?? ""}`,
			},
		});
	const config = (preview: string): void =>
		fs.writeFileSync(
			path.join(dir, "expressots.config.ts"),
			`export default { entryPoint: "main", sourceRoot: "src", scaffoldPattern: "kebab-case", opinionated: true${preview} };\n`,
		);

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-llms-"));
		const modules = path.join(dir, "node_modules");
		fs.mkdirSync(path.join(modules, "@expressots"), { recursive: true });
		// "junction" makes a directory link on Windows without admin rights.
		fs.symlinkSync(
			CORE,
			path.join(modules, "@expressots", "core"),
			"junction",
		);
		fs.symlinkSync(
			fs.realpathSync(path.join(CORE, "node_modules", "zod")),
			path.join(modules, "zod"),
			"junction",
		);
	});

	afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

	it("prints the file unchanged without a config, and in a v4 project", () => {
		expect(run("llms").stdout).toBe(LLMS);
		config("");
		expect(run("llms").stdout).toBe(LLMS);
	});

	it("opens with v5 in a v5 project, with an example that passes check", () => {
		config(`, preview: "v5"`);
		const { stdout } = run("llms");
		expect(stdout.split("\n")[0]).toBe("# @expressots/core, v5 preview");

		const example = /```ts\n([^]*?)```/.exec(stdout)?.[1] ?? "";
		fs.mkdirSync(path.join(dir, "src"));
		fs.writeFileSync(path.join(dir, "src", "app.ts"), example);
		expect(JSON.parse(run("check", "--json").stdout)).toMatchObject({
			ok: true,
			modules: 1,
			controllers: 1,
			routes: 1,
			public: 1,
		});
	});
});
