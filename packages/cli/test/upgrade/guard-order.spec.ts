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

jest.setTimeout(240_000);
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
];

/** Guards whose number it does not tell, what v4 takes, and the code that tells it. */
// prettier-ignore
const UNKNOWN: Array<[name: string, text: string, fixed: string]> = [
	["Built", guard("Built", "", "priority: number; constructor() { this.priority = 5; }"), guard("Built", "", "priority = 5;")],
	["Asked", guard("Asked", "", "get priority(): number { return 5; }"), guard("Asked", "", "priority = 5;")],
	["Read", guard("Read", "", "priority = level();"), guard("Read", "", "priority = 5;")],
	["Below", `class Ground { priority: number; constructor() { this.priority = 5; } } ${guard("Below", "", "", "extends Ground ")}`, guard("Below", "", "priority = 5;")],
	["Marked", guard("Marked", "@Guard({ priority: level() })"), guard("Marked", "@Guard({ priority: 5 })")],
	["Kept", guard("Kept", "@Guard({ priority: 300 })", "get priority(): number { return 5; }"), guard("Kept", "@Guard({ priority: 5 })")],
];

const classes = (guards: ReadonlyArray<string>): string =>
	`import { Guard, type IGuard, provide } from "@expressots/core";
export const ran: Array<string> = [];
export const level = (): number => Number("5");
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
						`^The .*priority.* ${name} is not a number in the code, so its order on Order\\.${name.toLowerCase()} is not known\\.$`,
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

	// The fix: both on the route.
	const fixed = committed(
		files(two, controllers({ low: "Low, First", late: "First, Over" })),
	);
	expect(cli(fixed, "--write").status).toBe(0);
	expect(build(fixed)).toEqual([]);
	expect(await orderOf(fixed, routes)).toEqual(before);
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
		hasFormat: false,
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
	const used = ["combineGuards", "Guard", "RequireAuth"].filter((name) =>
		new RegExp(`\\b${name}\\(`).test(guards + list),
	);
	return {
		...files([], ""),
		"src/orders.ts": `import { CreateModule, type GuardContext, type IGuard, provide, UseGuards${used.map((name) => `, ${name}`).join("")} } from "@expressots/core";
import { controller, Get } from "@expressots/adapter-express";
const level = () => 5;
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

// prettier-ignore
it.each<[string, string, string, Array<string | RegExp>]>([
	["a single guard", BUILT, "Built", []],
	["a single guard by its decorator", READ, "Read", []],
	["the same guard twice", BUILT, "Built, Built", []],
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
