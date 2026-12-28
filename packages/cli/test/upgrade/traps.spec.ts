/**
 * What an upgrade could open without a word, one trap in each module of one
 * v4 project. Every route of it is asked by every kind of caller, before and
 * after `upgrade --write`. A status that differs has to be named by a
 * finding, and one that lets a caller in, with the route itself.
 *
 * A new trap needs no test: add its file to `fixtures/traps/src/traps`, and
 * list its module in `app.ts`.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { UpgradeResult } from "../../src/upgrade/findings";
import { Project } from "../../src/upgrade/project";
import { authRules, refusesItself, roleRules } from "../../src/upgrade/roles";
import {
	appWith,
	FIXTURES,
	fixture,
	project,
	removeProjects,
	run,
} from "./project";
import { type Answer, answers, build, cli, committed, git } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(850_000);
afterAll(removeProjects);

const CALLERS: Record<string, Record<string, string>> = {
	anonymous: {},
	member: { "x-user": "ann" },
	admin: { "x-user": "admin" },
	"suspended admin": { "x-user": "eve" },
	"locked member": { "x-user": "sue" },
	banned: { "x-user": "mallory" },
	"session only": { "x-session": "s1" },
};
/** What each path parameter is tried with. */
const VALUES = ["1", "secret"];
const WITHOUT = "workspace,desk-key,lounge,vault,stamp,hidden,moved,unpaid";

const TRAPS = path.join(FIXTURES, "traps/src/traps");
const PACKAGE = {
	"package.json": `{ "name": "traps", "private": true, "dependencies": { "zod": "^4.0.0" } }\n`,
	".env": "DOOR=open\n",
	// A guarded class of another package, as built.
	"node_modules/staffed/package.json": `{ "name": "staffed", "version": "1.0.0", "main": "index.js", "types": "index.d.ts" }`,
	"node_modules/staffed/index.d.ts": "export declare class Staffed {}\n",
	"node_modules/staffed/index.js": `const { injectable, RequireRoles } = require("@expressots/core");
class Staffed {}
injectable()(Staffed);
RequireRoles("admin")(Staffed);
exports.Staffed = Staffed;
`,
};

interface Asked {
	method: string;
	path: string;
	headers: Record<string, string>;
	caller: string;
}

/** Every route the files write out, with values in its path, from every caller. */
function requests(): Array<Asked> {
	const asked = new Map<string, Asked>();
	for (const file of fs.readdirSync(TRAPS)) {
		const text = fs.readFileSync(path.join(TRAPS, file), "utf8");
		for (const part of text.split("@controller(").slice(1)) {
			const base = /^"([^"]*)"/.exec(part)![1];
			for (const [, method, own] of part.matchAll(
				/@(Get|Post|Put|Patch|Delete)\("([^"]*)"/g,
			))
				for (const value of VALUES)
					for (const [caller, headers] of Object.entries(CALLERS)) {
						const at = `/api${base}${own}`
							.replace(/:\w+/g, value)
							.replace(/\/$/, "");
						asked.set(`${method} ${at} ${caller}`, {
							method: method.toUpperCase(),
							path: at,
							headers,
							caller,
						});
					}
		}
	}
	return [...asked.values()];
}

/** Whether a finding names the route of a request. */
function names(message: string, { method, path }: Asked): boolean {
	return (message.match(/\b[A-Z]+ \/api[\w/:.-]*\w/g) ?? []).some((route) => {
		const [of, pattern] = route.split(" ");
		return (
			of === method &&
			new RegExp(`^${pattern.replace(/:\w+/g, "[^/]+")}$`).test(path)
		);
	});
}

/** Whether a finding that lists many routes explains this difference, and does not hide what another has to say. */
function explains(message: string, { caller }: Asked, v4: number): boolean {
	if (message.includes("getUser() throws")) return caller === "banned";
	// Another kind of caller, whom v4 did not know there.
	return !message.includes("v5 has one Authenticator") || v4 === 401;
}

