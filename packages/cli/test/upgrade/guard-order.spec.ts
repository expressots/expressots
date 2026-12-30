/**
 * v4 sorts the guards of a route by their priority, which `@Guard()` sets over
 * the `priority` field. v5 runs them as they are written, so upgrade has to
 * know the numbers. Each project here runs in v4 and, once rewritten, in v5.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type { Finding } from "../../src/upgrade/findings";
import { formatReport } from "../../src/upgrade/report";
import { appWith, project, removeProjects, run } from "./project";
import { answers, build, cli, committed } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_600_000);
afterAll(removeProjects);

const guard = (name: string, before = "", inside = "", base = ""): string =>
	`${before} ${base ? "" : `@provide(${name})`} export class ${name} ${base}implements IGuard { ${inside} async canActivate(): Promise<boolean> { ran.push("${name}"); return true; } }`;

/** Guards whose number the code tells. */
const KNOWN = [
	guard("Low", "", "priority = 5;"),
	guard("Minus", "", "priority = -1;"),
	guard("Named", "@Guard({ priority: 6 })"),
	guard("Over", "@Guard({ priority: 300 })", "priority = 5;"),
	guard("Plain", "@Guard()", "priority = 5;"),
	guard(
		"Told",
		"@Guard({ priority: 7 })",
		"constructor() { this.priority = 200; } priority: number;",
	),
	"export class Base { priority = 8; }",
	guard("Heir", "", "", "extends Base "),
	// Nothing writes it, so v4 sorts `undefined`: as 100.
	guard("Bare", "", "priority: number;"),
	guard("Member", "", "readonly [PRIORITY] = 5;"),
	guard(
		"Filled",
		"@Guard({ priority: 7 })",
		"constructor() { Object.entries(options).forEach(([k, v]) => { (this as any)[k] = v; }); }",
	),
];

/** Guards whose number it does not tell, what v4 takes, and the code that tells it. */
// prettier-ignore
const UNKNOWN: Array<[name: string, text: string, fixed: string]> = [
	["Built", guard("Built", "", "priority: number; constructor() { this.priority = 5; }"), guard("Built", "", "priority = 5;")],
	["Asked", guard("Asked", "", "get priority(): number { return 5; }"), guard("Asked", "", "priority = 5;")],
	["Read", guard("Read", "", "priority = level();"), guard("Read", "", "priority = 5;")],
	["Below", `class Ground { priority: number; constructor() { this.priority = 5; } } ${guard("Below", "", "", "extends Ground ")}`, guard("Below", "", "priority = 5;")],
	["Marked", guard("Marked", "@Guard({ priority: level() })"), guard("Marked", "@Guard({ priority: 5 })")],
	["Keyed", guard("Keyed", "", 'priority: number; constructor() { this["priority"] = 5; }'), guard("Keyed", "", "priority = 5;")],
	["Any", guard("Any", "", "constructor() { (this as any)[key()] = level(); }"), guard("Any", "@Guard({ priority: 5 })", "constructor() { (this as any)[key()] = level(); }")],
	["ConstKey", guard("ConstKey", "", "constructor() { (this as any)[PRIORITY] = 5; }"), guard("ConstKey", "", "priority = 5;")],
	["TextKey", guard("TextKey", "", "constructor() { (this as any)[text] = 5; }"), guard("TextKey", "", "priority = 5;")],
	["LoopKey", guard("LoopKey", "", 'constructor() { for (const k of ["priority"]) (this as any)[k] = 5; }'), guard("LoopKey", "", "priority = 5;")],
	["EachKey", guard("EachKey", "", "constructor() { Object.entries(options).forEach(([k, v]) => { (this as any)[k] = v; }); }"), guard("EachKey", "", "priority = 5;")],
	["SetKey", guard("SetKey", "", "constructor() { Reflect.set(this, PRIORITY, 5); }"), guard("SetKey", "", "priority = 5;")],
	["SetText", guard("SetText", "", "constructor() { Reflect.set(this, text, 5); }"), guard("SetText", "", "priority = 5;")],
	["FixedKey", guard("FixedKey", "@Guard({ priority: 300 })", "constructor() { Object.defineProperty(this, PRIORITY, { value: 5 }); }"), guard("FixedKey", "@Guard({ priority: 5 })")],
	["FixedText", guard("FixedText", "", "constructor() { Object.defineProperty(this, text, { value: 5 }); }"), guard("FixedText", "", "priority = 5;")],
	["Computed", guard("Computed", "", "constructor() { Object.assign(this, { [PRIORITY]: 5 }); }"), guard("Computed", "", "priority = 5;")],
	["Short", guard("Short", "", "constructor() { const priority = 5; Object.assign(this, { priority }); }"), guard("Short", "", "priority = 5;")],
	["Called", guard("Called", "", "constructor() { (this as any)[BEGIN](); } begin() { lower(this); }"), guard("Called", "", "priority = 5;")],
	["Dressed", guard("Dressed", "", "@Default(5) priority: number;"), guard("Dressed", "", "priority = 5;")],
	["Valued", guard("Valued", "", "@Always(5) priority = 300;"), guard("Valued", "", "priority = 5;")],
	["Held", guard("Held", "@Guard({ priority: 300 })", "@Always(5) priority: number;"), guard("Held", "@Guard({ priority: 5 })")],
	["Mixed", guard("Mixed", "", "constructor() { Object.assign(this, { priority: 5 }); }"), guard("Mixed", "", "priority = 5;")],
	["Given", guard("Given", "", "constructor() { lower(this); }"), guard("Given", "@Guard({ priority: 5 })", "constructor() { lower(this); }")],
	["Later", guard("Later", "", "constructor() { this.begin(); } private begin() { const self = this; lower(self); }"), guard("Later", "", "priority = 5;")],
	["Under", `class Floor { constructor() { Object.assign(this, options); } } ${guard("Under", "", "", "extends Floor ")}`, guard("Under", "", "priority = 5;")],
	["Fixed", guard("Fixed", "@Guard({ priority: 300 })", 'constructor() { Object.defineProperty(this, "priority", { value: 5 }); }'), guard("Fixed", "@Guard({ priority: 5 })")],
	["Frozen", guard("Frozen", "@Guard({ priority: 300 })", "priority = 5; constructor() { Object.freeze(this); }"), guard("Frozen", "@Guard({ priority: 5 })")],
	["Kept", guard("Kept", "@Guard({ priority: 300 })", "get priority(): number { return 5; }"), guard("Kept", "@Guard({ priority: 5 })")],
];

