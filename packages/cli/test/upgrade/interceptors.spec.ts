/**
 * v4 sends the handler's answer itself and never gives an interceptor its
 * error; v5 sends what `intercept()` gives. Each form here runs in v4. What
 * `upgrade` rewrites runs in v5 too, and answers the same. What it blocks is
 * written for v5 by hand, to show that the answer would differ.
 */

import type { Finding } from "../../src/upgrade/findings";
import { appWith, project, removeProjects, run } from "./project";
import { answers, build, cli, committed } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_480_000);
afterAll(removeProjects);

const CAUGHT = "catches errors and does not throw the same error again";
const TWICE = "calls next.handle() more than once";
const AGAIN = "calls next.handle() again in its catch";
const THROWS = "throws after next.handle()";
const OTHER = "returns something other than what next.handle() gives";
const FINALLY = "leaves its finally block";
const NOTHING = "does not return what next.handle() gives";
const INSIDE = "calls next.handle() inside another function";
const CHANGES = "changes what next.handle() gives";

/** What the form gives: nothing, `changed`, or the start of what blocks it. */
type Expected = "same" | "changed" | string;

// prettier-ignore
const FORMS: Array<[string, Expected, string]> = [
	// A catch that lets the handler's error through
	["rethrows", "changed", `try { return await next.handle(); } catch (error) { audit(error); throw error; }`],
	["rethrows on both branches", "changed", `try { return await next.handle(); } catch (error) { if (error instanceof AppError) { audit(error); throw error; } else { throw error; } }`],
	["rethrows by another name", "changed", `try { return await next.handle(); } catch (error) { const known = error as Error; throw known; }`],
	["rethrows after a try of its own", "changed", `try { return await next.handle(); } catch (error) { try { audit(error); } catch { audit(0); } throw error; }`],
	["rethrows in a finally of its own", "changed", `try { return await next.handle(); } catch (error) { try { audit(error); } finally { throw error; } }`],
	["rethrows twice", "changed", `try { try { return await next.handle(); } catch (error) { audit(error); throw error; } } catch (again) { throw again; }`],
	["rethrows, and awaits a name", "changed", `const running = next.handle(); try { return await running; } catch (error) { throw error; }`],
	["rethrows, with a finally", "changed", `try { const value = await next.handle(); return value; } catch (error) { throw error; } finally { audit(1); }`],
	["rethrows from a loop", "changed", `for (;;) { try { return await next.handle(); } catch (error) { throw error; } }`],
	["listens to the promise", "changed", `const running = next.handle(); running.catch(audit); return running;`],
	// A catch that does not
	["swallows", CAUGHT, `try { return await next.handle(); } catch (error) { audit(error); }`],
	["swallows without a binding", CAUGHT, `try { return await next.handle(); } catch { }`],
	["returns nothing", CAUGHT, `try { return await next.handle(); } catch { return; }`],
	["returns a fallback", CAUGHT, `try { return await next.handle(); } catch { return { n: 0 }; }`],
	["rethrows under an if", CAUGHT, `try { return await next.handle(); } catch (error) { if (!(error instanceof AppError)) throw error; }`],
	["rethrows in one case", CAUGHT, `try { return await next.handle(); } catch (error) { switch ((error as Error).name) { case "TypeError": throw error; } }`],
	["throws another error", CAUGHT, `try { return await next.handle(); } catch { throw new AppError("Sorry", 503); }`],
	["throws another with the cause", CAUGHT, `try { return await next.handle(); } catch (error) { throw new Sorry("Sorry", { cause: error }); }`],
	["reassigns the binding", CAUGHT, `try { return await next.handle(); } catch (error) { error = new AppError("Sorry", 503); throw error; }`],
	["changes the error", CAUGHT, `try { return await next.handle(); } catch (error: any) { error.message = "Sorry"; throw error; }`],
	["throws a part of the error", CAUGHT, `try { return await next.handle(); } catch ({ message }: any) { throw message; }`],
	["swallows its own rethrow", CAUGHT, `try { return await next.handle(); } catch (error) { try { throw error; } catch { } }`],
	["swallows further out", CAUGHT, `try { try { return await next.handle(); } catch (error) { throw error; } } catch { }`],
	["swallows past a finally", CAUGHT, `try { try { return await next.handle(); } finally { audit(1); } } catch { }`],
	["swallows an awaited name", CAUGHT, `const running = next.handle(); try { return await running; } catch { }`],
	["leaves the loop", CAUGHT, `for (;;) { try { return await next.handle(); } catch { break; } }`],
	["tries again", AGAIN, `try { return await next.handle(); } catch { return next.handle(); }`],
	["tries three times", CAUGHT, `for (let i = 0; i < 3; i++) { try { return await next.handle(); } catch (error) { if (i === 2) throw error; } } return next.handle();`],
	// A finally that decides
	["returns in finally", OTHER, `try { return await next.handle(); } finally { return; }`],
	["returns the value in finally", FINALLY, `const running = next.handle(); try { return await running; } finally { return running; }`],
	["throws in finally", THROWS, `try { return await next.handle(); } finally { throw new AppError("Sorry", 503); }`],
	["breaks out of finally", FINALLY, `const running = next.handle(); for (;;) { try { await running; } finally { break; } } return running;`],
	["calls again in finally", TWICE, `try { return await next.handle(); } finally { await next.handle(); }`],
	// A catch that cannot get the handler's error
	["catches before the handler", "same", `try { await Promise.reject(1); } catch { audit(1); } return next.handle();`],
	["throws before the handler", "same", `try { await Promise.reject(1); } catch { throw new AppError("Closed", 423); } return next.handle();`],
	["catches after the handler", "same", `const value = await next.handle(); try { await Promise.reject(1); } catch { audit(1); } return value;`],
	["returns the promise without await", "same", `try { return next.handle(); } catch { throw new AppError("Sorry", 503); }`],
	["falls back to the handler", "same", `try { await Promise.reject(1); return next.handle(); } catch { return next.handle(); }`],
	["returns the handler in finally", "same", `try { audit(1); } finally { return next.handle(); }`],
	["has a finally", "same", `try { return await next.handle(); } finally { audit(1); }`],
	["calls it on either branch", "same", `if (Date.now() % 2) return next.handle(); else { const value = await next.handle(); return value; }`],
	["calls it in a switch", "same", `switch (Date.now() % 2) { case 0: return next.handle(); default: return await next.handle(); }`],
	["changes a copy", "same", `const value: any = await next.handle(); const copy = { ...value }; copy.b = 2; audit(copy); return value;`],
	// More than one call
	["runs it twice", TWICE, `await next.handle(); return next.handle();`],
	["runs it twice and returns the first", TWICE, `const value = await next.handle(); await next.handle(); return value;`],
	["runs it in a loop", TWICE, `for (let i = 0; i < 2; i++) await next.handle(); const value = await next.handle(); return value;`],
	["runs it again under an if", TWICE, `const value = await next.handle(); if (value) await next.handle(); return value;`],
	["runs it in a function", INSIDE, `const work = async () => { await next.handle(); }; await work(); const value = await next.handle(); return value;`],
	["passes it on", "uses `next.handle` without calling it there", `const work = next.handle; audit(work); return next.handle();`],
	// What v4 dropped
	["throws after the handler", THROWS, `const value = await next.handle(); if (Date.now() > 1) throw new AppError("Late", 503); return value;`],
	["returns on one path", `${NOTHING} on every path`, `const value: any = await next.handle(); if (value.n > 99) return value;`],
	["returns nothing at all", `${NOTHING}. v4`, `await next.handle();`],
	["writes to the value", CHANGES, `const value: any = await next.handle(); if (value) value.b = 2; return value;`],
	["deletes from the value", CHANGES, `const value: any = await next.handle(); const all = value; if (all) delete all.n; return value;`],
	["assigns to the value", CHANGES, `const value: any = await next.handle(); if (value) Object.assign(value, { b: 2 }); return value;`],
	["adds to a list of the value", CHANGES, `const value: any = await next.handle(); if (value) value.list.push(2); return value;`],
	["changes the items of the value", CHANGES, `const value: any = await next.handle(); for (const item of value?.items ?? []) item.a = 2; return value;`],
];