/** The differences no finding names. */
function unnamed(
	asked: ReadonlyArray<Asked>,
	before: ReadonlyArray<Answer>,
	after: ReadonlyArray<Answer>,
	{ findings }: UpgradeResult,
): Array<string> {
	return asked.flatMap((one, n) => {
		const [{ status: v4 }, { status: v5 }] = [before[n], after[n]];
		if (v4 === v5) return [];
		const isNamed = findings.some(
			({ message, file, rule }) =>
				(names(message, one) && explains(message, one, v4)) ||
				// 403 became 401, for the anonymous: still nobody gets in.
				(v5 >= 400 &&
					rule === "guard-status" &&
					fs
						.readFileSync(path.join(TRAPS, "../..", file), "utf8")
						.includes(`"/${one.path.split("/")[2]}"`)),
		);
		return isNamed
			? []
			: [`${one.method} ${one.path} (${one.caller}): ${v4}, now ${v5}`];
	});
}

describe("every trap", () => {
	const asked = requests();
	let root: string;
	let v4: Array<Answer>;
	let written: ReturnType<typeof cli>;
	let after: Array<Answer>;
	const blocked = () =>
		written.json.modules
			.filter(({ status }) => status === "blocked")
			.map(({ name }) => name)
			.sort();

	beforeAll(async () => {
		root = committed(PACKAGE, "traps");
		expect(build(root)).toEqual([]);
		v4 = await answers(root, asked);
		written = cli(root, "--write", "--without", WITHOUT);
		expect(written.json.error).toBeUndefined();
		expect(build(root)).toEqual([]);
		after = await answers(root, asked);
	});

	it("is in the way on v4: each guard and check of it refuses someone", () => {
		const refused = new Set(
			asked.flatMap(({ path }, n) =>
				v4[n].status >= 300 ? [path.split("/")[2]] : [],
			),
		);
		expect([...refused].sort()).toEqual(
			[
				"account agreed aliased cast chosen dashboard decided desk door hidden locked lounge made mixin moved orders packaged pages picked reports same secret staff stamped together twin typed unpaid vault",
			].flatMap((names) => names.split(" ")),
		);
	});

	it("is blocked, or a finding names every status that differs", () => {
		expect(unnamed(asked, v4, after, written.json)).toEqual([]);
		// The rule sees differences: these are named, not absent.
		expect(
			unnamed(asked, v4, after, { ...written.json, findings: [] }),
		).not.toEqual([]);
	});

	/** A route may be named for another reason too, which would hide that its own is not. */
	it.each([
		["locked member", "/api/account", 401, 200, "isAuthenticated()"],
		["banned", "/api/stamped", 401, 200, "getUser() throws"],
		["member", "/api/door/1", 403, 200, "process.env"],
	])(
		"lets the %s into %s (%i, now %i) and says %s",
		(caller, path, was, now, why) => {
			const n = asked.findIndex(
				(one) => one.caller === caller && one.path === path,
			);
			expect([v4[n].status, after[n].status]).toEqual([was, now]);
			expect(
				written.json.findings.filter(
					({ message }) =>
						message.includes(why) && names(message, asked[n]),
				),
			).toHaveLength(1);
		},
	);

	it("keeps on v4 what would answer another way, and nothing else", () => {
		expect(written.status).toBe(1);
		expect(blocked()).toEqual([
			"AliasedModule",
			"CastModule",
			"ChosenModule",
			"DashboardModule",
			"DecidedModule",
			"LockedModule",
			"MadeModule",
			"MixinModule",
			"PackagedModule",
			"PageModule",
			"PickedModule",
			"ReportModule",
			"SameModule",
			"SecretModule",
			"TurnoverModule",
			"TwinModule",
			"TypedModule",
		]);
	});

	it("never writes public: true behind a middleware that refuses callers", () => {
		const text = (name: string) =>
			fs.readFileSync(path.join(root, `src/traps/${name}.ts`), "utf8");
		for (const name of ["gated", "orders", "two-ways", "vault"])
			expect(text(name)).not.toContain("public");
		expect(text("stamped")).toContain("public: true");
	});

	it("moves each route once its fix is made, and gives the same answers", async () => {
		const edit = (file: string, from: string, to: string): void => {
			const at = path.join(root, "src", file);
			const text = fs.readFileSync(at, "utf8");
			expect(text).toContain(from);
			fs.writeFileSync(at, text.replace(from, to));
		};
		const fixes = written.json.findings.map(({ fix }) => fix).join("\n");
		// Word for word: the lists change, the imports stay.
		for (const [first, second, module, file] of [
			["DraftController", "PageController", "PageModule", "pages"],
		]) {
			expect(fixes).toContain(
				`List ${first} before ${second} in ${module}, and leave the imports as they are`,
			);
			edit(
				`traps/${file}.ts`,
				`[${second}, ${first}]`,
				`[${first}, ${second}]`,
			);
		}
		expect(fixes).toContain("Delete OpenController.open, which v4 never");
		// v4 never answered these: an upgrade opens none of them.
		for (const [controller, name, file] of [
			["TurnoverController", "turnover", "turnover"],
			["ExportController", "export", "twin"],
			["LatestController", "latest", "typed"],
		]) {
			expect(fixes).toContain(
				`Delete ${controller}.${name}: it never answered on v4. If it should answer, put both methods in one controller, this one first, and look at its guards`,
			);
			edit(
				`traps/${file}.ts`,
				`    @Get("/${name}")\n    ${name}() {\n        return { from: "${name}" };\n    }\n`,
				"",
			);
		}
		edit(
			"traps/same.ts",
			`    @Get("/:id")\n    open() {\n        return { from: "open" };\n    }\n`,
			"",
		);
		edit("traps/secret.ts", "    @NotSecret()\n", "");
		edit(
			"traps/secret.ts",
			"        return { name };",
			`        if (name === "secret") throw Object.assign(new Error("Not for you"), { statusCode: 451 });\n        return { name };`,
		);
		// What the finding says to write, where it says to write it.
		const dashboard = written.json.findings.find(
			({ message, rule }) =>
				rule === "unknown-code" &&
				message.startsWith("DashboardController extends Pages"),
		)!;
		expect(dashboard.message).toContain(
			"on GET /api/dashboard, GET /api/dashboard/audit",
		);
		const [, onClass] = /right above `class`: (.*?)\. /.exec(
			dashboard.fix,
		)!;
		const [, onAudit] =
			/Write (\S+) on DashboardController\.audit\(\)/.exec(
				dashboard.fix,
			)!;
		edit(
			"traps/dashboard.ts",
			"export class DashboardController extends Pages {",
			`${onClass}\nexport class DashboardController {`,
		);
		edit(
			"traps/dashboard.ts",
			"    override audit()",
			`    ${onAudit}\n    audit()`,
		);
		// A base class: its guard, on the controller itself.
		for (const [name, base] of [
			["Mixin", "Guarded(Plain)"],
			["Made", "make()"],
			["Picked", "bases.Staff"],
			["Aliased", "Aliased"],
			["Cast", "(Staff as any)"],
			["Chosen", "(isStrict ? Staff : Plain)"],
			["Packaged", "Staffed"],
		]) {
			const { message, fix } = written.json.findings.find(
				(one) =>
					one.level === "blocked" &&
					one.message.startsWith(`${name}Controller extends `),
			)!;
			// Read, or named with what to look for.
			expect(`${message} ${fix}`).toContain("RequireRoles");
			expect(fix).toContain(`${name}Controller itself`);
			edit(
				"traps/bases.ts",
				`export class ${name}Controller extends ${base} {`,
				`@RequireRoles("admin")\nexport class ${name}Controller {`,
			);
		}
		edit(
			"traps/bases.ts",
			"{ CreateModule }",
			"{ CreateModule, RequireRoles }",
		);
		for (const line of [
			'import { Staffed } from "staffed";\n',
			'import { Aliased, bases, Guarded, make, Plain, Staff } from "../bases";\n',
			"const isStrict = true;\n",
		])
			edit("traps/bases.ts", line, "");
		// A helper: what it did, in its place.
		edit("traps/helped.ts", "lock(LockedController);\n", "");
		edit(
			"traps/helped.ts",
			'@controller("/locked")',
			'@RequireRoles("admin")\n@controller("/locked")',
		);
		edit(
			"traps/helped.ts",
			"RequireAuthentication,",
			"RequireAuthentication, RequireRoles,",
		);
		edit("traps/helped.ts", "import { decide, lock }", "import { decide }");
		fs.writeFileSync(
			path.join(root, "src/helpers.ts"),
			"export const decide = (isOk: boolean): boolean => isOk;\n",
		);
		fs.rmSync(path.join(root, "src/bases.ts"));
		git(root, "add", "-A");
		git(root, "commit", "-qm", "fixes");
		expect(build(root)).toEqual([]);
		const mixed = await answers(root, asked);
		const { json, status } = cli(root, "--write", "--without", WITHOUT);
		expect(json.error).toBeUndefined();
		expect(
			json.findings.filter(({ level }) => level === "blocked"),
		).toEqual([]);
		expect(json).toMatchObject({ ok: true });
		expect(status).toBe(0);
		expect(build(root)).toEqual([]);
		const last = await answers(root, asked);
		// The fixes change no answer of v4, and v5 gives those of v4.
		const said = (all: Array<Answer>) =>
			all.map(({ status, body }, n) => {
				const { from } = Object(body) as { from?: string };
				return `${asked[n].method} ${asked[n].path} ${asked[n].caller}: ${status} ${from}`;
			});
		expect(said(mixed)).toEqual(said(after));
		expect(unnamed(asked, mixed, last, json)).toEqual([]);

		// What getUser() refused on an open route, refused as its fix says:
		// for that caller, before any guard, however the path is written.
		const { fix } = written.json.findings.find(({ message }) =>
			message.includes("getUser() throws"),
		)!;
		const [, options] = /(\{ public: true, middleware: \[refuse\] \})/.exec(
			fix,
		)!;
		const [, refuse] = /(const refuse: .*? : next\(\)),/.exec(fix)!;
		edit("traps/stamped.ts", "{ public: true }", options);
		edit(
			"traps/stamped.ts",
			"@controller(",
			`import type { Middleware } from "@expressots/micro";
const isRefused = (request: Request) => request.headers.get("x-user") === "mallory";
${refuse};
@controller(`,
		);
		expect(build(root)).toEqual([]);
		const paths = ["/api/stamped", "/api/STAMPED/", "/API/Stamped"];
		const open = await answers(
			root,
			paths.flatMap((path) => [
				{ path, headers: CALLERS.banned },
				{ path, headers: CALLERS.anonymous },
			]),
		);
		expect(open.map(({ status }) => status)).toEqual([
			401, 200, 401, 200, 401, 200,
		]);
	});
});

