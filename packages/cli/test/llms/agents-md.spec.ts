/**
 * The examples of the v5 template, a feature with its test in AGENTS.md and a
 * guard in docs/agents.md, are what a coding agent copies: put into the
 * template, they compile, pass `check` and their test, and answer.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(250_000);

const PACKAGES = path.resolve(__dirname, "../../..");
const TEMPLATE = path.resolve(PACKAGES, "../templates/starter");
const CLI = path.resolve(__dirname, "../../bin/cli.js");
const TSC = require.resolve("typescript/bin/tsc");
const BIN = path.resolve(__dirname, "../../node_modules/.bin");

const ADMIN = "a".repeat(32);
const MEMBER = "m".repeat(32);

/** Sends each request to the built application, and prints the answers. */
const ASK = `
const { app } = require("./dist/app.js");
const ask = async ([token, path, body, account]) => {
	const response = await app.handler(new Request("http://localhost" + path, {
		method: body ? "POST" : "GET",
		headers: {
			"content-type": "application/json",
			...(account && { "x-account": account }),
			...(token && { authorization: "Bearer " + token }),
		},
		...(body && { body: JSON.stringify(body) }),
	}));
	return [
		response.status,
		await response.json(),
		response.headers.get("www-authenticate"),
		response.headers.get("cache-control"),
	];
};
(async () => {
	const answers = [];
	for (const one of JSON.parse(process.argv[1])) answers.push(await ask(one));
	console.log("ANSWERS" + JSON.stringify(answers));
})();
`;

const read = (name: string): string =>
	fs.readFileSync(path.join(TEMPLATE, name), "utf8").replace(/\r\n/g, "\n");

/** The blocks of TypeScript in a guide. */
const examples = (name: string): Array<string> =>
	[...read(name).matchAll(/```ts\n([^]*?)```/g)].map((match) => match[1]);

