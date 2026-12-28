/**
 * Controllers that no module of a v5 application lists: which ones the
 * source files hold, and which of them `describe()` does not know.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import ts from "typescript";
import {
	controllersIn,
	findControllers,
	unlistedControllers,
	unlistedWarning,
} from "../../src/check/unlisted";

const names = (source: string): Array<string> =>
	controllersIn(ts, "src/a.ts", source).map((one) => one.name);

describe("controllersIn", () => {
	it("finds v5's controllers, whatever name the file imports them by", () => {
		expect(
			names(`import { controller } from "@expressots/core/next";
@controller("/a") export class A {}
@other() export class B {}
export class C {}`),
		).toEqual(["A"]);
		expect(
			names(`import { controller as c } from "@expressots/core";
@c("/a") class A {}`),
		).toEqual(["A"]);
		expect(
			names(`import * as next from "@expressots/core/next";
@next.controller("/a") class A {}
export const B = next.defineController("/b", { name: "B", routes });`),
		).toEqual(["A", "B"]);
	});

	it("leaves v4's controllers, strings, comments and abstract classes out", () => {
		expect(
			names(`import { inject } from "@expressots/core/next";
import { controller } from "@expressots/adapter-express";
@controller("/a") class A {}`),
		).toEqual([]);
		expect(
			names(`import { controller } from "@expressots/core/next";
// @controller("/a") class A {}
const text = '@controller("/b") class B {}';
@controller("/c") abstract class C {}`),
		).toEqual([]);
	});

	it("names a data-style controller as describe() does", () => {
		const found = controllersIn(
			ts,
			"src/a.ts",
			`import { createModule, defineController } from "@expressots/core/next";
export const M = createModule([defineController("/x", { routes })]);
export const Y = defineController(PREFIX, { routes });
const make = (prefix: string) => defineController(prefix, { routes });`,
		);
		expect(found).toEqual([
			{ name: "defineController(/x)", file: "src/a.ts", line: 2 },
			{ name: "Y", file: "src/a.ts", line: 3, computed: true },
		]);
	});
});

describe("findControllers", () => {
	it("reads files nobody imports, and no test files", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-src-"));
		const write = (file: string, name: string): void => {
			const at = path.join(root, "src", file);
			fs.mkdirSync(path.dirname(at), { recursive: true });
			fs.writeFileSync(
				at,
				`import { controller } from "@expressots/core/next";\n@controller("/")\nexport class ${name} {}\n`,
			);
		};
		try {
			write("report/report.controller.ts", "Report");
			write("contest/contest.controller.ts", "Contest");
			write("report/report.spec.ts", "InSpec");
			write("report/report.e2e-spec.ts", "InE2e");
			write("test/helper.ts", "InTests");
			write("node_modules/x/index.ts", "InPackage");
			expect(
				findControllers(path.join(root, "src"), root, root).map(
					(one) => `${one.name} ${one.file}`,
				),
			).toEqual([
				"Contest src/contest/contest.controller.ts",
				"Report src/report/report.controller.ts",
			]);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});
});

it("finds the same controllers where the project has TypeScript 7", () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-src-"));
	const write = (file: string, text: string): void => {
		fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
		fs.writeFileSync(path.join(root, file), text);
	};
	try {
		write(
			"src/report.controller.ts",
			`import { controller } from "@expressots/core";\n@controller("/")\nexport class Report {}\n`,
		);
		write("node_modules/typescript/package.json", `{ "main": "index.js" }`);
		write("node_modules/typescript/index.js", `exports.version = "7.1.2";`);
		expect(findControllers(path.join(root, "src"), root, root)).toEqual([
			{ name: "Report", file: "src/report.controller.ts", line: 3 },
		]);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

describe("unlistedControllers", () => {
	const cwd = path.resolve("/app");
	const a = { name: "CreateController", file: "src/a/create.ts", line: 2 };
	const b = { name: "CreateController", file: "src/b/create.ts", line: 2 };

	it("tells two of the same name apart by their file", () => {
		const listed = {
			names: ["CreateController"],
			files: [{ name: "CreateController", file: "src/b/create.ts" }],
		};
		expect(unlistedControllers([a, b], listed, cwd)).toEqual([a]);
	});

	it.each([
		"src/a/create.ts",
		`${cwd}/src/a/create.ts`,
		// An ES module's: part of a URL.
		`${cwd}/src/%61/create.ts`,
	])("reads the file describe() gives: %s", (file) => {
		const listed = {
			names: ["CreateController"],
			files: [{ name: "CreateController", file }],
		};
		expect(unlistedControllers([a, b], listed, cwd)).toEqual([b]);
	});

	it("says nothing where the file is not known", () => {
		// Listed, without routes: describe() gives its name alone.
		expect(
			unlistedControllers(
				[a],
				{ names: ["CreateController"], files: [] },
				cwd,
			),
		).toEqual([]);
		expect(
			unlistedControllers(
				[a],
				{
					names: ["CreateController"],
					files: [{ name: "CreateController", file: "" }],
				},
				cwd,
			),
		).toEqual([]);
	});

	it("goes by the file where the name is computed", () => {
		const one = { ...a, name: "Y", computed: true as const };
		const files = [{ name: "defineController(/y)", file: a.file }];
		expect(unlistedControllers([one], { names: [], files }, cwd)).toEqual(
			[],
		);
		expect(
			unlistedControllers([one], { names: [], files: [] }, cwd),
		).toEqual([one]);
	});
});

describe("unlistedWarning", () => {
	it("names the class, the file and the fix", () => {
		expect(unlistedWarning([])).toBeUndefined();
		const controllers = [{ name: "Report", file: "src/r.ts", line: 3 }];
		expect(unlistedWarning(controllers)).toEqual({
			code: "EXP4002",
			summary:
				"Report is in no module of this application, so its routes answer 404.",
			why: expect.stringContaining("not a failure"),
			fix: "Add Report to a createModule([...]), and that module to createApp([...]).",
			controllers,
		});
	});
});
