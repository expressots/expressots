/**
 * The same requests to a v4 project and to what `upgrade --write` makes of
 * it. An answer that differs is named by a `changed` finding, and what no
 * finding names is the same.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { Rule, UpgradeResult } from "../../src/upgrade/findings";
import { removeProjects } from "./project";
import {
	type Answer,
	answers,
	build,
	cli,
	committed,
	git,
	type Sent,
} from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(670_000);
afterAll(removeProjects);

interface Request extends Sent {
	/** The finding that says the answer differs. */
	differs?: Rule;
	/** What it is in v5, where that has to be exact. */
	v5?: number;
}

const json = (body: unknown): Sent => ({
	path: "",
	method: "POST",
	headers: { "content-type": "application/json" },
	body: JSON.stringify(body),
});
const as = (id: string) => ({ headers: { "x-user": id } });

const FIXTURES: Record<string, Array<Request>> = {
	answers: [
		{ path: "/api/pages/hello", differs: "string-html" },
		{ path: "/api/pages/env" },
		{ path: "/api/pages/any/known" },
		{ path: "/api/pages/any/other", differs: "empty-get" },
		// In production 5.0 answers an error of a handler as v5 does.
		{ path: "/api/pages/missing", v5: 404 },
		{ path: "/api/nowhere", differs: "error-shape" },
		{ path: "/api/pages/name", method: "PUT", v5: 204 },
		{ path: "/api/pages/quiet", method: "PUT" },
		// @Http(204) keeps back what the handler returns, before and after.
		{ path: "/api/pages/silent", method: "POST", v5: 204 },
		{ path: "/api/pages/silent", method: "PUT", v5: 204 },
		{ path: "/api/pages/silent", method: "DELETE", v5: 204 },
		{ ...json({ text: "hi" }), path: "/api/pages/note" },
		{ ...json({}), path: "/api/pages/note", differs: "error-shape" },
		// Over the 2 KB of parse(): refused by both.
		{
			...json({ text: "x".repeat(3000) }),
			path: "/api/pages/note",
			differs: "error-shape",
			v5: 413,
		},
		{ path: "/api/pages/later", method: "POST" },
		{ path: "/api/cart" },
		{ path: "/api/cart" },
		{ path: "/api/fail/not" },
		{ path: "/api/fail", v5: 409 },
		{ path: "/api/fail/count", differs: "express-interceptor", v5: 200 },
		{ path: "/api/audit" },
		{ path: "/api/audit" },
		{ path: "/api/audit/order", method: "POST" },
	],
	routes: [
		{ path: "/api/users" },
		{ path: "/api/users?page=2" },
		{ path: "/api/users?page=x", differs: "error-shape", v5: 400 },
		{ path: "/api/users/search?q=a", headers: { "x-tenant": "t" } },
		{ path: "/api/users/search?q=a&q=b", differs: "param-type", v5: 400 },
		{ path: "/api/users/7" },
		{ path: "/api/users/0", differs: "error-shape", v5: 404 },
		{ path: "/api/users/abc", differs: "param-type", v5: 400 },
		// v4 is told to read no body here, and refuses each.
		{
			...json({ name: "Ada" }),
			path: "/api/users",
			differs: "body-parsing",
			v5: 201,
		},
		{
			...json({ name: "" }),
			path: "/api/users",
			differs: "body-parsing",
			v5: 400,
		},
		{ path: "/api/users/7/import", method: "POST" },
		{
			...json({ name: "Ada" }),
			path: "/api/users/7",
			method: "PUT",
			differs: "body-parsing",
			v5: 204,
		},
		{ path: "/api/users/7/true", method: "PATCH", v5: 204 },
		{ path: "/api/users/7", method: "DELETE" },
		// What was open stays open, and what was guarded stays closed.
		{ path: "/api/admin/health" },
		{ path: "/api/admin/me", differs: "error-shape", v5: 401 },
		{ path: "/api/admin/me", ...as("ann") },
		{ path: "/api/admin/me", ...as("admin") },
		{ path: "/api/admin/dashboard", differs: "guard-status", v5: 401 },
		{
			path: "/api/admin/dashboard",
			...as("ann"),
			differs: "error-shape",
			v5: 403,
		},
		{ path: "/api/admin/dashboard", ...as("admin") },
		{ path: "/api/admin/accounts/ann", differs: "guard-status", v5: 401 },
		{ path: "/api/admin/accounts/ann", ...as("ann") },
		{
			path: "/api/admin/accounts/bob",
			...as("ann"),
			differs: "error-shape",
			v5: 403,
		},
		{ path: "/api/admin/accounts/bob", ...as("admin") },
		{ path: "/api/admin/open/monday", method: "POST" },
		{
			path: "/api/admin/open/sunday",
			method: "POST",
			differs: "guard-status",
			v5: 401,
		},
		{
			path: "/api/admin/open/sunday",
			method: "POST",
			...as("ann"),
			differs: "error-shape",
			v5: 403,
		},
	],
};

