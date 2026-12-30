/**
 * The `docker-setup.js` that `expressots containerize` writes, run in a
 * CommonJS and in an ES module project whose local package is a folder.
 */

import {
	execFileSync,
	spawnSync,
} from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { containerizeProject } from "../../src/containerize/form";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(490_000);

let root: string;
let project: string;
let previous: string;

const put = (name: string, content: string | object) => {
	const file = path.join(root, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(
		file,
		typeof content === "string" ? content : JSON.stringify(content),
	);
};
const setUp = () =>
	spawnSync(process.execPath, ["docker-setup.js"], {
		cwd: project,
		encoding: "utf8",
	});
const packed = (option: string, ...files: string[]) =>
	execFileSync("tar", [option, "my-lib.tgz", ...files], {
		cwd: path.join(project, ".docker-deps"),
		encoding: "utf8",
	});

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex cli setup-")),
	);
	project = path.join(root, "app");
	// As many private packages are: built files ignored by git, no version.
	put("lib/package.json", { name: "@my/lib", main: "dist/index.js" });
	put("lib/.gitignore", "dist\n");
	put("lib/dist/index.js", "one");
	put("lib/.env", "SECRET=1");
	for (const file of [".npmrc", ".yarnrc", ".yarnrc.yml", "bunfig.toml"])
		put(`lib/${file}`, "token=word");
	put("lib/node_modules/other/index.js", "");
	put("lib/old-1.0.0.tgz", "an older package");
	put("tar-1.0.0.tgz", "a tarball");
	jest.spyOn(process.stdout, "write").mockImplementation(() => true);
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

describe.each(["commonjs", "module"])(
	'in a project of "type": "%s"',
	(type) => {
		beforeEach(async () => {
			put("app/package.json", {
				name: "app",
				type,
				dependencies: { "@my/lib": "file:../lib", express: "5.2.1" },
				devDependencies: { tar: "file:../tar-1.0.0.tgz" },
			});
			process.chdir(project);
			await containerizeProject({
				target: "docker",
				environment: "production",
				preset: "standard",
				analyze: true,
				skipCompose: true,
				includeCi: false,
			});
		});

		it("packs a folder, copies a tarball, and names both in package.docker.json", () => {
			const { status, stderr } = setUp();

			expect([status, stderr]).toEqual([0, ""]);
			const local = {
				"@my/lib": "file:.docker-deps/my-lib.tgz",
				tar: "file:.docker-deps/tar-1.0.0.tgz",
			};
			const made = JSON.parse(
				fs.readFileSync(
					path.join(project, "package.docker.json"),
					"utf8",
				),
			);
			expect(made).toMatchObject({
				dependencies: { "@my/lib": local["@my/lib"], express: "5.2.1" },
				devDependencies: { tar: local.tar },
				overrides: local,
			});
			expect(
				fs.readFileSync(
					path.join(project, ".docker-deps/tar-1.0.0.tgz"),
					"utf8",
				),
			).toBe("a tarball");
			// The built files, and nothing private.
			expect(packed("-tzf").trim().split(/\r?\n/).sort()).toEqual([
				"package/dist/index.js",
				"package/old-1.0.0.tgz",
				"package/package.json",
			]);
			// The image takes all of them, whatever package.json lists later.
			expect(
				fs.readFileSync(path.join(project, "Dockerfile"), "utf8"),
			).toContain("COPY .docker-deps/ ./.docker-deps/");
		});

		it("takes the overrides that are files along, also pnpm's", () => {
			put("app/package.json", {
				name: "app",
				type,
				dependencies: { express: "5.2.1" },
				overrides: { tar: "file:../tar-1.0.0.tgz", glob: "^14.0.7" },
			});
			put(
				"app/pnpm-workspace.yaml",
				'overrides:\n  "@my/lib": "file:../lib"\n  qs: 6.0.0\n',
			);

			const { status, stderr } = setUp();

			expect([status, stderr]).toEqual([0, ""]);
			const made = JSON.parse(
				fs.readFileSync(
					path.join(project, "package.docker.json"),
					"utf8",
				),
			);
			expect(made.overrides).toEqual({
				tar: "file:.docker-deps/tar-1.0.0.tgz",
				glob: "^14.0.7",
				"@my/lib": "file:.docker-deps/my-lib.tgz",
			});
		});

		it("run again, it has what changed; without a change, the same bytes", () => {
			const file = path.join(project, ".docker-deps/my-lib.tgz");
			setUp();
			const first = fs.readFileSync(file);
			setUp();
			expect(fs.readFileSync(file).equals(first)).toBe(true);

			put("lib/dist/index.js", "two");
			setUp();
			expect(packed("-xzOf", "package/dist/index.js")).toBe("two");
		});

		it("fails, and names the package and where it looked", () => {
			fs.rmSync(path.join(root, "lib"), { recursive: true });

			const { status, stderr } = setUp();

			expect(status).toBe(1);
			expect(stderr).toContain("@my/lib");
			expect(stderr).toContain(path.join(root, "lib"));
		});
	},
);

