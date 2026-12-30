/**
 * Mistakes of a v5 project that showed at a request, or stopped the start
 * with an error that names no place: each in a small application in both
 * decorator modes, and what must not be taken for one.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import {
	check,
	inBothModes,
	project,
	type Outcome,
} from "../support/v5-project";

// Every test below starts tsx.
jest.setTimeout(90_000);

const AUTH = `
@provideSingleton()
class Auth { authenticate() { return null; } }`;
const guarded = (guards: string): string => `
@controller("/probe")
class Probe {
	@GET("/", { ${guards} })
	get() { return 1; }
}
export const app = createApp([createModule([Probe])], { authenticate: Auth as never });
`;
const probe = (field = ""): string => `
@controller("/probe")
class Probe {
	${field}
	@GET("/", { public: true })
	get() { return 1; }
}
`;
/** The errors of a failed check, each as its own text. */
const errorsOf = ({ ok, error }: Outcome): Array<string> => {
	expect(ok).toBe(false);
	return error!.message.split("\n\n");
};

describe("routes a class inherits", () => {
	it("fail without @controller(), and say what each decorator mode needs", async () => {
		const [standard, legacy] = await inBothModes(`
class Crud {
	@GET("/", { public: true })
	list() { return []; }
}
class Users extends Crud {}
export const app = createApp([createModule([Users], { name: "Shop" })]);
`);
		for (const { outcome } of [standard, legacy])
			expect(outcome.error).toMatchObject({
				code: "EXP1016",
				summary:
					"Users has the routes of Crud and no @controller(), so they answer 404.",
				requestedBy: "src/app.ts:7",
				why: "Shop lists it, and without @controller() a class is a provider.",
			});
		expect(standard.outcome.error!.fix).toBe(
			'Write @controller("/path") above "class Users".',
		);
		expect(legacy.outcome.error!.fix).toBe(
			'Write @controller("/path") above "class Users", and move the routes of Crud into it: with "experimentalDecorators" a route is not inherited.',
		);
	});

	it("are no mistake of a provider that extends a served controller", async () => {
		for (const { outcome } of await inBothModes(`
@controller("/crud")
class Crud {
	@GET("/", { public: true })
	list() { return []; }
}
class Report extends Crud {}
export const app = createApp([createModule([Crud, Report])]);
`)) {
			expect(outcome).toMatchObject({ ok: true });
			expect(outcome).not.toHaveProperty("warnings");
		}
	});
});

describe("an abstract class that is created itself", () => {
	it("fails with what it lacks and what to provide", async () => {
		for (const { outcome } of await inBothModes(`
@provideSingleton()
abstract class Clock {
	abstract now(): number;
	abstract readonly zone: string;
	later() { return this.now() + 1; }
}
class SystemClock extends Clock { now() { return 1; } readonly zone = "UTC"; }
void SystemClock;
abstract class Store { abstract save(): void; }
abstract class SqlStore extends Store { abstract query(): void; }
const STORE = token<Store>("STORE");

@controller("/probe")
abstract class Probe {
	private readonly clock = inject(Clock);
	private readonly store = inject(STORE);
	abstract name(): string;
	@GET("/", { public: true })
	get() { this.store.save(); return [this.clock.now(), this.name()]; }
}
export const app = createApp([
	createModule([Probe, { provide: STORE, useClass: SqlStore }] as never),
]);
`)) {
			const errors = errorsOf(outcome);
			expect(errors).toHaveLength(3);
			for (const text of [
				"Clock is abstract, and is created without now and zone.\n  Requested by: src/app.ts:4\n",
				'Fix: Write { provide: Clock, useClass: SystemClock, scope: "application" } in a createModule([...]).',
				"SqlStore is abstract, and is created without query and save.\n  Requested by: src/app.ts:12\n",
				"Fix: Write { provide: STORE, useClass: ... } in a createModule([...]), with a class that extends SqlStore.",
				"Probe is abstract, and is created without name.\n  Requested by: src/app.ts:16\n",
				'Fix: Write name in Probe, and remove "abstract".',
				"Code: EXP1016",
			])
				expect(outcome.error!.message).toContain(text);
		}
	});

	it("is none that lacks nothing, or that another class stands in for", async () => {
		for (const { outcome } of await inBothModes(`
@provideSingleton()
abstract class Ids { next() { return 1; } }
@provideSingleton()
abstract class Clock { abstract now(): number; }
@provideSingleton()
class SystemClock extends Clock { now() { return 1; } }
abstract class Named { abstract name: string; abstract run(): void; }
@provideSingleton()
abstract class Job extends Named { name = "job"; run() {} }
@provideSingleton()
abstract class Unused { abstract now(): number; }
void Unused;
${probe("private readonly all = [inject(Ids), inject(Clock), inject(Job)].length;")}
export const app = createApp([
	createModule([Probe, { provide: Clock, useClass: SystemClock }]),
]);
`)) {
			expect(outcome.error?.message).toBeUndefined();
			expect(outcome).not.toHaveProperty("warnings");
		}
	});
});

