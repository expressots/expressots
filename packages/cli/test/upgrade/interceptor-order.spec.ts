/**
 * 4.x counts `@Interceptor({ priority })` only where the project calls
 * `setupInterceptorsForExpress()`, and only for a class the container has;
 * 5.0's `@expressots/compat` counts it always. A `priority` field counts in
 * both. The projects over HTTP are on compat, which is what this repository
 * builds: they run in v4 and, once rewritten, in v5 with the same order.
 */

import type { Finding } from "../../src/upgrade/findings";
import { appWith, project, removeProjects, run } from "./project";
import { answers, build, cli, committed } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_030_000);
afterAll(removeProjects);

const around = (name: string, before: string, inside = ""): string =>
	`${before} export class ${name} implements IInterceptor { ${inside} async intercept(_context: ExecutionContext, next: CallHandler): Promise<any> { ran.push("${name}"); return next.handle(); } }`;

/** `First` is always listed first, and has no priority. */
const CLASSES = `import { type CallHandler, type ExecutionContext, type IInterceptor, Interceptor, provide } from "@expressots/core";
export const ran: Array<string> = [];
${around("First", "@provide(First)")}
${around("Bound", "@Interceptor({ priority: 5 }) @provide(Bound)")}
${around("Loose", "@Interceptor({ priority: 6 })")}
${around("Field", "@provide(Field)", "priority = 7;")}
${around("Late", "@Interceptor({ priority: 5 }) @provide(Late)", "priority = 200;")}
export class Base { priority = 8; }
${around("Heir", "@provide(Heir)").replace("class Heir", "class Heir extends Base")}
`;

const ROUTES: Record<string, string> = {
	bound: "First, Bound",
	loose: "First, Loose",
	field: "First, Field",
	late: "Late, First",
	heir: "First, Heir",
	all: "First, Loose, Late, Field, Bound, Heir",
};

const MODULE = `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, UseInterceptors } from "@expressots/core";
import { Bound, Field, First, Heir, Late, Loose, ran } from "./around";
@controller("/order") export class Order {
${Object.entries(ROUTES)
	.map(
		([path, list]) =>
			`    @Get("/${path}") @UseInterceptors(${list}) ${path}() { return { ran: ran.splice(0) }; }`,
	)
	.join("\n")}
}
@UseInterceptors(First, Bound)
@controller("/outer") export class Outer {
    @Get("/") get() { return { ran: ran.splice(0) }; }
}
export const Orders = CreateModule([Order, Outer]);
`;

const IMPORT = `import { setupInterceptorsForExpress } from "@expressots/adapter-express";`;
const CONTAINER = "this.container.Container";
const ORDER = {
	bound: ["Bound", "First"],
	loose: ["Loose", "First"],
	field: ["Field", "First"],
	late: ["First", "Late"],
	heir: ["Heir", "First"],
	all: ["Bound", "Loose", "Field", "Heir", "First", "Late"],
	outer: ["Bound", "First"],
};
/** The one line that puts a v4 project on 5.0. */
const ON_COMPAT = {
	"package.json": `{ "name": "v4-project", "private": true, "dependencies": { "@expressots/core": "npm:@expressots/compat@^5.0.0" } }\n`,
};

interface Setup {
	imports?: string;
	/** In `configureServices()`. */
	configure?: string;
	members?: string;
	files?: Record<string, string>;
}

const files = (
	{ imports = "", configure, members, files = {} }: Setup,
	module = MODULE,
) => ({
	"src/app.ts": appWith("[Orders]", {
		before: `import { Orders } from "./orders";\n${imports}`,
		configure,
		members,
	}),
	"src/around.ts": CLASSES,
	"src/orders.ts": module,
	...files,
});

const CALL = `setupInterceptorsForExpress(${CONTAINER});`;
const HELPER = `import { setupInterceptorsForExpress as setup } from "@expressots/adapter-express";
export const around = (container: any) => { setup(container); };`;

const RUN: Array<[string, Setup]> = [
	["no call", {}],
	["a call", { imports: IMPORT, configure: CALL }],
	[
		"an alias",
		{
			imports: `import { setupInterceptorsForExpress as setup } from "@expressots/adapter-express";`,
			configure: `setup(${CONTAINER});`,
		},
	],
	[
		"a namespace import, and a list with a class 4.x cannot make",
		{
			imports: `import * as adapter from "@expressots/adapter-express";\nimport { Loose } from "./around";`,
			configure: `adapter.setupInterceptorsForExpress(${CONTAINER}, { customInterceptors: [Loose] });`,
		},
	],
	[
		"a call that finds nothing",
		{
			imports: IMPORT,
			configure: `setupInterceptorsForExpress(${CONTAINER}, { autoDiscover: false });`,
		},
	],
];

