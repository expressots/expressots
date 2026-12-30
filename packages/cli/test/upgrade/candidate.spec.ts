/**
 * The CLI of a release candidate: what `upgrade --write` puts in package.json,
 * and what the fixes of `check` name, is a range that accepts the candidate.
 */

import * as fs from "node:fs";
import * as path from "node:path";

jest.mock("../../src/utils/version", () => {
	const { range5For } = jest.requireActual("../../src/utils/version");
	const BUNDLE_VERSION = "5.0.0-rc.1";
	return { BUNDLE_VERSION, RANGE_5: range5For(BUNDLE_VERSION), range5For };
});

import { mixedVersions, noCheckRuns } from "../../src/check/run-check";
import { compatInPlaceOfCore } from "../../src/check/v5-failure";
import { install } from "../../src/upgrade/cli";
import { upgrade } from "../../src/upgrade/upgrade";
import { write } from "../../src/upgrade/write";
import { appWith, project, removeProjects } from "./project";
import { committed } from "./running";

jest.setTimeout(180_000);
afterAll(removeProjects);

const RANGE = "^5.0.0-rc.1";
const ALIAS = `npm:@expressots/compat@${RANGE}`;
const THE_OTHERS = `"@expressots/adapter-express" and "@expressots/shared" to "${RANGE}"`;
const FIX = `Set "@expressots/core": "${ALIAS}" in package.json, ${THE_OTHERS}, and install (with npm: npm install "@expressots/core@${ALIAS}").`;

const moduleOf = (name: string) =>
	`import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
@controller("/${name}") export class ${name} { @Get("/") a() { return 1; } }
export const ${name}Module = CreateModule([${name}]);
`;
const files = {
	"package.json": JSON.stringify({
		dependencies: {
			"@expressots/adapter-express": "4.6.4",
			"@expressots/core": "npm:@expressots/compat@4.6.4",
			"@expressots/shared": "^4.6.4",
		},
		devDependencies: { "@expressots/cli": "4.6.4" },
	}),
	"src/a.ts": moduleOf("A"),
	"src/b.ts": moduleOf("B"),
	"src/app.ts": appWith("[AModule, BModule]", {
		before: `import { AModule } from "./a";\nimport { BModule } from "./b";`,
	}),
};

it.each([
	[
		"one module",
		["AModule"],
		{
			"@expressots/adapter-express": RANGE,
			"@expressots/core": ALIAS,
			"@expressots/micro": RANGE,
			"@expressots/shared": RANGE,
		},
		"npm install --legacy-peer-deps",
	],
	[
		"every module",
		[],
		{ "@expressots/core": RANGE, "@expressots/micro": RANGE },
		`npm install "@expressots/core@${RANGE}"`,
	],
])("upgrade --write of %s", async (_name, modules, dependencies, command) => {
	const root = committed(files);
	const { json, plan } = upgrade({ cwd: root, modules, without: [] });
	expect(json.ok).toBe(true);
	expect(install(plan!)).toBe(command);
	await write(plan!);
	const manifest = JSON.parse(
		fs.readFileSync(path.join(root, "package.json"), "utf8"),
	);
	expect(manifest.dependencies).toMatchObject(dependencies);
	expect(manifest.devDependencies).toEqual({ "@expressots/cli": RANGE });
});

it.each([
	["pnpm-lock.yaml", "pnpm install"],
	["yarn.lock", "yarn install"],
	["bun.lock", "bun install"],
])("upgrade --write with %s names %s", (lock, command) => {
	const root = committed({ ...files, [lock]: "" });
	for (const modules of [["AModule"], []]) {
		const { plan } = upgrade({ cwd: root, modules, without: [] });
		expect(install(plan!)).toBe(command);
	}
});

/** A folder with only these packages installed, each by its folder and manifest. */
function installed(
	packages: Record<string, { name: string; version: string }>,
): string {
	const root = fs.mkdtempSync(path.join(project({}), "own-"));
	fs.writeFileSync(path.join(root, "package.json"), "{}");
	for (const [folder, manifest] of Object.entries(packages)) {
		const at = path.join(root, "node_modules/@expressots", folder);
		fs.mkdirSync(at, { recursive: true });
		fs.writeFileSync(
			path.join(at, "package.json"),
			JSON.stringify(manifest),
		);
	}
	return root;
}
const CORE = { name: "@expressots/core", version: "5.0.0-rc.1" };
const COMPAT = { name: "@expressots/compat", version: "5.0.0-rc.1" };
const ADAPTER = { name: "@expressots/adapter-express", version: "4.6.4" };

describe("the fixes of check", () => {
	it("EXP1012: a v4 project whose core is v5", () => {
		const root = installed({ core: CORE });
		const next = path.join(
			root,
			"node_modules/@expressots/core/lib/cjs/next",
		);
		fs.mkdirSync(next, { recursive: true });
		fs.writeFileSync(path.join(next, "app.js"), "");
		expect(noCheckRuns(root)).toMatchObject({ code: "EXP1012", fix: FIX });
	});

	it("EXP4018: an adapter at 4", () => {
		const beside = (core: typeof CORE) =>
			mixedVersions(installed({ core, "adapter-express": ADAPTER }));
		expect(beside(CORE)).toMatchObject({ code: "EXP4018", fix: FIX });
		expect(beside(COMPAT)).toMatchObject({
			code: "EXP4018",
			fix: `Set ${THE_OTHERS} in package.json and install.`,
		});
	});

	it("EXP4022: compat in the place of core", () => {
		const root = installed({ core: COMPAT });
		expect(
			compatInPlaceOfCore(path.join(root, "src/app.ts"), root),
		).toMatchObject({
			code: "EXP4022",
			fix: `Run npm install "@expressots/core@${RANGE}".`,
		});
	});
});