describe("a provider entry", () => {
	it.each([
		["provid: DB, useValue: 1", "provid"],
		["Provide: DB, useValue: 1", "Provide"],
		["token: DB, useFactory: () => 1", "token"],
	])("with { %s } is told of its key", async (entry, key) => {
		for (const { outcome } of await inBothModes(`
const DB = token<number>("DB");
${probe("private readonly db = inject(DB);")}
export const app = createApp([
	createModule([
		Probe,
		{ ${entry} },
	] as never, { name: "Shop" }),
]);
`))
			expect(outcome.error).toMatchObject({
				code: "EXP4006",
				summary: 'An entry of Shop has no "provide".',
				requestedBy: "src/app.ts:15",
				why: `"${key}" is no key of a provider. Its keys are provide, useClass, useValue, useFactory and scope.`,
				fix: `Write "provide" in place of "${key}".`,
			});
	});

	it("without a way to make it is named, also as one of several", async () => {
		for (const { outcome } of await inBothModes(`
const A = token<number>("A");
const B = token<number>("B");
export const app = createApp([
	createModule([
		{ provide: A, scope: "application" },
		{ provide: B, scope: "application" },
	] as never),
]);
`))
			expect(outcome.error).toMatchObject({
				code: "EXP1016",
				summary:
					"A module provides A without a class, a value or a factory.",
				requestedBy: "src/app.ts:7",
			});
	});

	it("with a factory that gives a promise is a warning, async or not", async () => {
		for (const { outcome } of await inBothModes(`
const [A, B, C, D, E] = ["A", "B", "C", "D", "E"].map((name) => token<unknown>(name));
async function connect() { return 1; }
const open = async (size: number) => size;
function plain() { return 1; }
${probe("private readonly all = [A, B, C, D, E].map((one) => inject(one)).length;")}
export const app = createApp([
	createModule([
		Probe,
		{ provide: A, useFactory: () => connect() },
		{ provide: B, useFactory() { return open(2); } },
		{ provide: C, useFactory: () => Promise.resolve(1) },
		{ provide: D, useFactory: () => plain() },
		{ provide: E, useFactory: () => ({ connect: () => connect() }) },
	]),
]);
`)) {
			expect(outcome.error?.message).toBeUndefined();
			expect(outcome.warnings!.map(({ summary }) => summary)).toEqual(
				["A", "B", "C"].map(
					(name) =>
						`The factory of ${name} in app gives a promise, and so does inject(${name}).`,
				),
			);
		}
	});
});

describe("a function in guards", () => {
	it.each([
		["guards: shared", 5],
		["guards: [...shared]", 5],
	])("is found through { %s }", async (guards, line) => {
		for (const { outcome } of await inBothModes(
			`${AUTH}
const own = () => true;
const shared = [own] as never[];
${guarded(guards)}`,
		))
			expect(outcome.error).toMatchObject({
				code: "EXP4006",
				summary: "own in guards is a function.",
				requestedBy: `src/app.ts:${line + 1}`,
				fix: 'Write { name: "own", check: own } in place of own in guards.',
			});
	});

	it("that makes a guard has to be called", async () => {
		const maker = (text: string): Promise<Array<{ outcome: Outcome }>> =>
			inBothModes(
				`${AUTH}\n${text}\n${guarded("guards: [owner as never]")}`,
			);
		const [arrows, functions] = await Promise.all([
			maker(
				`const owner = (id: string) => ({ name: "owner", check: () => id === "x" });`,
			),
			// `new` takes this one, so it stops nothing.
			maker(
				`function owner(id: string) { return { name: "owner", check: () => id === "x" }; }`,
			),
		]);
		for (const { outcome } of arrows)
			expect(outcome.error).toMatchObject({
				code: "EXP4006",
				summary: "owner in guards is a function.",
				requestedBy: "src/app.ts:9",
				fix: "Write owner(id) in place of owner in guards.",
			});
		for (const { outcome } of functions)
			expect(outcome.error).toMatchObject({
				code: "EXP4006",
				summary:
					"owner is a function that is not called, and gets undefined for what it asks for.",
				requestedBy: "src/app.ts:5",
				fix: "Write owner(...) in place of owner where it is listed.",
			});
	});

	it("is found in a list of another file", async () => {
		const dir = project(
			"standard",
			`import { shared } from "./guards.js";\n${AUTH}\n${guarded("guards: shared as never")}`,
		);
		fs.writeFileSync(
			path.join(dir, "src/guards.ts"),
			"const own = () => true;\nexport const shared = [own];\n",
		);
		const { outcome } = await check(dir);
		expect(outcome.error).toMatchObject({
			summary: "own in guards is a function.",
			requestedBy: "src/guards.ts:2",
		});
	});

	it("has a code and a place also where its name is not found", async () => {
		for (const { outcome } of await inBothModes(
			`${AUTH}
class Rules { static own = () => true; }
${guarded("guards: [Rules.own as never]")}`,
		)) {
			expect(outcome.error).toMatchObject({
				code: "EXP4006",
				summary:
					"createApp() was given a function in place of a class.",
				requestedBy: "src/app.ts:12",
			});
			expect(outcome.error!.fix).toContain(
				'{ name: "isAllowed", check: isAllowed }',
			);
		}
	});

	it("is no mistake where core's own needs no call", async () => {
		const code = `${AUTH}\n${guarded("guards: [requireAuth as never]")}`;
		for (const { outcome } of await inBothModes(
			`import { requireAuth } from "@expressots/core";\n${code}`,
		))
			expect(outcome).toMatchObject({ ok: true });
	});
});