const classes = (guards: ReadonlyArray<string>): string =>
	`import { Guard, type IGuard, provide } from "@expressots/core";
export const ran: Array<string> = [];
export const level = (): number => Number("5");
const key = (): string => "prio" + "rity";
const options = { priority: level() };
const PRIORITY = "priority";
const BEGIN = "begin";
const text: string = PRIORITY;
const Default = (value: number) => (target: any, name: string): void => { target[name] = value; };
const Always = (value: number) => (target: object, name: string): void => { Object.defineProperty(target, name, { get: () => value, set: () => undefined }); };
const lower = (one: object): void => { Object.assign(one, { priority: 5 }); };
export const used = [BEGIN, text, Default, Always, lower, key, options];
${guard("First")}
${guards.join("\n")}
`;

const controllers = (
	routes: Record<string, string>,
	outer = "",
	module = "Orders",
): string =>
	`import { controller, Get } from "@expressots/adapter-express";
import { combineGuards, CreateModule, UseGuards } from "@expressots/core";
import { ${[...new Set(["First", "ran", ...Object.values(routes).flatMap((list) => list.match(/\b[A-Z]\w+/g) ?? []), ...(outer.match(/\b[A-Z]\w+/g) ?? [])])].sort().join(", ")} } from "./guards";
${outer && `@UseGuards(${outer})`}
@controller("/order") export class Order {
${Object.entries(routes)
	.map(
		([path, list]) =>
			`    @Get("/${path}") @UseGuards(${list}) ${path}() { return { ran: ran.splice(0) }; }`,
	)
	.join("\n")}
}
export const ${module} = CreateModule([Order]);
`;

/** v5's half of the callers, as upgrade asks for it. */
const CALLER = `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton() export class Caller implements Authenticator {
    authenticate(request: Request) { return request.headers.has("x-caller") ? { details: { id: "1" }, roles: [] } : undefined; }
}
`;

const files = (guards: ReadonlyArray<string>, module: string) => ({
	"src/app.ts": appWith("[Orders]", {
		before: `import { Orders } from "./orders";`,
		configure: "setupAuthorizationForExpress(this.container.Container);",
	}),
	"src/guards.ts": classes(guards),
	"src/caller.ts": CALLER,
	"src/orders.ts": module,
});

