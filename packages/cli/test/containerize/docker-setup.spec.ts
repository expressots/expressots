/**
 * The `docker-setup.js` that `expressots containerize` writes, run in a
 * CommonJS and in an ES module project whose local package is a folder.
 */

import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { containerizeProject } from "../../src/containerize/form";

jest.setTimeout(60_000);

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

describe.each(["commonjs", "module"])('in a project of "type": "%s"', (type) => {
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
			fs.readFileSync(path.join(project, "package.docker.json"), "utf8"),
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

	it("run again, it has what changed; without a change, the same bytes", () => {
		const file = path.join(project, ".docker-deps/my-lib.tgz");
		setUp();
		const first = fs.readFileSync(file);
		setUp();
		expect(fs.readFileSync(file).equals(first)).toBe(true);

		put("lib/dist/index.js", "two");
		setUp();
		expect(packed("-xzOf", "package/dist/index.js")).toBe(
			"two",
		);
	});

	it("fails, and names the package and where it looked", () => {
		fs.rmSync(path.join(root, "lib"), { recursive: true });

		const { status, stderr } = setUp();

		expect(status).toBe(1);
		expect(stderr).toContain("@my/lib");
		expect(stderr).toContain(path.join(root, "lib"));
	});
});