describe("a project without an Authenticator", () => {
	const guards = /setupAuthorizationForExpress\(.*\n/;
	const app = fs
		.readFileSync(path.join(FIXTURES, "traps/src/app.ts"), "utf8")
		.replace(guards, "\n")
		.replace(
			/configContainer\(\[[^\]]*\]/,
			"configContainer([OrderModule]",
		);

	it("waits while its routes would be open, and names them", () => {
		const root = committed(
			{
				"src/app.ts": app,
				"src/header.authenticator.ts": "export {};\n",
				"src/traps/orders.ts": fs
					.readFileSync(path.join(TRAPS, "orders.ts"), "utf8")
					.replace(/ {4}@RequireAuthentication\(\)\n/, ""),
			},
			"traps",
		);
		for (const file of fs.readdirSync(path.join(root, "src/traps")))
			if (file !== "orders.ts")
				fs.rmSync(path.join(root, "src/traps", file));
		fs.writeFileSync(
			path.join(root, "src/app.ts"),
			app.replace(/import .*traps\/(?!orders).*\n/g, ""),
		);
		git(root, "add", "-A");
		git(root, "commit", "-qm", "one module");
		const { status, json } = cli(root, "--write", "--without", WITHOUT);
		expect(json.error).toBeUndefined();
		expect(status).toBe(1);
		expect(json.written).toEqual([]);
		expect(git(root, "status", "--porcelain")).toBe("");
		expect(
			json.findings.find(({ level }) => level === "blocked"),
		).toMatchObject({
			rule: "auth-provider",
			module: "OrderModule",
			message: expect.stringContaining(
				"(GET /api/orders, GET /api/orders/:id, POST /api/orders, GET /api/orders/:id/history)",
			),
		});
	});
});

it("says which middleware it means without --without", () => {
	const { findings } = run(fixture("traps", PACKAGE));
	const lost = findings.filter(({ rule }) => rule === "express-middleware");
	expect(
		lost.map(({ message }) => /`(\w+)`/.exec(message)?.[1]).sort(),
	).toEqual(
		"deskKey hidden lounge moved stamp unpaid vault workspace".split(" "),
	);
	for (const { message } of lost)
		expect(
			/looks like authentication|without passing it on/.exec(
				message,
			)?.[0],
		).toBe(
			message.includes("stamp")
				? undefined
				: /hidden|moved|unpaid/.test(message)
					? "without passing it on"
					: "looks like authentication",
		);
});

it("knows a look in the list of roles from a rule", () => {
	const plain = [
		"async (role: string) => roles.includes(role)",
		"async (role: string) => { return (user.roles ?? []).includes(role); }",
		"(role: string) => Promise.resolve(set.has(role))",
		"async (role: string) => user.role === role",
		"async (role: string) => user.maybe?.includes(role) ?? false",
		"async () => false",
		"lookup",
	];
	const more = [
		"async (role: string) => !user.isSuspended && roles.includes(role)",
		'async (role: string) => roles.includes(role) || roles.includes("root")',
		"async (role: string) => { if (user.isSuspended) return false; return roles.includes(role); }",
		"async (role: string) => user.active.includes(role)",
		"async (role: string) => roles.includes(role.toLowerCase())",
		"async () => true",
	];
	const root = project({
		"src/app.ts": appWith("[]"),
		"src/roles.ts": `class User {
	roles: Array<string> = []; role = ""; maybe?: Array<string>; isSuspended = false;
	get active(): Array<string> { return this.isSuspended ? [] : this.roles; }
}
const user = new User();
const { roles } = user;
const set = new Set(roles);
async function lookup(role: string) { return roles.includes(role); }
export const all = [
${[...plain, ...more].map((code) => `	{ isInRole: ${code} },`).join("\n")}
];
`,
	});
	const { found, rules } = roleRules(Project.open(root));
	expect(found).toBe(plain.length + more.length);
	expect(rules.map(({ code }) => code)).toEqual(more);
});

it("knows a look at who the caller is from a rule", () => {
	const plain = [
		"async () => true",
		"async () => { return false; }",
		"async () => Boolean(user.id)",
		"async () => !!user.details",
		'async () => user.id !== ""',
		"() => Promise.resolve(user !== undefined)",
		"known",
	];
	const more = [
		"async () => Boolean(user.id) && !user.isSuspended",
		"async () => user.isSuspended",
		"async () => user.suspendedAt === null",
		"async () => Boolean(user.activatedAt)",
		"async () => Boolean(user.account)",
		"async () => account !== undefined",
		"async () => !user.id",
		"async () => { if (user.isSuspended) return false; return true; }",
		"async () => check(user)",
	];
	const root = project({
		"src/app.ts": appWith("[]"),
		"src/callers.ts": `class User {
	id = ""; details = {}; isSuspended = false; suspendedAt: Date | null = null; activatedAt?: Date;
	get account() { return this.isSuspended ? undefined : this.details; }
}
const user = new User();
const account = user.isSuspended ? undefined : user;
const check = (one: User) => !one.isSuspended;
async function known() { return Boolean(user.id); }
export const all = [
${[...plain, ...more].map((code) => `	{ isAuthenticated: ${code} },`).join("\n")}
];
`,
	});
	const { found, rules } = authRules(Project.open(root));
	expect(found).toBe(plain.length + more.length);
	expect(rules.map(({ code }) => code)).toEqual(more);
});

it("knows where getUser() refuses a caller itself", () => {
	const cases: Array<[string, string | undefined]> = [
		["return load(req);", undefined],
		["try { return check(req); } catch { return undefined; }", undefined],
		["return find(req).catch(() => undefined);", undefined],
		["throw new Error();", "throws"],
		["return check(req);", "throws"],
		["return this.callers.check(req);", "throws"],
		["try { return load(req); } catch (error) { throw error; }", "throws"],
		["res.sendStatus(401); return load(req);", "has Express's response"],
		["next(new Error()); return load(req);", "has Express's response"],
		["return verify(req);", "throws where this does"],
	];
	const root = project({
		"src/app.ts": appWith("[]"),
		"src/packages.d.ts":
			'declare module "tokens" { export function verify(one: any): any; }',
		"src/callers.ts": `import { verify } from "tokens";
const load = (req: any) => req.user;
const find = async (req: any) => check(req);
const check = (req: any) => { if (!req.user) throw new Error(); return req.user; };
class Callers { check(req: any) { if (!req.user) throw new Error(); return req.user; } }
export class All {
	callers = new Callers();
${cases.map(([code], n) => `	async get${n}(req: any, res: any, next: any) { ${code} }`).join("\n")}
}
`,
	});
	const p = Project.open(root);
	const file = p.files.find((one) => p.path(one) === "src/callers.ts")!;
	const found = file.statements
		.flatMap((one) =>
			p.ts.isClassDeclaration(one) ? [...one.members] : [],
		)
		.filter(p.ts.isMethodDeclaration)
		.filter(({ name }) => name.getText().startsWith("get"));
	expect(found.map((one) => refusesItself(p, one)?.how)).toEqual(
		cases.map(([, how]) => how),
	);
});

it("blocks a route v4 never reaches, and opens none", () => {
	const HEAD = `import { controller, Get, param } from "@expressots/adapter-express";\n`;
	const users = (body: string): string =>
		`${HEAD}@controller("/users")\nexport class Users { ${body} }\n`;
	const ANY = `@Get("/:id") one(@param("id") id: string) { return { id }; }`;
	const ME = `@Get("/me") me() { return { me: true }; }`;
	const found = (files: Record<string, string>, imports: string) =>
		run(
			project({
				...files,
				"src/app.ts": appWith("[CreateModule([Me, Users])]", {
					before: imports,
				}),
			}),
		).findings.filter(({ rule }) => rule === "shadowed-route");
	const Me = `${HEAD}@controller("/users")\nexport class Me { ${ME} }\n`;
	const Empty = Me.replace(ME, "");
	const last = `import { Me } from "./Me";\nimport { Users } from "./Users";`;

	// Listed first, so v5 alone would answer it.
	expect(
		found({ "src/Me.ts": Me, "src/Users.ts": users(ANY) }, last),
	).toMatchObject([
		{
			level: "blocked",
			file: "src/Me.ts",
			message:
				"GET /api/users/:id (Users.one) takes every request for GET /api/users/me (Me.me): v4 never reaches Me.me, and createApp() refuses to start with a route nothing can reach (EXP1009).",
			fix: "Delete Me.me: it never answered on v4. If it should answer, put both methods in one controller, this one first, and look at its guards: callers reach it for the first time. Then run upgrade again.",
		},
	]);
	const both = (body: string) =>
		found({ "src/Me.ts": Empty, "src/Users.ts": users(body) }, last);
	expect(both(`${ANY} ${ME}`)).toMatchObject([
		{
			level: "blocked",
			fix: "Delete Users.me: it never answered on v4. If it should answer, write it first, and look at its guards: callers reach it for the first time. Then run upgrade again.",
		},
	]);
	// Both fixes.
	expect(both(ANY)).toEqual([]);
	expect(both(`${ME} ${ANY}`)).toEqual([]);
});

it("goes by the files v4 loads, whatever way they are imported", () => {
	const of = (
		name: string,
		other = "",
	) => `import { controller, Get, param } from "@expressots/adapter-express";
${other}
@controller("/${name.slice(0, -1).toLowerCase()}")
export class ${name} { @Get("/${name.endsWith("1") ? ":id/a" : "x/:part"}") a() { return { a: 1 }; } }
`;
	const NAMES = ["Barrel", "Typed", "Deep", "Lazy"];
	const files = Object.fromEntries(
		NAMES.flatMap((name) =>
			[1, 2].map((n) => [`src/${name}${n}.ts`, of(`${name}${n}`)]),
		),
	);
	const { findings } = run(
		project({
			...files,
			// Loads Deep2 before Deep1, though it comes after it below.
			"src/Deep1.ts": of("Deep1", 'import "./Deep2";'),
			"src/barrel.ts":
				'export * from "./Barrel2";\nexport { Barrel1 } from "./Barrel1";\n',
			"src/lazy.ts": 'export const later = () => import("./Lazy1");\n',
			"src/app.ts": appWith(
				`[CreateModule([${NAMES.flatMap((name) => [`${name}1`, `${name}2`]).join(", ")}])]`,
				{
					before: `import type { Typed1 as T } from "./Typed1";
import { Typed2 } from "./Typed2";
import { Typed1 } from "./Typed1";
import { Barrel1, Barrel2 } from "./barrel";
import { Deep1 } from "./Deep1";
import { Deep2 } from "./Deep2";
import { later } from "./lazy";
import { Lazy1 } from "./Lazy1";
import { Lazy2 } from "./Lazy2";
export type Alias = T;
void later;`,
				},
			),
		}),
	);
	// Each x1 is loaded last and listed first, so both versions ask it first.
	expect(
		findings
			.filter(({ level }) => level === "blocked")
			.map(({ rule, message }) => [
				rule,
				/upgrade cannot tell/.test(message),
				message.includes("Lazy1"),
			]),
	).toEqual([["shadowed-route", true, true]]);
});
