import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	packagesMissing,
	programMissing,
} from "../../src/utils/project-packages";

let root: string;
const put = (file: string, text = ""): void => {
	fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
	fs.writeFileSync(path.join(root, file), text);
};
const APP = JSON.stringify({ dependencies: { "@expressots/core": "^5.0.0" } });

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-packages-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("packagesMissing", () => {
	it.each([
		["nothing", undefined, "npm install"],
		["package-lock.json", "{}", "npm install"],
		["pnpm-lock.yaml", "", "pnpm install"],
		["yarn.lock", "", "yarn install"],
		["bun.lock", "{}", "bun install"],
	])("names the package manager by %s", (file, text, fix) => {
		put("package.json", APP);
		if (text !== undefined) put(file, text);
		expect(packagesMissing(root)?.fix).toBe(fix);
	});

	it("goes by packageManager where there is no lockfile yet", () => {
		put(
			"package.json",
			JSON.stringify({
				...JSON.parse(APP),
				packageManager: "yarn@4.9.2",
			}),
		);
		expect(packagesMissing(root)?.fix).toBe("yarn install");
	});

	it("installs at the root of a workspace", () => {
		put("package.json", "{}");
		put("pnpm-workspace.yaml", "packages: [apps/*]");
		put("apps/api/package.json", APP);
		expect(packagesMissing(path.join(root, "apps/api"))?.fix).toBe(
			`cd ${path.join("..", "..")} && pnpm install`,
		);
	});

	it("installs beside package.json when called from a folder below", () => {
		put("package.json", APP);
		put("src/main.ts");
		expect(packagesMissing(path.join(root, "src"))?.fix).toBe(
			"cd .. && npm install",
		);
	});

	it.each([
		["installed", "node_modules/@expressots/core/package.json"],
		["with Yarn's Plug'n'Play", ".pnp.cjs"],
	])("says nothing for a project %s", (_what, file) => {
		put("package.json", APP);
		put(file, "{}");
		expect(packagesMissing(root)).toBeUndefined();
	});

	it("says nothing where no package of ExpressoTS is listed", () => {
		put("package.json", "{}");
		expect(packagesMissing(root)).toBeUndefined();
	});
});

describe("programMissing", () => {
	it("adds tsx where the rest is installed", () => {
		put("package.json", APP);
		put("pnpm-lock.yaml");
		put("node_modules/@expressots/core/package.json", "{}");
		expect(programMissing("tsx", root).fix).toBe("pnpm add --save-dev tsx");
	});

	it("says to install all where nothing is", () => {
		put("package.json", APP);
		expect(programMissing("tsx", root).fix).toBe("npm install");
	});

	it("offers Node.js where Bun is missing", () => {
		expect(programMissing("bun", root).fix).toContain("--runtime node");
	});
});