const orderOf = async (
	root: string,
	routes: Record<string, string>,
): Promise<Record<string, string>> => {
	const paths = Object.keys(routes);
	const found = await answers(
		root,
		paths.map((path) => ({
			path: `/api/order/${path}`,
			headers: { "x-caller": "1" },
		})),
	);
	return Object.fromEntries(
		found.map(({ body }, n) => [
			paths[n],
			(body as { ran: Array<string> }).ran?.join(" ") ??
				JSON.stringify(body),
		]),
	);
};

const blocked = ({ level }: Finding): boolean => level === "blocked";

describe("the order of guards, over HTTP", () => {
	it("is v4's where the code tells the priorities", async () => {
		const routes = {
			low: "First, Low",
			minus: "Low, Minus",
			named: "First, Named",
			over: "Over, First",
			plain: "First, Plain",
			told: "First, Told",
			heir: "First, Heir",
			bare: "Bare, First, Low",
			member: "First, Member",
			filled: "First, Filled, Low",
			all: "First, Plain, Over, Heir, Told, Low, Named",
		};
		const text = files(KNOWN, controllers(routes));
		const v4 = committed(text);
		expect(build(v4)).toEqual([]);
		const before = await orderOf(v4, routes);
		expect(before).toEqual({
			low: "Low First",
			minus: "Minus Low",
			named: "Named First",
			over: "First Over",
			plain: "First Plain",
			told: "Told First",
			heir: "Heir First",
			bare: "Low Bare First",
			member: "Member First",
			filled: "Low Filled First",
			all: "Low Named Told Heir First Plain Over",
		});
		const v5 = committed(text);
		const { status, json } = cli(v5, "--write");
		expect([status, json.findings.filter(blocked)]).toEqual([0, []]);
		expect(build(v5)).toEqual([]);
		expect(await orderOf(v5, routes)).toEqual(before);
	});

	it("waits where it does not, until the number is written", async () => {
		const routes = Object.fromEntries(
			UNKNOWN.map(([name]) => [name.toLowerCase(), `First, ${name}`]),
		);
		const text = files(
			UNKNOWN.map(([, one]) => one),
			controllers(routes),
		);
		const v4 = committed(text);
		expect(build(v4)).toEqual([]);
		const before = await orderOf(v4, routes);
		expect(before).toEqual(
			Object.fromEntries(
				UNKNOWN.map(([name]) => [name.toLowerCase(), `${name} First`]),
			),
		);
		const waiting = run(project(text)).findings.filter(blocked);
		expect(waiting.map(({ rule, message }) => [rule, message])).toEqual(
			UNKNOWN.map(([name]) => [
				"unknown-code",
				expect.stringMatching(
					new RegExp(
						`^(The .*priority.* ${name} is not a number in the code|src/guards\\.ts:\\d+ may set the .priority. of ${name}), so its order on Order\\.${name.toLowerCase()} is not known\\.$`,
					),
				),
			]),
		);
		const v5 = committed(
			files(
				UNKNOWN.map(([, , fixed]) => fixed),
				controllers(routes),
			),
		);
		const { status, json } = cli(v5, "--write");
		expect([status, json.findings.filter(blocked)]).toEqual([0, []]);
		expect(build(v5)).toEqual([]);
		expect(await orderOf(v5, routes)).toEqual(before);
	});
});

const said = (findings: ReadonlyArray<Finding>, rule: string) =>
	findings
		.filter((one) => one.rule === rule)
		.map(({ level, message, fix }) => `${level}: ${message} ${fix}`);

