/**
 * The name `expressots new` writes in `package.json`: the last part of the
 * project's path, as npm takes it, and the one typed at the prompt when there
 * is one.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// A process gets 120 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(130_000);

jest.mock("inquirer", () => ({
	__esModule: true,
	default: { prompt: jest.fn() },
}));
// It runs the whole CLI when it loads.
jest.mock("../../src/cli", () => ({ BUNDLE_VERSION: "0.0.0" }));

import inquirer from "inquirer";
import { packageNameOf } from "../../src/new/package-name";

const CLI = path.resolve(__dirname, "../../bin/cli.js");
const LOCAL = {
	EXPRESSOTS_DEV: "1",
	EXPRESSOTS_USE_LOCAL_TEMPLATES: "1",
	EXPRESSOTS_SKIP_INSTALL: "1",
};

const originalCwd = process.cwd();
let cwd: string;
beforeEach(() => {
	cwd = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "expressots-name-")),
	);
});
afterEach(() => {
	process.chdir(originalCwd);
	fs.rmSync(cwd, { recursive: true, force: true });
});

const nameIn = (folder: string): string =>
	JSON.parse(fs.readFileSync(path.join(cwd, folder, "package.json"), "utf8"))
		.name;

describe("packageNameOf()", () => {
	it.each([
		// As they are.
		["my-app", "my-app"],
		["my.app_2", "my.app_2"],
		["123", "123"],
		["events", "events"],
		["@acme/api", "@acme/api"],
		// The last part of a path.
		["./api", "api"],
		["api/", "api"],
		["apps/api", "api"],
		["apps/api//", "api"],
		["../api", "api"],
		["apps/api/.", "api"],
		["apps/api/../web", "web"],
		["/srv/apps/api", "api"],
		["apps\\api", "api"],
		[".\\api\\", "api"],
		["C:\\work\\api", "api"],
		// A scope stays, wherever it is typed.
		["./@acme/api/", "@acme/api"],
		["packages/@acme/api", "@acme/api"],
		["@acme\\api", "@acme/api"],
		["@acme", "acme"],
		// What npm refuses in a new name.
		["MyApp", "myapp"],
		["@Acme/My Api", "@acme/my-api"],
		["My App!", "my-app"],
		[" api ", "api"],
		["Café", "cafe"],
		["_api", "api"],
		[".api", "api"],
		["a~b's", "a-b-s"],
	])("%j is %j", (typed, name) => {
		expect(packageNameOf(typed)).toBe(name);
	});

	it("reads `.` and `..` as the folders they are", () => {
		fs.mkdirSync(path.join(cwd, "My Shop/web"), { recursive: true });
		process.chdir(path.join(cwd, "My Shop/web"));
		expect(packageNameOf(".")).toBe("web");
		expect(packageNameOf("./")).toBe("web");
		expect(packageNameOf("..")).toBe("my-shop");
	});

	it("reads the name in --directory", () => {
		expect(packageNameOf("api", "apps")).toBe("api");
		expect(packageNameOf(".", "apps/web")).toBe("web");
		expect(packageNameOf("@acme/api", "apps")).toBe("@acme/api");
		// A folder is no scope, as long as it is not part of the name.
		expect(packageNameOf("api", "@acme")).toBe("api");
	});

	it.each(["/", "日本", "!!!", "node_modules", "@acme/___", "a".repeat(215)])(
		"%j is no name, and the message has one that is",
		(typed) => {
			expect(() => packageNameOf(typed)).toThrow(
				/^npm takes no package name made from ".+"\. Nothing was created\. .+: expressots new my-app$/,
			);
		},
	);
});

describe("expressots new", () => {
	const create = (args: Array<string>, at = cwd) =>
		spawnSync(
			process.execPath,
			[CLI, "new", ...args, "-p", "npm", "--compat"],
			{
				cwd: at,
				encoding: "utf8",
				env: { ...process.env, ...LOCAL },
			},
		);

	it.each([
		["my-api", [], "my-api", "my-api"],
		["./api", [], "api", "api"],
		["apps/api/", [], "apps/api", "api"],
		["@acme/api", [], "@acme/api", "@acme/api"],
		["My App", [], "My App", "my-app"],
		["apps/api", ["-d", "work"], "work/apps/api", "api"],
	])("%s %j: %s is the package %s", (typed, flags, folder, name) => {
		const { status, stdout } = create([typed, "-t", "micro", ...flags]);
		expect(status).toBe(0);
		expect(nameIn(folder)).toBe(name);
		// Said where the folder does not show it.
		expect(stdout.includes(`(package ${name})`)).toBe(typed === "My App");
	});

	it("names a project in the current folder after it", () => {
		const at = path.join(cwd, "shop");
		fs.mkdirSync(at);
		expect(create([".", "-t", "micro"], at).status).toBe(0);
		expect(nameIn("shop")).toBe("shop");
	});

	it("names the Worker as the package", () => {
		const flags = ["-t", "micro", "--target", "cloudflare"];
		expect(create(["apps/My Edge", ...flags]).status).toBe(0);
		expect(nameIn("apps/My Edge")).toBe("my-edge");
		expect(
			fs.readFileSync(
				path.join(cwd, "apps/My Edge/wrangler.toml"),
				"utf8",
			),
		).toContain('name = "my-edge"');
	});

	it.each([[[]], [["-d", "apps"]]])(
		"creates nothing for a name npm cannot take: %j",
		(flags) => {
			const { status, stderr } = create([
				"日本",
				"-t",
				"micro",
				...flags,
			]);
			expect(status).toBe(1);
			expect(stderr).toContain("as in: expressots new my-app");
			expect(fs.readdirSync(cwd)).toEqual([]);
		},
	);
});

describe("the name typed at the prompt", () => {
	const prompt = inquirer.prompt as unknown as jest.Mock;
	const type = async (
		typed: string,
		directory?: string,
		given = "given",
	): Promise<void> => {
		Object.assign(process.env, LOCAL);
		prompt.mockReset();
		prompt
			.mockResolvedValueOnce({
				name: typed,
				packageManager: "npm",
				template: "micro",
			})
			.mockResolvedValueOnce({ target: undefined });
		process.chdir(cwd);
		const { projectForm } = await import("../../src/new/form");
		await projectForm(given, { directory });
	};

	beforeEach(() => {
		jest.spyOn(console, "log").mockImplementation(() => undefined);
		jest.spyOn(process.stdout, "write").mockReturnValue(true);
	});
	afterEach(() => {
		jest.restoreAllMocks();
		for (const name of Object.keys(LOCAL)) delete process.env[name];
	});

	it.each([
		["typed", undefined, "typed", "typed"],
		["typed", "apps", "apps/typed", "typed"],
		["apps/typed", undefined, "apps/typed", "typed"],
		["@acme/typed", "apps", "apps/@acme/typed", "@acme/typed"],
	])("%s in %s: %s is %s", async (typed, directory, folder, name) => {
		await type(typed, directory);
		expect(nameIn(folder)).toBe(name);
		expect(fs.existsSync(path.join(cwd, "given"))).toBe(false);
	});

	it("is asked for again when npm cannot take it", async () => {
		await type("typed");
		const [{ validate }] = prompt.mock.calls[0][0];
		expect(validate("typed")).toBe(true);
		expect(validate("日本")).toMatch(/^npm takes no package name/);
	});
});
