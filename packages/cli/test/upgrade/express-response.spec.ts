/** The `Response` that `express-response` writes answers as v4 did, asked of both. */

import * as fs from "node:fs";
import * as path from "node:path";
import { appWith, removeProjects, run } from "./project";
import { answers, build, cli, committed, git } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(910_000);
afterAll(removeProjects);

it("gives an answer like v4's, word for word", async () => {
	const COOKIE = `httpOnly: true, sameSite: "strict", path: "/api/auth"`;
	const HANDLERS: Array<[string, string]> = [
		[
			"Post",
			`res.cookie("sid", "s 1", { ${COOKIE}, maxAge: 60000 }); return { a: 1 };`,
		],
		["Post", `res.clearCookie("sid", { ${COOKIE} }); return { a: 2 };`],
		["Post", `res.clearCookie("sid", OPTIONS).json({ a: 3 });`],
		[
			"Post",
			`res.cookie("sid", { b: 1 }, { ...{}, httpOnly: true, sameSite: true, maxAge: HOUR }).end();`,
		],
		["Post", `res.set("x-a", "1"); return "text";`],
		["Get", `res.set("x-a", "1"); return { a: 4 };`],
		["Get", `res.set("x-a", "1"); return Buffer.from("raw");`],
		["Get", `res.type("text/csv"); return "a,b";`],
		["Get", `res.set("x-a", "1").send({ a: 5 });`],
		["Post", `res.redirect("/other");`],
		["Put", `res.cookie("sid", "7", { httpOnly: true }); return { a: 6 };`],
		["Delete", `res.clearCookie("sid", OPTIONS).end();`],
		["Post", `res.status(202).set("x-a", "1"); return { a: 7 };`],
	];
	const text = `import { controller, Delete, Get, Post, Put, response } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
import { cookie } from "@expressots/core/next";
void cookie;
const HOUR = 3_600_000;
const OPTIONS = { ${COOKIE} } as const;
void [HOUR, OPTIONS];
@controller("/all")
export class All {
${HANDLERS.map(([method, body], n) => `    @${method}("/${n}") h${n}(@response() res: any) { ${body} }`).join("\n")}
}
export const AllModule = CreateModule([All]);
`;
	const root = committed({
		"src/all.ts": text,
		"src/app.ts": appWith("[AllModule]", {
			before: 'import { AllModule } from "./all";',
		}),
		"src/main.ts": `import { bootstrap } from "@expressots/core";
import { App } from "./app";
void bootstrap(App, { port: Number(process.env.PORT ?? 3000) });
`,
	});
	const requests = HANDLERS.map(([method], n) => ({
		method: method.toUpperCase(),
		path: `/api/all/${n}`,
	}));
	const shown = async () =>
		(await answers(root, requests)).map(
			({ status, type, headers, body }) => ({
				status,
				type: status === 302 ? undefined : type,
				body: status === 302 ? undefined : body,
				more: headers["x-a"],
				cookie: (headers["set-cookie"] ?? "")
					.split("; ")
					// Express says both, and v5 adds Secure and Lax.
					.filter(
						(one) => !/^(Expires|Secure|SameSite=Lax)/.test(one),
					)
					// v4 clears by a date.
					.filter((one) => one !== "Max-Age=0")
					.sort(),
			}),
		);
	expect(build(root)).toEqual([]);
	const v4 = await shown();
	expect(v4[0]).toMatchObject({
		status: 201,
		type: "application/json",
		cookie: [
			"HttpOnly",
			"Max-Age=60",
			"Path=/api/auth",
			"SameSite=Strict",
			"sid=s%201",
		],
	});
	const fixed = run(root)
		.findings.filter(({ rule }) => rule === "express-response")
		.map(
			({ fix }) =>
				/: return ((?:Response\.json|new Response)\(.*?\))(?=, with|\. )/.exec(
					fix,
				)![1],
		);
	expect(fixed).toHaveLength(HANDLERS.length);
	let after = text;
	for (const [n, [, body]] of HANDLERS.entries())
		after = after.replace(
			`h${n}(@response() res: any) { ${body} }`,
			`h${n}() { return ${fixed[n]}; }`,
		);
	fs.writeFileSync(path.join(root, "src/all.ts"), after);
	git(root, "add", "-A");
	git(root, "commit", "-qm", "fixes");
	const { json } = cli(root, "--write");
	expect(json.error).toBeUndefined();
	expect(json).toMatchObject({ ok: true });
	expect(build(root)).toEqual([]);
	expect(await shown()).toEqual(v4);
});
