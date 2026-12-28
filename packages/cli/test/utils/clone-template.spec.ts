/**
 * degit is an ES module that Jest's CommonJS sandbox cannot import, so these
 * tests run the compiled helper, and degit itself, in a plain Node process.
 */
import { spawnSync } from "../../../../scripts/test-support/child-process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// A process gets 120 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(130_000);

const CLI_ROOT = path.resolve(__dirname, "../..");
const HELPER = path.join(CLI_ROOT, "bin/utils/clone-template.js");

let cwd: string;
beforeEach(() => {
	cwd = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-clone-"));
});
afterEach(() => {
	fs.rmSync(cwd, { recursive: true, force: true });
});

function run(script: string) {
	const file = path.join(cwd, "run.cjs");
	fs.writeFileSync(file, script);
	const { stdout, stderr } = spawnSync(process.execPath, [file], {
		cwd,
		encoding: "utf8",
		env: {
			...process.env,
			HOME: cwd,
			LOCALAPPDATA: cwd,
			XDG_CACHE_HOME: cwd,
		},
	});
	return { stdout: stdout.trim(), stderr };
}

it("refuses a folder that is not empty, with no warning on the terminal", () => {
	fs.mkdirSync(path.join(cwd, "app"));
	fs.writeFileSync(path.join(cwd, "app/mine.txt"), "mine");

	const { stdout, stderr } = run(`
		require(${JSON.stringify(HELPER)})
			.cloneTemplate("expressots/templates/micro#v1.0.0", "app")
			.catch((error) => console.log(error instanceof Error, error.code));
	`);

	expect(stderr).toBe("");
	expect(stdout).toBe("true DEST_NOT_EMPTY");
	expect(fs.readdirSync(path.join(cwd, "app"))).toEqual(["mine.txt"]);
});

it.each([
	["a tag that does not exist", "async () => []"],
	["no network", "async () => { throw new Error('offline') }"],
])("degit reports %s as MISSING_REF, which fetchTemplate() reads", (_, refs) => {
	const degit = require.resolve("degit/dist/index.js", { paths: [CLI_ROOT] });
	const { stdout, stderr } = run(`
		import(require("node:url").pathToFileURL(${JSON.stringify(degit)}))
			.then(({ default: degit }) =>
				degit("expressots/templates/micro#v0.0.1", {
					git: { fetchRefs: ${refs} },
				}).clone("app"),
			)
			.catch((error) =>
				console.log(error instanceof Error, error.code, error.message),
			);
	`);

	expect(stderr).toBe("");
	expect(stdout).toBe(
		"true MISSING_REF could not find commit hash for v0.0.1",
	);
	expect(fs.existsSync(path.join(cwd, "app"))).toBe(false);
});

it("no command loads degit before it fetches a template", () => {
	const cli = path.join(CLI_ROOT, "bin/cli.js");
	const { stdout, stderr } = run(`
		process.argv = [process.execPath, "expressots", "--version"];
		process.on("exit", () =>
			console.log(
				Object.keys(require.cache).some((file) =>
					/node_modules[\\\\/]degit[\\\\/]/.test(file),
				),
			),
		);
		require(${JSON.stringify(cli)});
	`);

	expect(stderr).toBe("");
	expect(stdout.split("\n").pop()).toBe("false");
});