describe("the examples in templates/starter/AGENTS.md", () => {
	let dir: string;
	const run = (...args: Array<string>) =>
		spawnSync(process.execPath, args, {
			cwd: dir,
			encoding: "utf8",
			env: {
				...process.env,
				ADMIN_TOKEN: ADMIN,
				MEMBER_TOKEN: MEMBER,
				PATH: `${BIN}${path.delimiter}${process.env.PATH ?? ""}`,
			},
		});

	/** What the built application answers to each [token, path, body, account]. */
	const ask = (
		...requests: Array<[string, string, object?, string?]>
	): Array<[number, object, string | null, string | null]> => {
		const { stdout, stderr } = run("-e", ASK, JSON.stringify(requests));
		const answers = /^ANSWERS(.*)$/m.exec(stdout)?.[1];
		if (!answers) throw new Error(`No answers:\n${stdout}${stderr}`);
		return JSON.parse(answers);
	};

	beforeAll(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-agents-"));
		for (const name of [
			"src",
			"package.json",
			"expressots.config.ts",
			"tsconfig.json",
			"tsconfig.build.json",
			"jest.config.ts",
			"test",
		])
			fs.cpSync(path.join(TEMPLATE, name), path.join(dir, name), {
				recursive: true,
			});

		// "junction" makes a directory link on Windows without admin rights.
		const link = (from: string, name: string): void => {
			const to = path.join(dir, "node_modules", name);
			fs.mkdirSync(path.dirname(to), { recursive: true });
			fs.symlinkSync(fs.realpathSync(from), to, "junction");
		};
		link(path.join(PACKAGES, "core"), "@expressots/core");
		link(path.join(PACKAGES, "micro"), "@expressots/micro");
		link(path.join(PACKAGES, "core/node_modules/zod"), "zod");
		for (const name of [
			"@types/node",
			"@types/jest",
			"jest",
			"ts-jest",
			"typescript",
		])
			link(path.join(PACKAGES, "cli/node_modules", name), name);

		const [example = "", ...others] = examples("AGENTS.md");
		expect(others).toEqual([]);
		const files = example.split(/^(?=\/\/ (?:src|test)\/)/m);
		expect(
			files.map((one) => /^\/\/ ([\w./-]+\.ts)/.exec(one)?.[1]),
		).toEqual([
			"src/notices/notice.repository.ts",
			"src/notices/notice.controller.ts",
			"src/notices/notice.module.ts",
			"src/app.ts",
			"test/notices.spec.ts",
		]);
		const [repository, controller, module, wiring, spec] = files;
		const [guardExample = ""] = examples("docs/agents.md");

		// The guard's file, and its line for a route: put on two routes of the
		// example's controller, of which the second is public.
		const [, guardFile] = /^\/\/ ([\w./-]+\.ts)/.exec(guardExample) ?? [];
		expect(guardFile).toBe("src/auth/same-account.guard.ts");
		fs.writeFileSync(path.join(dir, guardFile), guardExample);
		// Under "/own": GET "/:topic" of the example takes every shorter path.
		const route = (
			/^\/\/ (@GET\(.*\))$/m.exec(guardExample)?.[1] ?? ""
		).replace("/mine", "/own/mine");
		expect(route).toContain("guards: [sameAccount]");
		const open = route
			.replace("/own/mine", "/own/open")
			.replace("{ guards", "{ public: true, guards");

		fs.mkdirSync(path.join(dir, "src/notices"));
		fs.writeFileSync(
			path.join(dir, "src/notices/notice.controller.ts"),
			`import type { Principal } from "@expressots/core";
import { sameAccount } from "../auth/same-account.guard";
${controller.trimEnd().replace(
	/\}$/,
	() => `
	${route}
	mine({ principal }: { principal: Principal<Account> }) {
		return { of: principal.details.name };
	}

	${open}
	open() {
		return { open: true };
	}
}
`,
)}`,
		);
		for (const [name, text] of [
			["src/notices/notice.repository.ts", repository],
			["src/notices/notice.module.ts", module],
			["test/notices.spec.ts", spec],
		])
			fs.writeFileSync(path.join(dir, name), text);
		// The two lines for src/app.ts: an import, and the list of modules in
		// place of the template's own.
		const [importLine, createLine] = wiring
			.split("\n")
			.slice(1)
			.map((line) => line.replace(/^\/\/ /, ""));
		const appFile = path.join(dir, "src/app.ts");
		const app = fs.readFileSync(appFile, "utf8");
		const wired = app.replace(
			/^export const app = createApp\(.*$/m,
			() => createLine,
		);
		expect(wired).not.toBe(app);
		fs.writeFileSync(appFile, `${importLine}\n${wired}`);
	});

	afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

	it("compiles in the template, and answers 200, 400, 401, 403 and 404", () => {
		expect(run(TSC, "-p", "tsconfig.build.json").stdout).toBe("");

		const news = "/api/notices/news";
		const text = { text: "Hello" };
		const answers = ask(
			["", news],
			[ADMIN, news, text],
			[ADMIN, news, { text: "", extra: true }],
			[ADMIN, `/api/notices/${"x".repeat(21)}`, text],
			["", news, text],
			[MEMBER, news, text],
			["", news],
		);
		const notice = { text: "Hello", from: "Ada" };
		expect(answers.map(([status, body]) => [status, body])).toEqual([
			[404, expect.objectContaining({ detail: "No such topic" })],
			[201, notice],
			[400, expect.objectContaining({ errorCode: "EXP3003" })],
			[400, expect.objectContaining({ errorCode: "EXP3003" })],
			[401, expect.objectContaining({ errorCode: "EXP2005" })],
			[403, expect.objectContaining({ errorCode: "EXP2006" })],
			[200, [notice]],
		]);
	});

	it("has a test that passes, beside the template's own", () => {
		const { success, testResults } = JSON.parse(
			run(require.resolve("jest/bin/jest"), "--no-cache", "--json")
				.stdout,
		);
		expect(success).toBe(true);
		expect(
			testResults.map((one: { name: string }) => path.basename(one.name)),
		).toEqual(expect.arrayContaining(["app.spec.ts", "notices.spec.ts"]));
	});

	it("shows a body that needs one of its fields and takes no other", () => {
		const schema = /^- A body with .*: `(z\..*)`\.$/m
			.exec(read("docs/agents.md"))?.[1]
			.replace("{ … }", "{ a: z.string(), b: z.number() }");
		const { stdout, stderr } = run(
			"-e",
			`const { z } = require("zod"); const S = ${schema};
			const bodies = [{}, { a: "x" }, { b: 1 }, { a: 1 }, { a: "x", c: 1 }];
			console.log(JSON.stringify(bodies.map((b) => S.safeParse(b).success)));`,
		);
		expect(stderr).toBe("");
		expect(JSON.parse(stdout)).toEqual([false, true, true, false, false]);
	});

	// Every request to the model carries it: what only some changes need goes
	// to docs/agents.md, which AGENTS.md names.
	it("is at most 6,000 characters, and names the file with the rest", () => {
		expect(read("AGENTS.md").length).toBeLessThanOrEqual(6_000);
		expect(read("AGENTS.md")).toContain("`docs/agents.md`");
	});

	it("has a guard that lets the right header through, and refuses none or a wrong one", () => {
		expect(run(TSC, "-p", "tsconfig.build.json").stdout).toBe("");

		const mine = "/api/notices/own/mine";
		const open = "/api/notices/own/open";
		const forbidden = expect.objectContaining({ errorCode: "EXP2006" });
		const anonymous = expect.objectContaining({ errorCode: "EXP2005" });
		expect(
			ask(
				[ADMIN, mine, undefined, "Ada"],
				[ADMIN, mine],
				[ADMIN, mine, undefined, "Bo"],
				["", mine, undefined, "Ada"],
				// `public: true` drops the application's guards, not this one.
				["", open],
				["", open, undefined, "Ada"],
				[MEMBER, open, undefined, "Bo"],
			),
		).toEqual([
			[200, { of: "Ada" }, null, null],
			[403, forbidden, null, "no-store"],
			[403, forbidden, null, "no-store"],
			[401, anonymous, "Bearer", "no-store"],
			[401, anonymous, "Bearer", "no-store"],
			[401, anonymous, "Bearer", "no-store"],
			[200, { open: true }, null, null],
		]);
	});

	it("names files of types that the package has", () => {
		const line =
			/^## Type files\n\n(.*)$/m.exec(read("docs/agents.md"))?.[1] ?? "";
		const [first, ...beside] = [...line.matchAll(/`([^`]+\.d\.ts)`/g)].map(
			(match) => match[1],
		);
		expect(first).toMatch(/^node_modules\/@expressots\/core\/lib\//);
		for (const name of [path.basename(first), ...beside])
			expect(
				fs.existsSync(path.join(dir, path.dirname(first), name)),
			).toBe(true);
	});

	it("passes check, with no warning", () => {
		const report = JSON.parse(run(CLI, "check", "--json").stdout);
		expect(report).toMatchObject({ ok: true, modules: 4 });
		expect(report.warnings ?? []).toEqual([]);
	});
});
