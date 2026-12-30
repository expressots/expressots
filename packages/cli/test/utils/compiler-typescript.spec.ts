import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const COMPILER = path.resolve(__dirname, "../../bin/utils/compiler.js");

let root: string;
const write = (file: string, text: string): void => {
	fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
	fs.writeFileSync(path.join(root, file), text);
};

/** What the CLI makes of the config in this folder, in a process of its own. */
function loaded(): { stdout: string; stderr: string } {
	const script = `require(${JSON.stringify(COMPILER)}).default.loadConfig().then(
		(config) => console.log(config.sourceRoot),
		(error) => console.error(error.message));`;
	return spawnSync(process.execPath, ["-e", script], {
		cwd: root,
		encoding: "utf8",
	});
}

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-ts-"));
	write(
		"expressots.config.ts",
		`const sourceRoot: string = "app";\nexport default { sourceRoot };\n`,
	);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("the TypeScript that reads expressots.config.ts", () => {
	it("is the CLI's own where the folder has TypeScript 7", () => {
		write("node_modules/typescript/package.json", `{ "main": "index.js" }`);
		write("node_modules/typescript/index.js", `exports.version = "7.1.2";`);
		// For the newer compiler: the CLI's own does not know this target.
		write("tsconfig.json", `{ "compilerOptions": { "target": "es2099" } }`);
		expect(loaded()).toMatchObject({ stdout: "app\n", stderr: "" });
	});

	it("is the CLI's own where the folder has none", () => {
		expect(loaded()).toMatchObject({ stdout: "app\n", stderr: "" });
	});

	it("is still the folder's own where that one works, with its tsconfig.json", () => {
		write("tsconfig.json", `{ "compilerOptions": { "target": "es2099" } }`);
		expect(loaded().stderr).toContain("--target");
	});

	it("comes with the CLI, in a version that ts-node can use", () => {
		const { dependencies } = JSON.parse(
			fs.readFileSync(path.join(__dirname, "../../package.json"), "utf8"),
		);
		expect(dependencies.typescript).toMatch(/^\^5\./);
	});
});