/** Blocked with the same answer in this run: the difference is one the code can have, not one it must have. */
const CAN_DIFFER = new Set([
	"returns the value in finally",
	"breaks out of finally",
	"calls again in finally",
	"passes it on",
]);

const nameOf = (index: number): string => `Form${index}`;
const FIXED = new Set(["same", "changed"]);

/** `/n/ok` answers, `/n/fail` refuses with 409, `/n/runs` says how often both ran. */
function v4Module(indexes: ReadonlyArray<number>, name: string): string {
	return `import { controller, Get } from "@expressots/adapter-express";
import { AppError, type CallHandler, CreateModule, type ExecutionContext, type IInterceptor, provide, UseInterceptors } from "@expressots/core";
import { audit, ran, runs, Sorry } from "./runs";
${indexes.map((n) => `@provide(${nameOf(n)})\nexport class ${nameOf(n)} implements IInterceptor {\n    async intercept(_context: ExecutionContext, next: CallHandler): Promise<any> { ${FORMS[n][2]} }\n}`).join("\n")}
${indexes
	.map(
		(n) => `@controller("/${n}") export class C${n} {
    @Get("/ok") @UseInterceptors(${nameOf(n)}) ok() { return { n: ran(${n}), list: [1], items: [{ a: 1 }] }; }
    @Get("/fail") @UseInterceptors(${nameOf(n)}) fail(): { n: number } { ran(${n}); throw new AppError("Taken", 409); }
    @Get("/runs") runs() { return { runs: runs(${n}) }; }
}`,
	)
	.join("\n")}
export const ${name} = CreateModule([${indexes.map((n) => `C${n}`).join(", ")}]);
`;
}

