/** `upgrade` on whole v4 projects: the template, and the patterns of `examples/`. */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as path from "node:path";
import {
	CLI,
	TEMPLATES,
	contents,
	fixture,
	project,
	removeProjects,
	rules,
	run,
} from "./project";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(130_000);
afterAll(removeProjects);

const cli = (cwd: string, ...args: Array<string>) =>
	spawnSync(process.execPath, [CLI, "upgrade", ...args], {
		cwd,
		encoding: "utf8",
		env: { ...process.env, NO_COLOR: "1" },
	});

it.each(["application", "application-with-events"])(
	"finds templates/%s ready",
	(name) => {
		const report = run(project({}, path.join(TEMPLATES, name), {}));
		expect(report.modules).toMatchObject([
			{ name: "AppModule", status: "ready" },
		]);
		expect(rules(report.findings)).toEqual([
			"changed agents-file",
			// `expressots new` writes the preset that reads them.
			"changed body-parsing",
			"changed v4-test",
		]);
		// The first names the second, which the project does not have.
		expect(
			report.findings.find(({ rule }) => rule === "agents-file")?.fix,
		).toMatch(/AGENTS\.md and docs\/agents\.md.*templates\/v5-preview$/);
		expect(report).toMatchObject({
			ok: true,
			next: ["expressots upgrade --write"],
		});
	},
);

describe("the api preset", () => {
	it("blocks on what v5 has no middleware for, and names what replaces the rest", () => {
		const { ok, modules, findings } = run(fixture("preset"));
		expect(ok).toBe(false);
		expect(modules).toMatchObject([{ status: "blocked" }]);
		expect(findings).toMatchObject([
			{
				level: "blocked",
				rule: "express-middleware",
				module: "*",
				file: "src/app.ts",
				line: 15,
				message: expect.stringContaining(
					'applies the preset "api": rate limit (100 a minute)',
				),
				fix: expect.stringContaining("--without rate-limit"),
			},
			{ rule: "error-shape" },
			{
				rule: "middleware-dropped",
				message: expect.stringContaining(
					"request logging, compression",
				),
			},
			{
				level: "changed",
				rule: "express-middleware",
				message: expect.stringContaining(
					"helmet, CORS. secureHeaders() and cors() of @expressots/micro/middleware",
				),
			},
		]);
	});

	it("accepts a loss named with --without, and still lists it", () => {
		const { ok, findings } = run(fixture("preset"), {
			without: ["rateLimit"],
		});
		expect(ok).toBe(true);
		expect(
			findings.find(({ rule }) => rule === "middleware-dropped")?.message,
		).toContain("rate limit (100 a minute)");
	});
});

describe("an auth provider", () => {
	const authenticator = {
		"src/header.authenticator.ts": `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton()
export class HeaderAuthenticator implements Authenticator {
    authenticate(request: Request) {
        const id = request.headers.get("x-user");
        return id ? { details: { id }, roles: [] } : undefined;
    }
}
`,
	};

	it("blocks only the modules with guards, and is never rewritten", () => {
		const { findings } = run(fixture("auth"));
		expect(
			findings.map(({ level, rule, module }) => [level, rule, module]),
		).toEqual([
			["blocked", "no-v5-form", "AdminModule"],
			["blocked", "string-token", "*"],
			["blocked", "auth-provider", "AdminModule"],
			["changed", "guard-status", "AdminModule"],
			// permissionHierarchy
			["changed", "auth-provider", "*"],
		]);
		expect(findings[2]).toMatchObject({
			file: "src/header-auth.provider.ts",
			line: 14,
		});
	});

	it("is satisfied by one class that implements v5's Authenticator", () => {
		const { findings } = run(fixture("auth", authenticator));
		expect(rules(findings)).not.toContain("blocked auth-provider");
	});
});

