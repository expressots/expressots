/**
 * The example route in the v5 template's AGENTS.md is what a coding agent
 * copies: put into the template, it compiles, passes `check` and answers.
 */

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.setTimeout(90_000);

const PACKAGES = path.resolve(__dirname, "../../..");
const TEMPLATE = path.resolve(PACKAGES, "../templates/v5-preview");
const CLI = path.resolve(__dirname, "../../bin/cli.js");
const TSC = require.resolve("typescript/bin/tsc");
const BIN = path.resolve(__dirname, "../../node_modules/.bin");

const ADMIN = "a".repeat(32);
const MEMBER = "m".repeat(32);

/** Sends each request to the built application, and prints the answers. */
const ASK = `
const { app } = require("./dist/app.js");
const ask = async ([token, path, body]) => {
	const response = await app.handler(new Request("http://localhost" + path, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			...(token && { authorization: "Bearer " + token }),
		},
		body: JSON.stringify(body),
	}));
	return [response.status, await response.json()];
};
(async () => {
	const answers = [];
	for (const one of JSON.parse(process.argv[1])) answers.push(await ask(one));
	console.log("ANSWERS" + JSON.stringify(answers));
})();
`;

describe("the example in templates/v5-preview/AGENTS.md", () => {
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

	beforeAll(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-agents-"));
		for (const name of [
			"src",
			"package.json",
			"expressots.config.ts",
			"tsconfig.json",
			"tsconfig.build.json",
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
		for (const name of ["@types/node", "@types/jest"])
			link(path.join(PACKAGES, "cli/node_modules", name), name);

		const guide = fs
			.readFileSync(path.join(TEMPLATE, "AGENTS.md"), "utf8")
			.replace(/\r\n/g, "\n");
		const example = /```ts\n([^]*?)```/.exec(guide)?.[1] ?? "";
		const files = example.split(/^(?=\/\/ src\/)/m);
		expect(
			files.map((one) => /^\/\/ ([\w./-]+\.ts)/.exec(one)?.[1]),
		).toEqual([
			"src/notices/notice.controller.ts",
			"src/notices/notice.module.ts",
			"src/app.ts",
		]);

		const [controller, module, wiring] = files;
		fs.mkdirSync(path.join(dir, "src/notices"));
		fs.writeFileSync(
			path.join(dir, "src/notices/notice.controller.ts"),
			controller,
		);
		fs.writeFileSync(
			path.join(dir, "src/notices/notice.module.ts"),
			module,
		);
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

		const user = { name: "Grace", email: "grace@example.com" };
		const text = { text: "Hello" };
		const { stdout, stderr } = run(
			"-e",
			ASK,
			JSON.stringify([
				[ADMIN, "/api/users", user],
				[ADMIN, "/api/notices/1", text],
				[ADMIN, "/api/notices/1", { text: "", extra: true }],
				[ADMIN, "/api/notices/x", text],
				["", "/api/notices/1", text],
				[MEMBER, "/api/notices/1", text],
				[ADMIN, "/api/notices/2", text],
			]),
		);
		const answers = /^ANSWERS(.*)$/m.exec(stdout)?.[1];
		if (!answers) throw new Error(`No answers:\n${stdout}${stderr}`);
		expect(JSON.parse(answers)).toEqual([
			[201, expect.objectContaining({ id: 1 })],
			[200, { to: "Grace", from: "Ada", text: "Hello" }],
			[400, expect.objectContaining({ errorCode: "EXP3003" })],
			[400, expect.objectContaining({ errorCode: "EXP3003" })],
			[401, expect.objectContaining({ errorCode: "EXP2005" })],
			[403, expect.objectContaining({ errorCode: "EXP2006" })],
			[404, expect.objectContaining({ detail: "No such user" })],
		]);
	});

	it("passes check, with no warning", () => {
		const report = JSON.parse(run(CLI, "check", "--json").stdout);
		expect(report).toMatchObject({ ok: true, modules: 4 });
		expect(report.warnings ?? []).toEqual([]);
	});
});