const RUNS = `const counts = new Map<number, number>();
export const runs = (n: number): number => counts.get(n) ?? 0;
export const ran = (n: number): number => { counts.set(n, runs(n) + 1); return runs(n); };
export const audit = (_what: unknown): void => undefined;
export class Sorry extends Error { constructor(message: string, readonly options: { cause: unknown }) { super(message); } }
`;

const all = FORMS.map((_, n) => n);
const kept = all.filter((n) => FIXED.has(FORMS[n][1]));
/** Each on a connection of its own: v4 may close one where a handler ran twice. */
const requests = (indexes: ReadonlyArray<number>) =>
	indexes.flatMap((n) =>
		["ok", "fail", "runs"].map((one) => ({
			path: `/api/${n}/${one}`,
			headers: { connection: "close" },
		})),
	);

/** The status and the body that a client decides on, for each form. */
async function answered(
	root: string,
	indexes: ReadonlyArray<number>,
): Promise<Map<number, string>> {
	const found = await answers(root, requests(indexes));
	return new Map(
		indexes.map((n, at) => [
			n,
			found
				.slice(at * 3, at * 3 + 3)
				.map(({ status, body }) => {
					const { detail } = Object(body) as { detail?: string };
					return `${status} ${detail ?? JSON.stringify(body)}`;
				})
				.join(" | "),
		]),
	);
}

const app = (name: string): string =>
	appWith(`[${name}]`, { before: `import { ${name} } from "./forms";` });