it("rewrites routes, guards and interceptors whole", () => {
	const root = fixture("routes");
	const { ok, modules, findings } = run(root);
	expect(ok).toBe(true);
	// Nothing is left part v4.
	expect(
		modules.map(({ name, status, unfinished }) => [
			name,
			status,
			unfinished,
		]),
	).toEqual([
		["UserModule", "ready", undefined],
		["AdminModule", "ready", undefined],
	]);
	// Every answer that differs between the two versions, and nothing else.
	expect(
		findings.map(({ rule, file, line }) => `${rule} ${file}:${line}`),
	).toEqual([
		"express-interceptor src/admin.controller.ts:22",
		"express-interceptor src/admin.controller.ts:28",
		"guard-status src/admin.controller.ts:29",
		"express-interceptor src/admin.controller.ts:34",
		"guard-status src/admin.controller.ts:36",
		"express-interceptor src/admin.controller.ts:41",
		"guard-status src/admin.controller.ts:42",
		"body-parsing src/app.ts:15",
		"auth-provider src/header-auth.provider.ts:8",
		"legacy-decorators src/header-auth.provider.ts:8",
		"auth-provider src/header-auth.provider.ts:15", // isInRole()
		"auth-provider src/header.authenticator.ts:4", // isAuthenticated()
		"param-type src/user.controller.ts:30",
		"param-type src/user.controller.ts:36",
		"param-type src/user.controller.ts:58",
	]);
});

it("keeps a controller with data per request, and says so", () => {
	const { ok, findings } = run(fixture("controller-state"));
	expect(ok).toBe(true);
	expect(findings).toHaveLength(1);
	expect(findings[0]).toMatchObject({
		level: "changed",
		rule: "controller-state",
		file: "src/cart.controller.ts",
		message: expect.stringContaining(
			"CartController keeps data in `items` and `count`",
		),
	});
});

it("follows a per-request class through what injects it", () => {
	const { findings } = run(fixture("request-scope"));
	expect(
		findings.map(({ level, rule, file }) => [level, rule, file]),
	).toEqual([
		["blocked", "request-scope", "src/user-created.handler.ts"],
		["blocked", "request-scope", "src/warm-cache.ts"],
		["changed", "request-scope", "src/audit-trail.ts"],
		["changed", "request-scope", "src/audit.service.ts"],
	]);
	// The fix names the class that keeps the data, not the one between.
	expect(findings[0].message).toContain("injects AuditService");
	expect(findings[0].fix).toContain("Mark AuditTrail @provideSingleton()");
	expect(findings[1].message).toContain("WarmCache has bootstrap()");
});

describe("several modules", () => {
	it("prints one JSON object, exits 1, and writes nothing", () => {
		const root = fixture("shop");
		const before = contents(root);
		const result = cli(root, "--json");
		expect(result.stderr).toBe("");
		expect(JSON.parse(result.stdout)).toMatchSnapshot();
		expect(result.stdout.trim().split("\n")).toHaveLength(1);
		expect(result.status).toBe(1);
		expect(contents(root)).toEqual(before);
	});

	it("prints the same facts as text", () => {
		const result = cli(fixture("shop"));
		expect(result.stdout).toMatchSnapshot();
		expect(result.status).toBe(1);
	});

	it("reports the modules named, and treats the others as staying on v4", () => {
		const { modules, findings } = run(fixture("shop"), {
			modules: ["WelcomeModule"],
		});
		expect(modules).toEqual([
			{
				name: "WelcomeModule",
				status: "ready",
				files: [
					"src/welcome/welcome.controller.ts",
					"src/welcome/welcome.module.ts",
				],
			},
		]);
		expect(rules(findings)).toEqual([
			"changed body-parsing",
			"changed mixed-state",
			"changed v4-test",
		]);
	});

	it("exits 0 when nothing is left by hand", () => {
		const result = cli(fixture("shop"), "WelcomeModule", "--json");
		expect(JSON.parse(result.stdout)).toMatchObject({
			ok: true,
			next: ["expressots upgrade WelcomeModule --write"],
		});
		expect(result.status).toBe(0);
	});
});
