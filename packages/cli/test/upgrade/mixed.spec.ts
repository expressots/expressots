/**
 * A project that moves in steps: some modules on v5, the others behind it on
 * v4, then the rest. The same requests go to each state. An answer that
 * differs is named by a `changed` finding.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "../../../../scripts/test-support/child-process";
import type { Rule, UpgradeResult } from "../../src/upgrade/findings";
import { RANGE_5 } from "../../src/utils/version";
import { CLI, FIXTURES, removeProjects } from "./project";
import {
	type Answer,
	answers,
	build,
	cli,
	committed,
	git,
	type Sent,
	stopped,
	tree,
} from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_300_000);
afterAll(removeProjects);

interface Request extends Sent {
	/** The finding that says the answer differs once its module is on v5. */
	differs?: Rule;
	/** The same while its module is on v4 and others are not. */
	mixed?: Rule;
}

const as = (id: string) => ({ headers: { "x-user": id } });
const PREFLIGHT = {
	method: "OPTIONS",
	headers: {
		origin: "https://app.example.com",
		"access-control-request-method": "GET",
	},
};
/** On v5 after the first run. */
const MOVED: Array<Request> = [
	{ path: "/api/health" },
	{ path: "/api/users/1" },
	{ path: "/api/users/9" },
	{
		path: "/api/users",
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ name: "Bob" }),
	},
	{ path: "/api/users/1", method: "PATCH" },
	{ path: "/api/users/1", method: "DELETE" },
	{ path: "/api/admin/me", differs: "error-shape" },
	{ path: "/api/admin/me", ...as("ann") },
	{ path: "/api/admin/users", differs: "error-shape" },
	{ path: "/api/admin/users", ...as("ann"), differs: "error-shape" },
	{ path: "/api/admin/users", ...as("admin") },
];
/** Still on v4 after it. */
const STAYING: Array<Request> = [
	{ path: "/api/orders" },
	{ path: "/api/orders/7", method: "POST" },
	{ path: "/api/files", ...as("admin") },
	{ path: "/api/files", ...as("ann"), differs: "error-shape" },
	{ path: "/api/files", differs: "guard-status" },
	{ path: "/api/nowhere", differs: "error-shape" },
	{ ...PREFLIGHT, path: "/api/orders", differs: "express-middleware" },
];
const REQUESTS = [...MOVED, ...STAYING];

/** The fixture's own, not what every test project has. */
const OWN = Object.fromEntries(
	["package.json", "src/main.ts"].map((file) => [
		file,
		fs.readFileSync(path.join(FIXTURES, "mixed", file), "utf8"),
	]),
);
const shape = ({ status, type, body }: Answer) => ({ status, type, body });
const read = (root: string, file: string): string =>
	fs.readFileSync(path.join(root, file), "utf8");

/** Make what blocks a module in v4 go. */
function clear(root: string, file: string): void {
	const at = path.join(root, file);
	fs.writeFileSync(
		at,
		fs
			.readFileSync(at, "utf8")
			.replace(/, response \}/, " }")
			.replace(/@response\(\) res: \{.*?\}\): void/, ")")
			.replace(/res\.json\((.*)\);/, "return $1;"),
	);
	git(root, "commit", "-qam", `clear ${file}`);
}

const expressots = (root: string, ...args: Array<string>) =>
	spawnSync(process.execPath, [CLI, ...args], {
		cwd: root,
		encoding: "utf8",
		env: { ...process.env, NO_COLOR: "1" },
	});