it("says which guard of a route v5 runs behind the controller's", async () => {
	const routes = { low: "Low", late: "Over" };
	const two = KNOWN.filter((one) => /class (Low|Over) /.test(one));
	const text = files(two, controllers(routes, "First"));
	const v4 = committed(text);
	expect(build(v4)).toEqual([]);
	const before = await orderOf(v4, routes);
	expect(before).toEqual({ low: "Low First", late: "First Over" });

	const v5 = committed(text);
	const { status, json } = cli(v5, "--write");
	expect([status, json.findings.filter(blocked)]).toEqual([0, []]);
	expect(build(v5)).toEqual([]);
	expect(await orderOf(v5, routes)).toEqual({
		...before,
		low: "First Low",
	});
	const found = said(json.findings, "guard-status").filter((one) =>
		one.includes("ran before"),
	);
	expect(found).toEqual([
		expect.stringContaining(
			"changed: Low (priority 5) ran before First (100) of the controller.",
		),
	]);

	expect(found[0]).toContain(
		"move First from the controller to every one of its routes, here in the order Low, First. A route without it is open",
	);
	const fixed = committed(
		files(two, controllers({ low: "Low, First", late: "First, Over" })),
	);
	expect(cli(fixed, "--write").status).toBe(0);
	expect(build(fixed)).toEqual([]);
	expect(await orderOf(fixed, routes)).toEqual(before);
});

/** Guards that tell when they run, and refuse the path that has their name. */
const refusing = (name: string, priority: number): string =>
	`@Guard({ priority: ${priority} }) export class ${name} implements IGuard { async canActivate(context: GuardContext): Promise<boolean> { ran.push("${name}"); return context.route.params.id !== "${name}"; } }`;
