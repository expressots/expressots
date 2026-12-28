import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { projectApi } from "../../src/utils/project-api";

const CORE = "@expressots/core";
const ADAPTER = "@expressots/adapter-express";
const V5 = { api: "v5", coreImport: CORE };
const V5_IN_4_6 = { api: "v5", coreImport: `${CORE}/next` };
const V4 = { api: "v4" };

let root: string;
const put = (file: string, json: object): void => {
	fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
	fs.writeFileSync(path.join(root, file), JSON.stringify(json));
};
const install = (name: string, version: string): void =>
	put(`node_modules/${CORE}/package.json`, { name, version });

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-api-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("projectApi", () => {
	it.each([
		["core 5", { [CORE]: "^5.0.0" }, undefined, V5],
		["core 5, exact", { [CORE]: "5.1.0" }, undefined, V5],
		["a prerelease of 5", { [CORE]: "5.0.0-next.1" }, undefined, V5],
		[
			"core with the adapter",
			{ [CORE]: "^5.0.0", [ADAPTER]: "^5.0.0" },
			undefined,
			V4,
		],
		["the adapter alone", { [ADAPTER]: "^5.0.0" }, undefined, V4],
		["core 4.6", { [CORE]: "^4.6.0" }, undefined, V4],
		["compat", { [CORE]: "npm:@expressots/compat@^5.0.0" }, undefined, V4],
		["the preview on 4.6", { [CORE]: "^4.6.0" }, "v5", V5_IN_4_6],
		[
			"the preview with both, on 5",
			{ [CORE]: "^5.0.0", [ADAPTER]: "^5.0.0" },
			"v5",
			V5,
		],
		[
			"the preview on compat",
			{ [CORE]: "npm:@expressots/compat@^5.0.0", [ADAPTER]: "^5.0.0" },
			"v5",
			V5_IN_4_6,
		],
		[
			"core of no known version",
			{ [CORE]: "latest" },
			undefined,
			V5_IN_4_6,
		],
	])("%s", (_what, dependencies, preview, expected) => {
		put("package.json", { dependencies });
		expect(projectApi({ preview }, root)).toEqual(expected);
	});

	it("goes by the installed core, not by the range", () => {
		put("package.json", { dependencies: { [CORE]: "file:core.tgz" } });
		install(CORE, "5.0.0");
		expect(projectApi(undefined, root)).toEqual(V5);
		install("@expressots/compat", "5.0.0");
		expect(projectApi(undefined, root)).toEqual(V4);
	});

	// The sources of 5.0 have the number of 4.6 until the release.
	it("goes by the entry points of core where its number is below 5", () => {
		put("package.json", { dependencies: { [CORE]: "file:core.tgz" } });
		const installed = (name: string, exports: object): void =>
			put(`node_modules/${CORE}/package.json`, {
				name,
				version: "4.6.3",
				exports,
			});
		installed(CORE, { ".": {}, "./next": {} });
		expect(projectApi(undefined, root)).toEqual(V5);
		installed(CORE, { ".": {}, "./di": {}, "./next": {} });
		expect(projectApi(undefined, root)).toEqual(V4);
		installed("@expressots/compat", { ".": {}, "./di": {}, "./next": {} });
		expect(projectApi(undefined, root)).toEqual(V4);
		expect(projectApi({ preview: "v5" }, root)).toEqual(V5_IN_4_6);
	});

	it("finds the package.json of the workspace above", () => {
		put("package.json", { dependencies: { [ADAPTER]: "^5.0.0" } });
		put("apps/api/package.json", { name: "api" });
		expect(projectApi(undefined, path.join(root, "apps/api"))).toEqual(V4);
	});

	it("does not guess where neither package is listed", () => {
		put("package.json", { dependencies: { express: "^5" } });
		const project = projectApi(undefined, root);
		expect(project).toMatchObject({
			api: "unknown",
			why: expect.stringContaining(ADAPTER),
			fix: expect.stringContaining(`Install ${CORE}`),
		});
	});

	// npm keeps compat in the place of core 5 after an upgrade (EXP4022).
	it.each([
		["^5.0.0", V5],
		["latest", V5_IN_4_6],
		["workspace:*", V5_IN_4_6],
		["file:../packs/expressots-core-5.0.0.tgz", V5_IN_4_6],
		["file:../packs/expressots-compat-5.0.0.tgz", V4],
		["npm:@expressots/compat@^5.0.0", V4],
		["workspace:@expressots/compat@*", V4],
		["file:vendor/compat", V4],
		["link:vendor/compat", V4],
		["file:core.tgz", V4],
		["catalog:", V4],
	])("goes by the range %s where compat is installed", (range, expected) => {
		put("package.json", { dependencies: { [CORE]: range } });
		put("vendor/compat/package.json", { name: "@expressots/compat" });
		install("@expressots/compat", "5.0.0");
		expect(projectApi(undefined, root)).toEqual(expected);
	});

	it("goes by the alias where core 5 is still installed", () => {
		put("package.json", {
			dependencies: { [CORE]: "npm:@expressots/compat@^5.0.0" },
		});
		install(CORE, "5.0.0");
		expect(projectApi(undefined, root)).toEqual(V4);
	});
});