describe("what an interceptor does with the answer", () => {
	let findings: Array<Finding>;

	beforeAll(() => {
		findings = run(
			project({
				"src/app.ts": app("Forms"),
				"src/runs.ts": RUNS,
				"src/forms.ts": v4Module(all, "Forms"),
			}),
		).findings.filter(({ rule }) => rule !== "empty-get");
	});

	it.each(FORMS.map(([name, expected], n) => [name, expected, n] as const))(
		"%s: %s",
		(_name, expected, n) => {
			const own = findings.filter(({ message }) =>
				message.startsWith(`${nameOf(n)}.intercept `),
			);
			if (expected === "same") return expect(own).toEqual([]);
			expect(own).toHaveLength(1);
			expect(own[0].rule).toBe("express-interceptor");
			if (expected === "changed") {
				expect(own[0].level).toBe("changed");
				expect(own[0].message).toBe(
					`${nameOf(n)}.intercept catches errors. v4 never gave it the handler's; v5 will, so what it does with an error runs for those too. The caller gets the same answer.`,
				);
				return;
			}
			expect(own[0].level).toBe("blocked");
			expect(own[0].message).toContain(
				`${nameOf(n)}.intercept ${expected}`,
			);
			if (expected === CAUGHT || expected === AGAIN)
				expect(own[0].fix).toContain(
					"In the catch, do your work, then throw error: catch (error) { …; throw error; }.",
				);
		},
	);

	it("reports nothing else of these classes", () => {
		expect(
			findings.filter(({ message }) => !/^Form\d+\./.test(message)),
		).toEqual([]);
	});

	it("rewrites only what answers as v4 does, and v4's answers show why the rest waits", async () => {
		const root = committed({
			"src/app.ts": app("Forms"),
			"src/runs.ts": RUNS,
			"src/forms.ts": v4Module(all, "Forms"),
		});
		expect(build(root)).toEqual([]);
		const v4 = await answered(root, all);

		const upgraded = committed({
			"src/app.ts": app("Forms"),
			"src/runs.ts": RUNS,
			"src/forms.ts": v4Module(kept, "Forms"),
		});
		expect(cli(upgraded, "--write").status).toBe(0);
		expect(build(upgraded)).toEqual([]);
		const v5 = await answered(upgraded, kept);
		expect(kept.map((n) => [FORMS[n][0], v5.get(n)])).toEqual(
			kept.map((n) => [FORMS[n][0], v4.get(n)]),
		);

		// The others, as `upgrade` would write them.
		const waiting = all.filter((n) => !kept.includes(n));
		const byHand = committed({
			"src/main.ts": `import { AppError, controller, createApp, createModule, GET, provideSingleton } from "@expressots/core/next";
import { serve } from "@expressots/micro/node";
import { audit, ran, runs, Sorry } from "./runs";
${waiting.map((n) => `@provideSingleton() export class ${nameOf(n)} { async intercept(_context: unknown, next: () => Promise<any>): Promise<any> { ${FORMS[n][2].replaceAll("next.handle", "next")} } }`).join("\n")}
${waiting
	.map(
		(n) => `@controller("/${n}") export class C${n} {
    @GET("/ok", { public: true, interceptors: [${nameOf(n)}] }) ok() { return { n: ran(${n}), list: [1], items: [{ a: 1 }] }; }
    @GET("/fail", { public: true, interceptors: [${nameOf(n)}] }) fail(): { n: number } { ran(${n}); throw new AppError("Taken", 409); }
    @GET("/runs", { public: true }) runs() { return { runs: runs(${n}) }; }
}`,
	)
	.join("\n")}
void serve(createApp([createModule([${waiting.map((n) => `C${n}`).join(", ")}])], { prefix: "/api" }), { port: Number(process.env.PORT) });
`,
			"src/runs.ts": RUNS,
		});
		expect(build(byHand)).toEqual([]);
		const differing = await answered(byHand, waiting);
		expect(
			waiting
				.filter((n) => differing.get(n) === v4.get(n))
				.map((n) => FORMS[n][0]),
		).toEqual([...CAN_DIFFER]);
	});
});