const DESKS = (above: Desk, below: Desk): Record<string, string> => ({
	"src/app.ts": appWith("[Desks]", {
		before: `import { Callers } from "./callers";\nimport { Desks } from "./desks";`,
		configure:
			"setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, Callers);",
	}),
	"src/callers.ts": `import { type AuthProvider } from "@expressots/adapter-express";
import { provide } from "@expressots/core";
@provide(Callers) export class Callers implements AuthProvider {
    async getUser(req: any): Promise<any> {
        const id = req.headers["x-caller"];
        return { details: { id }, isAuthenticated: async () => id !== undefined, isInRole: async (role: string) => role === id, isResourceOwner: async () => false };
    }
}
`,
	"src/header.authenticator.ts": `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton() export class HeaderAuthenticator implements Authenticator {
    authenticate(request: Request) { const id = request.headers.get("x-caller"); return id ? { details: { id }, roles: [id] } : undefined; }
}
`,
	"src/desks.ts": `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, Guard, type GuardContext, type IGuard${[
		"RequireAuthentication",
		"RequireRole",
		"RequireRoles",
		"UseGuards",
	]
		.filter((name) =>
			new RegExp(`\\b${name}\\(`).test(JSON.stringify([above, below])),
		)
		.map((name) => `, ${name}`)
		.join("")} } from "@expressots/core";
export const ran: Array<string> = [];
${refusing("High", 300)}
${refusing("Low", 5)}
${above.controller}
@controller("/above") export class Above {
    @Get("/roles/:id") ${above.routes[0]} roles() { return { ok: true }; }
    @Get("/call/:id") ${above.routes[1]} call() { return { ok: true }; }
    @Get("/plain/:id") ${above.routes[2]} plain() { return { ok: true }; }
}
${below.controller}
@controller("/below") export class Below {
    @Get("/low/:id") ${below.routes[0]} low() { return { ok: true }; }
    @Get("/plain/:id") ${below.routes[1]} plain() { return { ok: true }; }
}
@controller("/seen") export class Seen {
    @Get("/") all() { return { seen: ran.splice(0).join(" ") }; }
}
export const Desks = CreateModule([Above, Below, Seen]);
`,
});
interface Desk {
	controller: string;
	routes: Array<string>;
}

/** What every caller gets on every path, and which guards ran. */
const refusals = async (root: string): Promise<Record<string, string>> => {
	const sent = [
		"above/roles",
		"above/call",
		"above/plain",
		"below/low",
		"below/plain",
	].flatMap((route) =>
		["admin", "user", ""].flatMap((caller) =>
			["1", route.startsWith("above") ? "High" : "Low"].map((id) => ({
				name: `${route}/${id} ${caller || "nobody"}`,
				path: `/api/${route}/${id}`,
				headers: (caller ? { "x-caller": caller } : {}) as Record<
					string,
					string
				>,
			})),
		),
	);
	const found = await answers(
		root,
		sent.flatMap(({ path, headers }) => [
			{ path, headers },
			{ path: "/api/seen", headers },
		]),
	);
	return Object.fromEntries(
		sent.map(({ name }, n) => [
			name,
			`${found[2 * n].status} ${(found[2 * n + 1].body as { seen: string }).seen}`.trim(),
		]),
	);
};

describe("a class and @RequireRoles(), one on the controller and one on the route", () => {
	const text = DESKS(
		{
			controller: "@UseGuards(High)",
			routes: [
				'@RequireRoles("admin")',
				'@UseGuards(RequireRole("admin"))',
				"",
			],
		},
		{
			controller: '@RequireRoles("admin")',
			routes: ["@UseGuards(Low)", ""],
		},
	);
	let before: Record<string, string>;
	beforeAll(async () => {
		const v4 = committed(text);
		expect(build(v4)).toEqual([]);
		before = await refusals(v4);
	});

	it("says for whom each runs in v5", async () => {
		expect(before).toMatchObject({
			"above/roles/1 user": "403",
			"above/roles/High admin": "403 High",
			"above/call/1 user": "403",
			"above/plain/1 user": "200 High",
			"below/low/1 user": "403 Low",
		});
		const v5 = committed(text);
		const { status, json } = cli(v5, "--write");
		expect([status, json.findings.filter(blocked)]).toEqual([0, []]);
		expect(build(v5)).toEqual([]);
		const after = await refusals(v5);
		// The same callers get in.
		const isIn = (all: Record<string, string>) =>
			Object.keys(all).filter((name) => all[name].startsWith("200"));
		expect(after).toMatchObject({
			"above/roles/1 user": "403 High",
			"above/call/1 user": "403 High",
			"below/low/1 user": "403",
		});
		expect(isIn(after)).toEqual(isIn(before));
		expect(
			said(json.findings, "guard-status").filter((one) =>
				one.includes("ran before"),
			),
		).toEqual([
			"changed: @RequireRoles() (priority 100) ran before High (300) of the controller. v5 asks the controller's guards first: the same callers get in, but High now also runs for those @RequireRoles() refuses, and @RequireRoles() no longer runs for those High refuses. To keep v4's order, move High from the controller to every one of its routes, here in the order @RequireRoles(), High. A route without it is open to callers it refuses: look at each one, and at those added later.",
			expect.stringMatching(
				/^changed: RequireRole\(\) \(priority 100\) ran before High \(300\)/,
			),
			expect.stringMatching(
				/^changed: Low \(priority 5\) ran before @RequireRoles\(\) \(100\) .* here in the order Low, @RequireRoles\(\)\. A route without it is open/,
			),
		]);
	});

	it("refuses on every route as in v4 once the fix is followed", async () => {
		const v5 = committed(
			DESKS(
				{
					controller: "",
					routes: [
						'@RequireRoles("admin") @UseGuards(High)',
						'@UseGuards(RequireRole("admin"), High)',
						"@UseGuards(High)",
					],
				},
				{
					controller: "",
					routes: [
						'@UseGuards(Low) @RequireRoles("admin")',
						'@RequireRoles("admin")',
					],
				},
			),
		);
		const { status, json } = cli(v5, "--write");
		expect([status, json.findings.filter(blocked)]).toEqual([0, []]);
		expect(
			json.findings.filter(({ message }) =>
				message.includes("ran before"),
			),
		).toEqual([]);
		expect(build(v5)).toEqual([]);
		const after = await refusals(v5);
		const signedIn = (all: Record<string, string>) =>
			Object.fromEntries(
				Object.entries(all).filter(
					([name]) => !name.endsWith("nobody"),
				),
			);
		expect(signedIn(after)).toEqual(signedIn(before));
		// createApp() refuses an anonymous one first, with a finding of its own.
		const nobody = (all: Record<string, string>) =>
			Object.entries(all).filter(([name]) => name.endsWith("nobody"));
		// Low runs before @RequireRoles(), which asks this one to sign in.
		expect(nobody(before)).toContainEqual([
			"below/low/1 nobody",
			"401 Low",
		]);
		expect(nobody(after)).toEqual(
			nobody(before).map(([name, answer]) => [
				name,
				name.startsWith("above/plain")
					? answer.replace("403", "401")
					: "401",
			]),
		);
		const told = said(json.findings, "guard-status");
		expect(told).toHaveLength(5);
		expect(told.filter((one) => one.includes("no longer"))).toEqual([
			expect.stringContaining(
				"got 403 from 4.x, or from a guard of your own also with @expressots/compat 5, and will get 401. v5 asks who is calling first, so Low no longer sees a caller who is not signed in.",
			),
		]);
	});

	it("names @RequireAuthentication() where v5 does not ask for the caller first", () => {
		const { "src/header.authenticator.ts": _, ...rest } = DESKS(
			{
				controller: "@UseGuards(High)",
				routes: ["@RequireAuthentication()", "", ""],
			},
			{
				controller: "@RequireAuthentication()",
				routes: ["@UseGuards(Low)", ""],
			},
		);
		const order = (files: Record<string, string>) =>
			said(run(project(files)).findings, "guard-status").filter((one) =>
				one.includes("ran before"),
			);
		const without = {
			...rest,
			"src/app.ts": appWith("[Desks]", {
				before: `import { Desks } from "./desks";`,
				configure:
					"setupAuthorizationForExpress(this.container.Container);",
			}),
		};
		expect(order(without)).toEqual([
			expect.stringContaining(
				"@RequireAuthentication() (priority 100) ran before High (300) of the controller.",
			),
		]);
		expect(order(rest)).toEqual([]);
	});
});

const AROUND = `import { AppError, type CallHandler, type ExecutionContext, type GuardContext, type IGuard, type IInterceptor, provide } from "@expressots/core";
export const seen: Array<string> = [];
@provide(Audit) export class Audit implements IInterceptor {
    async intercept(_context: ExecutionContext, next: CallHandler): Promise<any> {
        seen.push("audit");
        return next.handle();
    }
}
@provide(Closed) export class Closed implements IInterceptor {
    async intercept(_context: ExecutionContext, next: CallHandler): Promise<any> {
        if (process.uptime() > 0) throw new AppError("closed", 503);
        return next.handle();
    }
}
@provide(Door) export class Door implements IGuard {
    async canActivate(context: GuardContext): Promise<boolean> { return context.route.params.id === "1"; }
}
`;
const DOORS = `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, UseGuards, UseInterceptors } from "@expressots/core";
import { Audit, Closed, Door, seen } from "./around";
@controller("/doors") export class Doors {
    @Get("/:id")
    @UseGuards(Door)
    @UseInterceptors(Audit)
    open() { return { ok: true }; }
}
@UseGuards(Door)
@controller("/rooms") export class Rooms {
    @Get("/:id")
    @UseInterceptors(Audit)
    open() { return { ok: true }; }
}
@UseInterceptors(Closed)
@controller("/closed") export class Shut {
    @Get("/:id")
    @UseGuards(Door)
    open() { return { ok: true }; }
}
@UseInterceptors(Audit)
@controller("/free") export class Free {
    @Get("/")
    open() { return { ok: true }; }
}
@controller("/seen") export class Seen {
    @Get("/") all() { return { seen: seen.splice(0).length }; }
}
export const Orders = CreateModule([Doors, Rooms, Shut, Free, Seen]);
`;

it("says where an interceptor no longer sees the callers a guard refuses", async () => {
	const text = {
		...files([], DOORS),
		"src/around.ts": AROUND,
	};
	const paths = [
		"doors/1",
		"doors/2",
		"rooms/2",
		"seen",
		"closed/1",
		"closed/2",
	];
	const sent = paths.map((one) => ({
		path: `/api/${one}`,
		headers: { "x-caller": "1" },
	}));
	const shown = async (root: string) =>
		(await answers(root, sent)).map(({ status, body }, n) =>
			paths[n] === "seen" ? body : status,
		);
	const v4 = committed(text);
	expect(build(v4)).toEqual([]);
	expect(await shown(v4)).toEqual([200, 403, 403, { seen: 3 }, 503, 503]);

	const v5 = committed(text);
	const { status, json } = cli(v5, "--write");
	expect([status, json.findings.filter(blocked)]).toEqual([0, []]);
	expect(build(v5)).toEqual([]);
	expect(await shown(v5)).toEqual([200, 403, 403, { seen: 1 }, 503, 403]);
	const found = said(json.findings, "express-interceptor");
	expect(found).toEqual([
		expect.stringMatching(
			/^changed: Audit ran before the guards in v4\..*misses them\. If they have/,
		),
		expect.stringMatching(/^changed: Audit ran before the guards in v4\./),
		expect.stringMatching(
			/^changed: Closed ran .* Where it throws before next\.handle\(\), these callers get the guard's 401 or 403/,
		),
	]);

	// The fix: a middleware sees every caller, before the guards.
	const file = path.join(v5, "src/orders.ts");
	const code = fs.readFileSync(file, "utf8");
	const counted = code.replace(
		/(@GET\([^\n]*)interceptors: \[Audit\]/g,
		'$1middleware: [(_request, _ctx, next) => { seen.push("audit"); return next(); }]',
	);
	expect(counted).not.toBe(code);
	fs.writeFileSync(file, counted);
	expect(build(v5)).toEqual([]);
	expect(await shown(v5)).toEqual([200, 403, 403, { seen: 3 }, 503, 403]);
});

it("tells forty such routes in one paragraph", () => {
	const routes = Array.from(
		{ length: 40 },
		(_, n) => `    @Get("/r${n}")
    @UseGuards(Door)
    @UseInterceptors(${n % 2 ? "Audit" : "Other"})
    r${n}() { return { ok: true }; }`,
	).join("\n");
	const report = run(
		project({
			...files(
				[],
				`import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, UseGuards, UseInterceptors } from "@expressots/core";
import { Audit, Door, Other } from "./around";
@controller("/doors") export class Doors {
${routes}
}
export const Orders = CreateModule([Doors]);
`,
			),
			"src/around.ts": `${AROUND}${AROUND.slice(AROUND.indexOf("@provide(Audit)"), AROUND.indexOf("@provide(Closed)")).replaceAll("Audit", "Other")}`,
		}),
	);
	expect(
		report.findings.filter(({ rule }) => rule === "express-interceptor"),
	).toHaveLength(40);
	const paragraphs = formatReport({
		json: report,
		routes: new Map(),
		diffs: [],
		format: undefined,
	})
		.join("\n")
		.split("\n\n")
		.filter((one) => one.includes("ran before the guards"));
	expect(paragraphs).toHaveLength(1);
	expect(paragraphs[0]).toContain(
		"Other; Audit ran before the guards in v4.",
	);
	expect(paragraphs[0].length).toBeLessThan(1800);
});

const RULES = (guards: string, list: string) => {
	const used = ["combineGuards", "Guard", "inject", "RequireAuth"].filter(
		(name) => new RegExp(`\\b${name}\\(`).test(guards + list),
	);
	return {
		...files([], ""),
		"src/orders.ts": `import { CreateModule, type GuardContext, type IGuard, provide, UseGuards${used.map((name) => `, ${name}`).join("")} } from "@expressots/core";
import { controller, Get } from "@expressots/adapter-express";
const level = () => 5;
const lower = (one: object): void => { Object.assign(one, { priority: 5 }); };
${`${guard("First")}${guards}`.replace(/ran\.push\("\w+"\); /g, "")}
@controller("/one") export class One {
    @Get("/") @UseGuards(${list}) one() { return { ok: level() }; }
    @Get("/first") @UseGuards(First) first() { return { ok: true }; }
}
export const Orders = CreateModule([One]);
`,
	};
};
const BUILT = guard(
	"Built",
	"",
	"priority: number; constructor() { this.priority = 5; }",
);
const READ = guard("Read", "@Guard({ priority: level() })");

const DRESSED = `const Default = (value: number) => (target: any, name: string): void => { target[name] = value; }; ${guard("Dressed", "", "@Default(5) priority: number;")}`;
/** What guards do with `this` that sets no priority. Some of it blocks for other reasons. */
const USUAL = [
	"@provide(Store) export class Store { limit = 1; }",
	guard(
		"Usual",
		"",
		"constructor(private readonly store: Store) { if (!this.store) throw new Error(); }",
	),
	guard(
		"Binds",
		"",
		"private readonly store: Store; constructor(store: Store) { this.store = store; this.canActivate = this.canActivate.bind(this); }",
	),
	guard(
		"Copies",
		"",
		'readonly limit: number; constructor(store: Store) { Object.assign(this, { limit: store.limit }); const { limit } = this; if (Object.keys(this).length > 9 || limit > 9 || !(this instanceof Copies)) throw new Error(); (this as any)["limit"] = 2; }',
	),
	guard(
		"Asks",
		"",
		"private readonly asks = (): void => lower({ ...this }); private help() { return [this].length; }",
	),
	'const LIMIT = "limit"; const COUNT = Symbol("priority");',
	guard(
		"Names",
		"",
		'constructor() { const self: any = {}; self[LIMIT] = 1; (this as any)[LIMIT] = 1; (this as any)[COUNT] = 1; Reflect.set(this, LIMIT, 1); Object.defineProperty(this, LIMIT, { value: 1 }); Object.assign(this, { [LIMIT]: 1 }); for (const k of ["limit", "count"] as const) (this as any)[k] = 1; }',
	),
	guard(
		"Injects",
		"",
		"@inject(Store) private readonly store: Store; [LIMIT] = 1;",
	),
].join("\n");

it("knows the priority of guards that only keep what they get", () => {
	const { findings } = run(
		project(
			RULES(USUAL, "Usual, Binds, Copies, Asks, Names, Injects, First"),
		),
	);
	expect(
		findings.filter(({ message }) => message.includes("priority")),
	).toEqual([]);
});

// prettier-ignore
it.each<[string, string, string, Array<string | RegExp>]>([
	["a single guard", BUILT, "Built", []],
	["a single guard by its decorator", READ, "Read", []],
	["the same guard twice", BUILT, "Built, Built", []],
	["a single guard that hands itself out", guard("Given", "", "constructor() { lower(this); }"), "Given", []],
	["one that hands itself out", guard("Given", "", "constructor() { lower(this); }"), "Given, First", [/^src\/orders\.ts:\d+ may set the `priority` of Given, so its order on One\.one is not known\. Write the number in the field, .* Or write @Guard\(\{ priority: 10 \}\) on the class/]],
	["one that is a listener of itself", guard("Heard", "", "constructor() { const self = this; setTimeout(() => lower(self), 0); }"), "Heard, First", [/may set the `priority` of Heard/]],
	["one that takes any option later", guard("Set", "", "set(all: object) { Object.assign(this, all); }"), "Set, First", [/^Set keeps data|may set the `priority` of Set/]],
	["a decorator's number over what the constructor hands out", guard("Given", "@Guard({ priority: 3 })", "constructor() { lower(this); }"), "Given, First", []],
	["a decorator's number the class does not let in", guard("Fixed", "@Guard({ priority: 3 })", 'constructor() { Object.defineProperty(this, "priority", { value: 5 }); }'), "Fixed, First", [/may set the `priority` of Fixed.*take away what sets it in the class/]],
	["a single guard with a decorated field", DRESSED, "Dressed", []],
	["a decorated field", DRESSED, "Dressed, First", [/^src\/orders\.ts:\d+ may set the `priority` of Dressed, .*Write the number in the field, as in priority = 10\. Nothing else may set it\. Then/]],
	["an injected number", guard("Got", "", '@inject("level") priority: number;'), "Got, First", [/^"level" is a string/, /may set the `priority` of Got.* Or write @Guard/]],
	["a decorator's number over an injected one", guard("Got", "@Guard({ priority: 3 })", '@inject("level") priority: number;'), "Got, First", [/^"level" is a string/]],
	["a number under a freeze", guard("Frozen", "", "priority = 3; constructor() { Object.freeze(this); }"), "Frozen, First", []],
	["a combination, which v4 runs in its own order", BUILT + READ, "combineGuards(Built, First, Read)", []],
	["a guard beside requireAuth()", BUILT, "RequireAuth(), Built", [/Write the number in the field, as in priority = 10\. Nothing else may set it\./]],
	["a number in the decorator", READ, "Read, First", [/^The priority in @Guard\(\) of Read is .*Write the number there, as in @Guard\(\{ priority: 10 \}\)\./]],
	["a decorator's number a method changes", guard("Moved", "@Guard({ priority: 3 })", "priority = 1; raise() { this.priority++; }"), "Moved, First", [/^Moved keeps data/, /^The `priority` of Moved is .*take away what sets it in the class\./]],
	["a decorator's number over the constructor", guard("Told", "@Guard({ priority: 3 })", "priority: number; constructor() { this.priority = 5; }"), "Told, First", []],
	["other options the code does not tell", guard("Cached", "@Guard({ priority: 3, cacheable: level() > 1 })"), "Cached, First", []],
	["two at once", BUILT + READ, "Built, Read", [/of Built is/, /of Read is/]],
])("%s", (_name, guards, list, expected) => {
	const found = run(project(RULES(guards, list)))
		.findings.filter(blocked)
		.map(({ message, fix }) => `${message} ${fix}`);
	expect(found).toEqual(expected.map((one) => expect.stringMatching(one)));
});