describe("the order of interceptors, over HTTP", () => {
	it.each(RUN)("%s", async (_name, own) => {
		const setup = { ...own, files: ON_COMPAT };
		const sent = [
			...Object.keys(ROUTES).map((path) => ({
				path: `/api/order/${path}`,
			})),
			{ path: "/api/outer" },
		];
		const v4 = committed(files(setup));
		expect(build(v4)).toEqual([]);
		const before = await answers(v4, sent);
		const ran = Object.fromEntries(
			before.map(({ body }, n) => [
				sent[n].path.replace(/.*\//, ""),
				(body as { ran: Array<string> }).ran,
			]),
		);
		expect(ran).toEqual(ORDER);

		const v5 = committed(files(setup));
		const { status, json } = cli(v5, "--write");
		expect([status, json.findings.filter(blocked)]).toEqual([0, []]);
		expect(build(v5)).toEqual([]);
		const after = await answers(v5, sent);
		expect(after.map(({ body }) => body)).toEqual(
			before.map(({ body }) => body),
		);
	});
});

const blocked = ({ level }: Finding): boolean => level === "blocked";

const when = (configure: string, more: Setup = {}): Setup => ({
	imports: IMPORT,
	configure,
	...more,
});

/** Whether the call counts, does not, or which question stays open. */
// prettier-ignore
const READ: Array<[string, Setup, "yes" | "no" | "call" | "list"]> = [
	["at a helper in another file, with an alias", { imports: `import { around } from "./setup";`, configure: `around(${CONTAINER});`, files: { "src/setup.ts": HELPER } }, "yes"],
	["under an if", when(`if (process.env.X) { ${CALL} }`), "call"],
	["in an else", when(`if (process.env.X) { } else ${CALL}`), "call"],
	["after &&", when(`process.env.X && ${CALL}`), "call"],
	["in a condition", when(`process.env.X ? ${CALL.slice(0, -1)} : 0;`), "call"],
	["after a return", when(`if (process.env.X) return;\n${CALL}`), "call"],
	["in a switch", when(`switch (process.env.X) { case "a": ${CALL} }`), "call"],
	["in a loop", when(`for (const one of [1]) { void one; ${CALL} }`), "call"],
	["in a try with a catch", when(`try { ${CALL} } catch {}`), "call"],
	["in a try without one", when(`try { ${CALL} } finally { void 0; }`), "yes"],
	["in a block", when(`{ ${CALL} }`), "yes"],
	["twice, once without a condition", when(`if (process.env.X) { ${CALL} }\n${CALL}`), "yes"],
	["after a function that returns", when(`const f = () => { return 1; }; f();\n${CALL}`), "yes"],
	["in a method of the application", when("this.around();", { members: `private around(): void { ${CALL} }` }), "yes"],
	["in a method called under an if", when("if (process.env.X) this.around();", { members: `private around(): void { ${CALL} }` }), "call"],
	["in a function nobody calls", when("", { files: { "src/setup.ts": HELPER } }), "no"],
	["in a function handed on", when(`[${CONTAINER}].forEach(around);`, { imports: `import { around } from "./setup";`, files: { "src/setup.ts": HELPER } }), "call"],
	["in a callback", when(`[1].forEach(() => { ${CALL} });`), "call"],
	["under another name", when(`const setup = setupInterceptorsForExpress; setup(${CONTAINER});`), "call"],
	["only in a test", when("", { imports: "", files: { "test/a.spec.ts": `${IMPORT}\nsetupInterceptorsForExpress({} as any);` } }), "no"],
	["with autoDiscover: true", when(`setupInterceptorsForExpress(${CONTAINER}, { autoDiscover: true });`), "yes"],
	["with autoDiscover: undefined", when(`setupInterceptorsForExpress(${CONTAINER}, { autoDiscover: undefined });`), "no"],
	["with autoDiscover from a const", when(`const off = false; setupInterceptorsForExpress(${CONTAINER}, { autoDiscover: off });`), "no"],
	["with { autoDiscover } from a const", when(`const autoDiscover = false; setupInterceptorsForExpress(${CONTAINER}, { autoDiscover });`), "no"],
	["with autoDiscover from the environment", when(`setupInterceptorsForExpress(${CONTAINER}, { autoDiscover: process.env.X === "1" });`), "call"],
	["with options from elsewhere", when(`setupInterceptorsForExpress(${CONTAINER}, JSON.parse("{}"));`), "call"],
	["with options spread into it", when(`setupInterceptorsForExpress(${CONTAINER}, { ...JSON.parse("{}") });`), "call"],
	["with a list from elsewhere, for a class that is bound", when(`setupInterceptorsForExpress(${CONTAINER}, { customInterceptors: JSON.parse("[]") });`), "yes"],
];

/** The route's interceptor runs outside the controller's where its priority counts. */
const routeWith = (list: string, on = ""): string =>
	`import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, UseInterceptors } from "@expressots/core";
import { Bound, Field, First, Heir, Late, Loose, ran } from "./around";
void [Bound, Field, First, Heir, Late, Loose, ran];
${on} @controller("/one") export class One { @Get("/") @UseInterceptors(${list}) a() { return { a: 1 }; } @Get("/b") b() { return { b: 1 }; } }
export const Orders = CreateModule([One]);
`;

const found = (setup: Setup, module: string): Array<string> =>
	run(project(files(setup, module)))
		.findings.filter(
			({ rule }) => rule !== "app-hook" && rule !== "shared-class",
		)
		.map(
			({ level, rule, message, fix }) =>
				`${level} ${rule}: ${message} ${fix}`,
		);

describe("where the priority of the decorator counts", () => {
	it.each(READ.map(([name, setup, is]) => [name, is, setup] as const))(
		"%s: %s",
		(_name, expected, setup) => {
			const own = found(
				setup,
				routeWith("Bound", "@UseInterceptors(First)"),
			);
			if (expected === "no") return expect(own).toEqual([]);
			expect(own).toHaveLength(1);
			expect(own[0]).toContain(
				expected === "yes"
					? "Bound on One.a has the priority 5 and runs outside First (100) of the controller."
					: "On One.a, v4 runs Bound, First if it does, and First, Bound if not.",
			);
		},
	);

	it("counts always on 5.0, whether the call runs or not", () => {
		for (const setup of [{}, when(`if (process.env.X) { ${CALL} }`)])
			for (const name of ["Bound", "Loose"]) {
				const all = found(
					{ ...setup, files: ON_COMPAT },
					routeWith(name, "@UseInterceptors(First)"),
				);
				expect(all).toHaveLength(1);
				expect(all[0]).toContain(`${name} on One.a has the priority`);
			}
	});

	const IF = when(`if (process.env.X) { ${CALL} }`);

	it("says where the call is, which order v4 has in which case, and what to write", () => {
		expect(found(IF, routeWith("First, Bound"))).toEqual([
			"blocked express-interceptor: v4 counts the priority in @Interceptor() only for a class that setupInterceptorsForExpress() finds, and the code does not say whether the call in src/app.ts:14 runs. On One.a, v4 runs Bound, First if it does, and First, Bound if not. Call it in configureServices() without a condition, or give Bound the field priority = 5, which v4 always counts. Then run upgrade again.",
		]);
	});

	it.each([
		["the order is the same", "Bound, First", ""],
		["the field decides", "Field, Late", ""],
		["there is one", "Bound", ""],
		["the class is not in the container", "First, Loose", ""],
		[
			"the controller's are the outer ones",
			"First",
			"@UseInterceptors(Bound)",
		],
	])("asks nothing where %s", (_name, list, on) => {
		expect(found(IF, routeWith(list, on))).toEqual([]);
	});

	it("says it once for a controller", () => {
		expect(
			found(IF, routeWith("Field", "@UseInterceptors(First, Bound)")),
		).toHaveLength(2);
	});

	it("asks which classes are in a list it cannot read", () => {
		const more = {
			"src/around.ts": CLASSES.replace(
				"@Interceptor({ priority: 6 })",
				"@Interceptor({ priority: 6 }) @injectable()",
			).replace("Interceptor,", "Interceptor, injectable,"),
		};
		const setup = (list: string): Setup => ({
			...when(
				`setupInterceptorsForExpress(${CONTAINER}, { customInterceptors: ${list} });`,
				{ files: more },
			),
			imports: `${IMPORT} import { Loose } from "./around";`,
		});
		const route = routeWith("Loose", "@UseInterceptors(First)");
		const of = (list: string): string | undefined =>
			found(setup(list), route).find((one) =>
				one.includes("interceptor:"),
			);
		expect(of('JSON.parse("[]")')).toContain(
			"the code does not say which classes the call in src/app.ts:14 is given. On One.a, v4 runs Loose, First with Loose among them, and First, Loose if not. Write the classes out in customInterceptors, or give Loose the field priority = 6",
		);
		expect(of("[Loose]")).toContain("Loose on One.a has the priority 6");
		expect(of("[]")).toBeUndefined();
	});

	it.each([
		["a getter", "get priority() { return 5; }"],
		[
			"set in the constructor",
			"priority: number; constructor() { this.priority = 5; }",
		],
		["a parameter", "constructor(readonly priority = 5) {}"],
		["from the environment", "priority = Number(process.env.X);"],
	])(
		"blocks a priority that is %s, where the order depends on it",
		(_name, inside) => {
			const setup: Setup = {
				files: {
					"src/around.ts": CLASSES.replace("priority = 7;", inside),
				},
			};
			expect(found(setup, routeWith("First, Field"))[0]).toMatch(
				/^blocked unknown-code: The `priority` of Field is not a number in the code, so its order on One\.a is not known\. Write the number in the field, as in priority = 10\./,
			);
		},
	);
});
