/**
 * A project on both versions, piece by piece. The commands themselves are run
 * on one in `test/upgrade/mixed.spec.ts`.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { bothHalves, findV4Start, ofHalf } from "../../src/check/both-halves";
import { halfOf } from "../../src/check/v5-loader";
import { v4Half } from "../../src/inspect/v4-routes";
import { callsMethod } from "../../src/utils/v5-wiring";

const failure = (summary: string, more = {}) => ({
	ok: false,
	error: { name: "Error", summary, message: summary, ...more },
});

describe("callsMethod", () => {
	it.each([
		["await v4.getRequestListener()", true],
		["v4\n\t?.getRequestListener ()", true],
		["// v4.getRequestListener()", false],
		["/* v4.getRequestListener() */", false],
		["log('v4.getRequestListener()')", false],
		["v4.getRequestListeners()", false],
		["const f = v4.getRequestListener;", false],
	])("%j: %s", (source, expected) => {
		expect(callsMethod(source, "getRequestListener")).toBe(expected);
	});
});

describe("findV4Start", () => {
	it("prefers the entry point, and leaves tests out", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-half-"));
		const write = (file: string, text: string): void =>
			fs.writeFileSync(path.join(root, "src", file), text);
		const find = () => findV4Start(root, "src", "main");
		try {
			fs.mkdirSync(path.join(root, "src"));
			write("main.ts", "");
			write("a.spec.ts", "v4.getRequestListener();");
			expect(find()).toBeUndefined();
			write("server.ts", "v4.getRequestListener();");
			expect(find()).toEqual({ file: "src/server.ts", isEntry: false });
			write("main.ts", "v4.getRequestListener();");
			expect(find()).toEqual({ file: "src/main.ts", isEntry: true });
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("halfOf", () => {
	const at = (...files: Array<string>): Error =>
		Object.assign(new Error("x"), {
			stack: [
				"Error: x",
				...files.map((f) => `    at f (${f}:1:1)`),
			].join("\n"),
		});
	const CORE = "/p/node_modules/@expressots/core/lib/cjs";
	it.each([
		["v5", at("/p/src/a.ts", `${CORE}/next/container.js`)],
		["v5", at("C:\\p\\core\\lib\\esm\\next\\app.js")],
		["v4", at(`${CORE}/diagnostics/framework-error.js`, `${CORE}/di/a.js`)],
		["v4", at("/p/node_modules/@expressots/adapter-express/lib/cjs/x.js")],
		["v4", at("/p/node_modules/@expressots/compat/lib/cjs/di/a.js")],
		[
			"v5",
			at(
				"/p/node_modules/@expressots/compat/lib/cjs/diagnostics/framework-error.js",
				`${CORE}/next/container.js`,
			),
		],
		[
			"v5",
			at("/p/node_modules/@expressots/core-v5/lib/cjs/next/container.js"),
		],
		["both", at("/p/src/app.ts")],
		["both", "no error at all"],
	])("%s", (half, error) => {
		expect(halfOf(error)).toBe(half);
	});
});

describe("bothHalves", () => {
	const v5 = { ok: true, modules: 1, routes: 2, notCovered: "v4" };

	it("keeps v5's counts, and passes only if both do", () => {
		expect(bothHalves(v5, { ok: true, routes: 3 })).toEqual({
			ok: true,
			modules: 1,
			routes: 2,
			v4: { ok: true, routes: 3 },
		});
		expect(bothHalves(v5, failure("a"))).toEqual({
			ok: false,
			modules: 1,
			routes: 2,
			v4: { ok: false },
			error: { name: "Error", summary: "a", message: "a", half: "v4" },
		});
	});

	it("has both errors where each half has its own", () => {
		const both = bothHalves(failure("a"), failure("b"));
		expect(both.error).toMatchObject({ summary: "a", half: "v5" });
		expect(both.v4?.error).toMatchObject({ summary: "b" });
	});

	it("does not say one error twice", () => {
		const both = bothHalves(
			failure("a", { half: "both" }),
			failure("exited with code 1", { output: "Error: a\n    at x" }),
		);
		expect(both.error).toMatchObject({ summary: "a", half: "both" });
		expect(both.v4?.error?.name).toBe("NotChecked");
	});
});

it("names the half in the first line", () => {
	expect(ofHalf("Check passed in 3 ms", "v4")).toBe(
		"Check of the v4 half passed in 3 ms",
	);
	expect(ofHalf("Check failed: a", "both")).toBe(
		"Check failed in what both halves load: a",
	);
});

describe("v4Half", () => {
	const v5 = [
		{ method: "GET", path: "/users/:id" },
		{ method: "POST", path: "/users/:id" },
	];
	const answered = (method: string, at: string) =>
		v4Half({ ok: true, routes: 1, served: [{ method, path: at }] }, v5)
			.routes?.[0].answeredBy;

	it.each([
		["GET", "/users/:user", ["GET /users/:id"]],
		["GET", "/Users/export", ["GET /users/:id"]],
		["HEAD", "/users/:id", ["GET /users/:id"]],
		["ALL", "/users/:id", ["GET /users/:id", "POST /users/:id"]],
		["DELETE", "/users/:id", undefined],
		["GET", "/users", undefined],
	])("%s %s", (method, at, expected) => {
		expect(answered(method, at)).toEqual(expected);
	});

	it("says so where the project's core lists no routes", () => {
		expect(v4Half({ ok: true, routes: 2 }, v5).notCovered).toMatch(
			/2 routes still on v4.*upgrade it/,
		);
		expect(v4Half({ ok: true, routes: 0 }, v5)).toEqual({ routes: [] });
	});
});
