/**
 * `openapi` where there is no application: nothing is written, whatever the
 * options. The Studio bin is a stand-in that writes a document, as the real
 * one does for a folder that does not exist.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StandIns } from "../support/stand-ins";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(130_000);

let project: string;
let root: string;
let programs: StandIns;

const openapi = (...args: string[]) =>
	programs.cli(project, "openapi", ...args);

const write = (name: string, content = ""): void => {
	const file = path.join(project, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
};

beforeEach(() => {
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-openapi-")),
	);
	project = path.join(root, "project");
	write("package.json", "{}");
	fs.mkdirSync(path.join(project, "node_modules/@expressots/studio"), {
		recursive: true,
	});
	programs = new StandIns(path.join(project, "node_modules", ".bin"));
	programs.add(
		"expressots-studio",
		`require("fs").writeFileSync(args[args.indexOf("--out") + 1], "{}");`,
	);
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

const DRIFT = ["--fail-on-drift", "committed.json"];

describe("a folder with no application", () => {
	it.each([
		["", [], "./src does not exist"],
		["and --fail-on-drift", DRIFT, "./src does not exist"],
		["and --src", ["--src", "./source"], "./source does not exist"],
	])("writes nothing and fails, without src %s", (_, args, missing) => {
		write("committed.json", '{ "paths": {} }');

		const { status, output } = openapi(...args);

		expect(status).toBe(1);
		expect(output).toContain(missing);
		expect(output).toContain("--src <folder>");
		expect(programs.calls()).toEqual([]);
		expect(fs.existsSync(path.join(project, "openapi.json"))).toBe(false);
	});

	it("does the same when src has no source file", () => {
		write("src/types.d.ts");
		write("src/app.spec.ts");
		write("src/node_modules/lib/index.js");

		const { status, output } = openapi();

		expect(status).toBe(1);
		expect(output).toContain("./src has no source file");
		expect(programs.calls()).toEqual([]);
	});

	it("installs no Studio", () => {
		fs.rmSync(path.join(project, "node_modules/@expressots"), {
			recursive: true,
		});
		programs.add("npm");

		expect(openapi().status).toBe(1);

		expect(programs.calls()).toEqual([]);
	});

	it.each([
		["", [], "./src/app.ts"],
		["and --fail-on-drift", DRIFT, "./src/app.ts"],
		["and --app", ["--app", "main/app.ts"], "main/app.ts"],
	])("does the same in a v5 project %s", (_, args, missing) => {
		write(
			"expressots.config.ts",
			'export default { sourceRoot: "src", preview: "v5" };',
		);

		const { status, output } = openapi(...args);

		expect(status).toBe(1);
		expect(output).toContain(`${missing} does not exist`);
		expect(output).toContain("--app <file>");
		expect(fs.existsSync(path.join(project, "openapi.json"))).toBe(false);
	});
});

describe("a config that does not load", () => {
	it.each([
		[
			"imports what is not there",
			'import "./missing";\nexport default { sourceRoot: "src", preview: "v5" };',
			"./missing",
		],
		["is not TypeScript", "export default { sourceRoot: ", "expected"],
		[
			"throws",
			'throw new Error("REGION is not set");',
			"REGION is not set",
		],
		["exports nothing", "export const config = {};", "no default export"],
	])("says why and installs no Studio: one that %s", (_, config, why) => {
		write("src/app.ts", "export class App {}");
		write("expressots.config.ts", config);
		fs.rmSync(path.join(project, "node_modules/@expressots"), {
			recursive: true,
		});
		programs.add("npm");

		const { status, output } = openapi();

		expect(status).toBe(1);
		expect(output).toContain("expressots.config.ts does not load");
		expect(output).toContain(why);
		expect(output).toContain("Fix: correct expressots.config.ts");
		expect(programs.calls()).toEqual([]);
		expect(fs.existsSync(path.join(project, "openapi.json"))).toBe(false);
	});
});

it("writes the document of an application, with or without routes", () => {
	write("src/app/app.ts", "export class App {}");

	expect(openapi().status).toBe(0);

	expect(programs.calls()).toHaveLength(1);
	expect(fs.existsSync(path.join(project, "openapi.json"))).toBe(true);
});
