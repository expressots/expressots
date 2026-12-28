/**
 * Where `expressots dev` finds tsx: in the project's packages, though npm
 * scripts alone have them on PATH.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { findLocalBin } from "../../src/utils/local-bin";
import { StandIns } from "../support/stand-ins";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(130_000);

let root: string;
let project: string;

/** Install a program as npm does: a link on Unix, a `.cmd` file on Windows. */
const install = (folder: string, code: string) => {
	const packages = path.join(folder, "node_modules");
	fs.mkdirSync(path.join(packages, "tsx"), { recursive: true });
	fs.mkdirSync(path.join(packages, ".bin"));
	const cli = path.join(packages, "tsx", "cli.js");
	fs.writeFileSync(cli, `#!${process.execPath}\n${code}`, { mode: 0o755 });
	const bin = path.join(packages, ".bin", "tsx");
	if (process.platform === "win32")
		fs.writeFileSync(
			`${bin}.cmd`,
			`@"${process.execPath}" "%~dp0\\..\\tsx\\cli.js" %*\r\n`,
		);
	else fs.symlinkSync("../tsx/cli.js", bin);
};

beforeEach(() => {
	root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-bin-")));
	project = path.join(root, "packages", "my app");
	fs.mkdirSync(project, { recursive: true });
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

describe("findLocalBin", () => {
	const put = (folder: string, name: string) => {
		const bin = path.join(folder, "node_modules", ".bin");
		fs.mkdirSync(bin, { recursive: true });
		fs.writeFileSync(path.join(bin, name), "");
		return path.join(bin, name);
	};

	it("takes the nearest one, up to the root of a workspace", () => {
		expect(findLocalBin("tsx", project, "linux")).toBeUndefined();
		const hoisted = put(root, "tsx");
		expect(findLocalBin("tsx", project, "linux")).toBe(hoisted);
		const own = put(project, "tsx");
		expect(findLocalBin("tsx", project, "linux")).toBe(own);
	});

	it("takes the .cmd file on Windows, not the script for a Unix shell", () => {
		put(project, "tsx");
		expect(findLocalBin("tsx", project, "win32")).toBeUndefined();
		const command = put(project, "tsx.cmd");
		expect(findLocalBin("tsx", project, "win32")).toBe(command);
	});
});

describe("expressots dev without tsx on PATH", () => {
	let programs: StandIns;

	beforeEach(() => {
		programs = new StandIns(path.join(root, "bin"));
		fs.writeFileSync(
			path.join(project, "expressots.config.ts"),
			'export default { sourceRoot: "src", entryPoint: "main" };',
		);
		fs.writeFileSync(
			path.join(project, "tsconfig.build.json"),
			'{ "compilerOptions": { "outDir": "./dist" } }',
		);
	});

	it("runs the project's own", () => {
		install(project, `console.log("TSX " + process.argv.slice(2).join(" "));`);

		const { status, output } = programs.cli(project, "dev");

		expect(status).toBe(0);
		expect(output).toMatch(/TSX watch .*\.\/src\/main\.ts/);
	});

	it.each([
		["package-lock.json", "npm install --save-dev tsx"],
		["pnpm-lock.yaml", "pnpm add --save-dev tsx"],
	])("names the package when there is none, with %s", (lockfile, command) => {
		fs.writeFileSync(path.join(project, lockfile), "");

		const { status, output } = programs.cli(project, "dev");

		expect(status).toBe(1);
		expect(output).toContain(command);
		expect(output).not.toContain("ENOENT");
	});
});