describe("a folder in a git repository", () => {
	const git = (...args: string[]) =>
		execFileSync("git", args, {
			cwd: path.join(root, "lib"),
			stdio: "pipe",
		});
	const files = () =>
		packed("-tzf")
			.trim()
			.split(/\r?\n/)
			.map((name) => name.replace("package/", ""))
			.sort();

	beforeEach(async () => {
		put("app/package.json", {
			name: "app",
			dependencies: { "@my/lib": "file:../lib" },
		});
		process.chdir(project);
		await containerizeProject({
			target: "docker",
			environment: "production",
			preset: "standard",
			analyze: true,
			skipCompose: true,
			includeCi: false,
		});
		git("init", "--quiet");
		put("lib/.gitignore", "dist\n*.log\nsecrets/\nkey.json\n");
		put("lib/dist/deep/other.json", "{}");
		put("lib/npm.log", "");
		put("lib/secrets/token", "");
		put("lib/src/key.json", "");
		put("lib/src/index.ts", "");
	});

	it("leaves out what git ignores but the built files, and names it", () => {
		const { status, stdout, stderr } = setUp();

		expect([status, stderr]).toEqual([0, ""]);
		expect(files()).toEqual([
			"dist/deep/other.json",
			"dist/index.js",
			"old-1.0.0.tgz",
			"package.json",
			"src/index.ts",
		]);
		expect(stdout).toMatch(
			/Left out, as git ignores them: npm\.log, secrets\/, src\/key\.json/,
		);
	});

	it.each([
		["exports", { exports: { ".": { import: "./dist/index.js" } } }],
		["a pattern in exports", { exports: { "./*": "./dist/*.js" } }],
		["bin", { bin: { lib: "dist/index.js" } }],
		["main without an extension", { main: "dist/index" }],
		["main that is a folder", { main: "./dist" }],
	])("keeps the built files that %s names", (_, manifest) => {
		put("lib/package.json", { name: "@my/lib", ...manifest });

		setUp();

		expect(files()).toContain("dist/index.js");
		expect(files()).not.toContain("npm.log");
	});

	it("keeps built files that are ignored one by one, beside their source", () => {
		put("lib/.gitignore", "*.js\n*.d.ts\n*.pem\n");
		put("lib/package.json", { name: "@my/lib", main: "src/index.js" });
		for (const name of ["index.js", "index.d.ts", "deep/a.js", "key.pem"])
			put(`lib/src/${name}`, "");
		put("lib/src/deep/a.ts", "");

		setUp();

		expect(files().filter((name) => name.startsWith("src/"))).toEqual([
			"src/deep/a.js",
			"src/deep/a.ts",
			"src/index.d.ts",
			"src/index.js",
			"src/index.ts",
			"src/key.json",
		]);
	});

	it("packs the `files` of package.json, also ignored ones", () => {
		put("lib/package.json", {
			name: "@my/lib",
			main: "dist/index.js",
			files: ["dist", "secrets"],
		});

		setUp();

		expect(files()).toEqual([
			"dist/deep/other.json",
			"dist/index.js",
			"package.json",
			"secrets/token",
		]);
	});

	it("packs all of a folder that is ignored itself", () => {
		fs.renameSync(path.join(root, "lib/.git"), path.join(root, ".git"));
		put(".gitignore", "lib\n");
		fs.rmSync(path.join(root, "lib/.gitignore"));

		setUp();

		expect(files()).toContain("dist/index.js");
		expect(files()).toContain("src/index.ts");
	});
});