/** Every rule that can say `changed`, from the code that reports. */
function changedRules(): Set<string> {
	const folder = path.resolve(__dirname, "../../src/upgrade");
	const found = new Set<string>();
	for (const file of fs.readdirSync(folder)) {
		const text = fs.readFileSync(path.join(folder, file), "utf8");
		for (const [, rule] of text.matchAll(
			/(?:"changed",\s*|level: "changed",\s*rule: )"([a-z0-9-]+)"/g,
		))
			found.add(rule);
	}
	return found;
}

const seen = new Set<string>();

describe.each(Object.entries(FIXTURES))("%s", (name, requests) => {
	let root: string;
	let v4: Array<Answer>;
	let v5: Array<Answer>;
	let written: UpgradeResult;

	beforeAll(async () => {
		root = committed({}, name);
		fs.writeFileSync(path.join(root, ".env"), "GREETING=hello\n");
		expect(build(root)).toEqual([]);
		v4 = await answers(root, requests);
		const { status, json } = cli(root, "--write");
		expect(json).toMatchObject({ ok: true, mode: "write" });
		expect(status).toBe(0);
		written = json;
		for (const { level, rule } of json.findings)
			if (level === "changed") seen.add(rule);
		expect(build(root)).toEqual([]);
		v5 = await answers(root, requests);
	});

	it.each(
		requests.map((one, n) => [`${one.method ?? "GET"} ${one.path}`, n]),
	)("%s (%#)", (_name, n) => {
		const { differs, v5: status } = requests[n as number];
		const shape = ({ status, type, body }: Answer) => ({
			status,
			type,
			body,
		});
		const [before, after] = [v4, v5].map((all) => shape(all[n as number]));
		if (status) expect(after.status).toBe(status);
		if (!differs) return expect(after).toEqual(before);
		expect(after).not.toEqual(before);
		expect(
			written.findings.filter(
				({ level, rule }) => level === "changed" && rule === differs,
			),
		).not.toEqual([]);
	});

	it("compiles in both decorator modes, with nothing left part v4", () => {
		expect(
			build(root, {
				experimentalDecorators: true,
				emitDecoratorMetadata: true,
			}),
		).toEqual([]);
		expect(
			written.modules.flatMap(({ unfinished }) => unfinished ?? []),
		).toEqual([]);
	});

	it("changes nothing the second time", () => {
		git(root, "add", "-A");
		git(root, "commit", "-qm", "v5");
		const { status, json } = cli(root, "--write");
		expect(json).toMatchObject({ ok: true, changes: [], next: [] });
		expect(status).toBe(0);
		expect(git(root, "status", "--porcelain")).toBe("");
	});

	if (name === "answers")
		it("sends the headers of v4's middleware, as the finding says", () => {
			const [before] = v4;
			const [after] = v5;
			for (const header of [
				"access-control-allow-origin",
				"x-content-type-options",
			]) {
				expect(before.headers[header]).toBeDefined();
				expect(after.headers[header]).toBe(before.headers[header]);
			}
			expect(before.headers).toHaveProperty("strict-transport-security");
			expect(after.headers).not.toHaveProperty(
				"strict-transport-security",
			);
			expect(
				written.findings.find(
					({ rule }) => rule === "express-middleware",
				)?.message,
			).toContain("Strict-Transport-Security");
		});
});

it("sees every rule that says `changed` in a fixture", () => {
	expect(
		// A project on both versions: mixed.spec.ts. A .env file: traps.spec.ts.
		// Express's setting on an application of another file: trust-proxy.spec.ts.
		[...changedRules()].filter(
			(rule) =>
				!seen.has(rule) &&
				!["mixed-state", "env-order", "trust-proxy"].includes(rule),
		),
	).toEqual([]);
});