describe("module by module", () => {
	let root: string;
	let v4: Array<Answer>;
	let first: { status: number | null; json: UpgradeResult };
	let mixed: Array<Answer>;

	beforeAll(async () => {
		root = committed(OWN, "mixed");
		expect(build(root)).toEqual([]);
		v4 = await answers(root, REQUESTS);
		first = cli(root, "--write");
		expect(build(root)).toEqual([]);
		mixed = await answers(root, REQUESTS);
	});

	const named = (json: UpgradeResult, rule: Rule | undefined): boolean =>
		json.findings.some(
			(one) => one.level === "changed" && one.rule === rule,
		);

	it("moves what is ready, and says why the rest stays", () => {
		expect(first.json).toMatchObject({ ok: false, mode: "write" });
		expect(first.status).toBe(1);
		expect(
			first.json.modules.map(({ name, status }) => `${name} ${status}`),
		).toEqual([
			"UserModule written",
			"OrderModule blocked",
			"AppModule written",
			"FileModule blocked",
			"AdminModule written",
		]);
		expect(
			first.json.findings
				.filter(({ level }) => level === "blocked")
				.map(({ rule, module }) => `${module} ${rule}`),
		).toEqual([
			"FileModule express-response",
			"OrderModule express-response",
		]);
		expect(
			first.json.findings.find(({ rule }) => rule === "mixed-state")
				?.message,
		).toContain("App keeps OrderModule, FileModule on v4");
		expect(first.json.notes).toEqual([
			expect.stringMatching(/^More may follow for a blocked module/),
			expect.stringContaining(
				"PATCH /api/users/:id, DELETE /api/users/:id",
			),
		]);
		expect(first.json.next).toEqual([
			// A candidate's CLI names npm's flag: candidate.spec.ts.
			`npm install${RANGE_5.includes("-") ? " --legacy-peer-deps" : ""}`,
			"expressots upgrade --write",
		]);
	});

	it("writes both halves", () => {
		for (const file of ["app.ts", "main.ts", "features.ts"])
			expect(read(root, `src/${file}`)).toMatchSnapshot(file);
		const manifest = JSON.parse(read(root, "package.json"));
		expect(Object.keys(manifest.dependencies)).toEqual([
			"@expressots/adapter-express",
			"@expressots/core",
			"@expressots/micro",
		]);
		expect(Object.keys(manifest.devDependencies)).toEqual([
			"@types/express",
		]);
		expect(read(root, "tsconfig.json")).toContain("experimentalDecorators");
	});

	it.each(
		REQUESTS.map((one, n) => [`${one.method ?? "GET"} ${one.path}`, n]),
	)("%s (%#) answers as v4 did, or a finding says how not", (_name, at) => {
		const n = at as number;
		const [before, after] = [v4[n], mixed[n]].map(shape);
		const isPreflight = REQUESTS[n].method === "OPTIONS";
		const differs =
			n < MOVED.length || isPreflight ? REQUESTS[n].differs : undefined;
		if (!differs) return expect(after).toEqual(before);
		expect(named(first.json, differs)).toBe(true);
		if (isPreflight) {
			expect(mixed[n].headers["access-control-max-age"]).toBe("600");
			expect(
				first.json.findings.find(({ rule }) => rule === "mixed-state")
					?.message,
			).toContain("cors() answers the browser's preflight");
		} else expect(after).not.toEqual(before);
	});

	it("leaves no guarded route open", () => {
		for (const [n, { path: at }] of REQUESTS.entries())
			if (/admin|files/.test(at) && !REQUESTS[n].headers)
				expect([401, 403]).toContain(mixed[n].status);
	});

	it("checks both halves, and lists the routes of both", () => {
		const check = expressots(root, "check");
		expect(check.status).toBe(0);
		expect(check.stdout).toMatch(
			/^✔ Check of the v5 half passed in .*\n✔ Check of the v4 half passed in \d+ ms: 2 controllers, 3 routes, /,
		);
		const json = JSON.parse(expressots(root, "check", "--json").stdout);
		expect(json).toMatchObject({
			ok: true,
			modules: 3,
			v4: { ok: true, controllers: 2, routes: 3 },
		});
		expect(json).not.toHaveProperty("notCovered");
		expect(json.v4).not.toHaveProperty("served");

		const text = expressots(root, "inspect").stdout;
		expect(text).toContain("Routes on v4 (3), asked after v5's");
		expect(text).toMatch(/GET +\/api\/orders +OrderController\.\w+\n/);
		const { notCovered, routes, v4 } = JSON.parse(
			expressots(root, "inspect", "--json").stdout,
		);
		expect(notCovered).toBeUndefined();
		// Those of v4 have no guards to read, so they are not among v5's.
		expect(JSON.stringify(routes)).not.toContain("/api/orders");
		expect(v4.routes).toHaveLength(3);
		expect(v4.routes).toContainEqual({
			method: "GET",
			path: "/api/orders",
			controller: "OrderController",
			handler: expect.any(String),
		});
	});

	describe("with one half broken", () => {
		const ORDERS = "src/order/order.controller.ts";
		const HEALTH = "src/health/health.controller.ts";
		const MAIN = "src/main.ts";
		const before = new Map<string, string>();

		const edit = (file: string, change: (text: string) => string): void => {
			const text = read(root, file);
			if (!before.has(file)) before.set(file, text);
			const next = change(text);
			expect(next).not.toBe(text);
			fs.writeFileSync(path.join(root, file), next);
		};
		const failed = (command = "check") => {
			const { status, stdout } = expressots(root, command, "--json");
			expect(status).toBe(1);
			return JSON.parse(stdout);
		};
		const breakV4 = (): void =>
			edit(ORDERS, (text) =>
				text
					.replace(
						/(export class OrderController.*\{)/,
						'$1\n    @need("Mailer") mailer: unknown;',
					)
					.concat(
						'\nimport { inject as need } from "@expressots/core";\n',
					),
			);
		const breakV5 = (): void =>
			edit(HEALTH, (text) =>
				text
					.replace(
						/(export class HealthController.*\{)/,
						"$1\n    private readonly clock = need(class Clock {});",
					)
					.concat(
						'\nimport { inject as need } from "@expressots/core/next";\n',
					),
			);

		afterEach(() => {
			for (const [file, text] of before)
				fs.writeFileSync(path.join(root, file), text);
			before.clear();
		});

		it("says that v4's failed, and lists v5's routes all the same", () => {
			breakV4();
			const text = expressots(root, "check");
			expect(text.status).toBe(1);
			expect(text.stdout).toContain("Check of the v5 half passed");
			expect(text.stderr).toMatch(
				/^Check of the v4 half failed: .*Mailer[^]*Code: EXP1001/,
			);
			expect(failed()).toMatchObject({
				ok: false,
				modules: 3,
				v4: { ok: false },
				error: { half: "v4", code: "EXP1001" },
			});
			const { routes, v4 } = failed("inspect");
			expect(routes.length).toBeGreaterThan(0);
			expect(v4).toEqual({
				error: expect.objectContaining({ code: "EXP1001" }),
			});
			expect(expressots(root, "inspect").stderr).toContain(
				"Its routes are not listed.",
			);
		});

		it("says that v5's failed, and that v4's cannot be checked before", () => {
			breakV5();
			const text = expressots(root, "check");
			expect(text.status).toBe(1);
			expect(text.stdout).toBe("");
			expect(text.stderr).toMatch(
				/^Check of the v5 half failed: HealthController needs Clock[^]*The v4 half was not checked/,
			);
			expect(failed()).toMatchObject({
				ok: false,
				v4: { ok: false, error: { name: "NotChecked" } },
				error: { half: "v5", code: "EXP1001" },
			});
		});

		it("puts a file that is no TypeScript in both", () => {
			edit(ORDERS, (text) => `${text}\nexport const = 1;\n`);
			expect(failed()).toMatchObject({
				v4: { ok: false, error: { name: "NotChecked" } },
				error: { half: "both" },
			});
			expect(expressots(root, "check").stderr).toMatch(
				/^Check failed in what both halves load: [^]*order\.controller\.ts:\d+/,
			);
		});

		it("names getRequestListener() where main.ts calls it only under a condition", () => {
			edit(MAIN, (text) => {
				const changed = text.replace(
					/await (.*getRequestListener\(\))/,
					"process.env.WITH_V4 ? await $1 : undefined",
				);
				expect(changed).not.toBe(text);
				return changed;
			});
			const { status, stderr } = expressots(root, "check");
			expect(status).toBe(1);
			expect(stderr).toMatch(
				/^Check of the v4 half failed: .*src\/main\.ts did not get to getRequestListener\(\) in this check run/,
			);
			expect(stderr).not.toContain("bootstrap()");
			expect(expressots(root, "inspect").stderr).toContain(
				"getRequestListener()",
			);
		});

		it("does not run a main.ts that would listen", () => {
			edit(
				MAIN,
				() => `import "./server"; // getRequestListener()
throw new Error("main.ts ran");
`,
			);
			const { status, stdout, stderr } = expressots(root, "check");
			expect(status).toBe(0);
			expect(stdout + stderr).not.toContain("main.ts ran");
			expect(stdout).toMatch(
				/Not covered: .*App.* src\/main\.ts does not start it with getRequestListener\(\)/,
			);
		});

		it("shows which routes of v4 are answered by v5", () => {
			edit(ORDERS, (text) =>
				text
					.replace('controller("/orders")', 'controller("/users")')
					.replace(/@Get\("\/"\)/, '@Get("/:orderId")'),
			);
			const { v4 } = JSON.parse(
				expressots(root, "inspect", "--json").stdout,
			);
			expect(v4.routes).toContainEqual(
				expect.objectContaining({
					path: "/api/users/:orderId",
					answeredBy: ["GET /api/users/:id"],
				}),
			);
			expect(expressots(root, "inspect").stdout).toContain(
				"v5 answers GET /api/users/:id",
			);
		});
	});

	it("says in openapi, on stderr, what the document misses", () => {
		const line = /Not covered: the routes and providers of App, .*v4/;
		const file = path.join(root, "openapi.json");
		const written = expressots(root, "openapi");
		expect(written.status).toBe(0);
		expect(written.stdout).toContain("Wrote openapi.json");
		expect(written.stdout).not.toContain("Not covered");
		expect(written.stderr).toMatch(line);
		const document = fs.readFileSync(file, "utf8");
		expect(document).toContain("/api/users/{id}");
		expect(document).not.toMatch(/orders|Not covered/);

		const drift = () =>
			expressots(root, "openapi", "--fail-on-drift", "openapi.json");
		const passes = drift();
		expect(passes.status).toBe(0);
		expect(passes.stdout).toContain("matches the application");
		expect(passes.stderr).toMatch(line);

		fs.writeFileSync(file, document.replace("/api/health", "/api/old"));
		const fails = drift();
		expect(fails.status).toBe(1);
		expect(fails.stderr).toMatch(/does not match[^]*Not covered/);
		expect(fails.stderr).toMatch(line);
		fs.rmSync(file);
	});

	it("stops both halves on a signal, v5 first", async () => {
		const { status, output } = await stopped(root);
		if (process.platform === "win32") return;
		expect(output).toMatch(/Users stopped[^]*Orders stopped/);
		expect(status).toBe(0);
	});

	it("changes nothing while nothing more is ready", () => {
		git(root, "add", "-A");
		git(root, "commit", "-qm", "mixed");
		const { status, json } = cli(root, "--write");
		expect(status).toBe(1);
		expect(json).toMatchObject({ written: [], changes: [] });
		expect(git(root, "status", "--porcelain")).toBe("");
	});

	it("moves what became ready into the application that is there", async () => {
		clear(root, "src/order/order.controller.ts");
		const { status, json } = cli(root, "--write");
		expect(json.error).toBeUndefined();
		expect(status).toBe(1);
		expect(json.written).toEqual(
			expect.arrayContaining(["src/app.ts", "src/features.ts"]),
		);
		expect(json.written).not.toContain("src/main.ts");
		expect(json.next).toEqual(["expressots upgrade --write"]);
		expect(read(root, "src/app.ts")).toMatchSnapshot();
		expect(build(root)).toEqual([]);
		const now = await answers(root, REQUESTS);
		for (const [n, { path: at, method }] of REQUESTS.entries())
			if (/orders|files|health/.test(at) && method !== "OPTIONS")
				expect(shape(now[n])).toEqual(shape(v4[n]));
		git(root, "commit", "-qam", "orders");
	});

	it("ends as if everything had moved at once", async () => {
		// Tests of the routes on v5 have got `app` meanwhile.
		const test = path.join(root, "test/app.check.ts");
		fs.writeFileSync(
			test,
			`${read(root, "test/app.check.ts").replace("{ App }", "{ App, app }")}
export const v5App = () => createTestApp(app);
`,
		);
		clear(root, "src/file/file.module.ts");
		const { status, json } = cli(root, "--write");
		expect(json.error).toBeUndefined();
		expect(status).toBe(0);
		expect(named(json, "mixed-state")).toBe(false);
		expect(read(root, "src/app.ts")).toMatchSnapshot("app.ts");
		expect(read(root, "src/main.ts")).toMatchSnapshot("main.ts");
		expect(read(root, "test/app.check.ts")).toContain(
			'import { app } from "../src/app";',
		);
		expect(read(root, "test/app.check.ts")).not.toContain("App)");
		expect(build(root)).toEqual([]);
		const v5 = await answers(root, REQUESTS);
		for (const [n, { differs }] of REQUESTS.entries())
			if (differs) expect(named(json, differs)).toBe(true);
			else expect(shape(v5[n])).toEqual(shape(v4[n]));
		git(root, "add", "-A");
		git(root, "commit", "-qm", "v5");

		// v4's authenticator goes by hand, as the finding says.
		fs.rmSync(path.join(root, "src/header-auth.provider.ts"));
		const authenticator = path.join(root, "src/header.authenticator.ts");
		fs.writeFileSync(
			authenticator,
			fs
				.readFileSync(authenticator, "utf8")
				.replace(/import type .*/, "type Account = { id: string };"),
		);
		git(root, "commit", "-qam", "no v4 authenticator");
		const clean = cli(root, "--write");
		expect(clean.json.notes).toEqual([
			expect.stringMatching(/^Install before anything else/),
		]);
		expect(clean.status).toBe(0);
		expect(read(root, "package.json")).not.toMatch(/express"|adapter/);
		expect(read(root, "tsconfig.json")).not.toMatch(/Decorator/);
		git(root, "commit", "-qam", "clean");
		expect(cli(root, "--write").json).toMatchObject({ changes: [] });
		expect(git(root, "status", "--porcelain")).toBe("");
		expect(Object.values(tree(root)).join("")).not.toContain("AppExpress");
	});
});
