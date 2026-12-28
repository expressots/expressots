/** `--write`: all of it, or not a byte. */

import { spawn } from "node:child_process";
import { within } from "../../../../scripts/test-support/child-process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { Files, write } from "../../src/upgrade/write";
import { appWith, CLI, removeProjects, rules } from "./project";
import { build, cli, committed, git, tree } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(1_150_000);
afterAll(removeProjects);

const files = (code: Record<string, string> = {}, list = "Home") => ({
	"src/home.ts": `import { controller, Get } from "@expressots/adapter-express";
@controller("/") export class Home { @Get("/") a() { return { a: 1 }; } }
`,
	"src/app.ts": `import { AppExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import { ${list} } from "./home";
export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([CreateModule([${list}])]);
}
`,
	...code,
});

/** Run `--write`, which must leave every byte. */
function refused(root: string, ...args: Array<string>) {
	const before = tree(root);
	const result = cli(root, "--write", ...args);
	expect(tree(root)).toEqual(before);
	return result;
}

describe("before anything is written", () => {
	it("refuses while the application is blocked, with the findings and status 1", () => {
		const { status, json } = refused(committed({}, "preset"));
		expect(status).toBe(1);
		expect(json).toMatchObject({ ok: false, mode: "write", written: [] });
	});

	it("moves only the modules it is given", () => {
		const root = committed({}, "shop");
		const { status, json } = cli(root, "WelcomeModule", "--write");
		expect(status).toBe(0);
		expect(json.modules).toMatchObject([
			{ name: "WelcomeModule", status: "written" },
		]);
		expect(git(root, "status", "--porcelain")).toBe(
			[
				" M expressots.config.ts",
				" M src/app.ts",
				" M src/main.ts",
				" M src/welcome/welcome.controller.ts",
				" M src/welcome/welcome.module.ts",
				"?? src/env.ts",
				"",
			].join("\n"),
		);
	});

	it("refuses without git", () => {
		const root = committed(files());
		fs.renameSync(
			path.join(root, ".git"),
			path.join(root, "node_modules/.git"),
		);
		const { status, json } = cli(root, "--write");
		expect(status).toBe(2);
		expect(json.error?.message).toContain("not in git");
	});

	it.each<[string, (root: string) => void, string]>([
		[
			"changed",
			(root) =>
				fs.appendFileSync(path.join(root, "src/home.ts"), "// mine\n"),
			"src/home.ts",
		],
		[
			"staged",
			(root) => {
				fs.appendFileSync(path.join(root, "src/app.ts"), "// mine\n");
				git(root, "add", "-A");
			},
			"src/app.ts",
		],
		[
			"not tracked",
			(root) => git(root, "rm", "-q", "--cached", "src/home.ts"),
			"src/home.ts",
		],
		[
			"ignored",
			(root) => {
				fs.appendFileSync(
					path.join(root, ".gitignore"),
					"src/home.ts\n",
				);
				git(root, "rm", "-q", "--cached", "src/home.ts");
				git(root, "commit", "-qam", "x");
			},
			"src/home.ts",
		],
		[
			"changed where git was told not to look",
			(root) => {
				git(root, "update-index", "--assume-unchanged", "src/home.ts");
				fs.appendFileSync(path.join(root, "src/home.ts"), "// mine\n");
			},
			"src/home.ts",
		],
	])("refuses a file that is %s", (_name, change, file) => {
		const root = committed(files());
		change(root);
		const { status, json } = refused(root);
		expect(status).toBe(2);
		expect(json.error?.message).toContain(file);
		expect(json.error?.fix).toContain("Commit them");
	});

	it("leaves changes in files it does not touch alone", () => {
		const root = committed(files({ "notes.md": "one\n" }));
		fs.writeFileSync(path.join(root, "notes.md"), "mine\n");
		expect(cli(root, "--write").status).toBe(0);
		expect(fs.readFileSync(path.join(root, "notes.md"), "utf8")).toBe(
			"mine\n",
		);
	});

	it("refuses a file behind a link", () => {
		const root = committed(files());
		const outside = path.join(root, "node_modules/outside");
		fs.renameSync(path.join(root, "src"), outside);
		fs.symlinkSync(outside, path.join(root, "src"), "junction");
		const before = fs.readFileSync(path.join(outside, "home.ts"), "utf8");
		const { status } = cli(root, "--write");
		expect(status).not.toBe(0);
		expect(fs.readFileSync(path.join(outside, "home.ts"), "utf8")).toBe(
			before,
		);
		expect(fs.existsSync(path.join(outside, "env.ts"))).toBe(false);
	});
});

describe("the files", () => {
	const plan = [
		{ path: "new.ts", after: "new\n" },
		{ path: "a.ts", before: "a\n", after: "A\n" },
		{ path: "b.ts", before: "b\n", after: "B\n" },
	];
	const folder = (b = "b\n") => {
		const root = committed({ "a.ts": "\ufeffa\n", "b.ts": b });
		fs.chmodSync(path.join(root, "a.ts"), 0o755);
		return root;
	};
	const read = (root: string, name: string) =>
		fs.readFileSync(path.join(root, name), "utf8");

	it("keep their byte order mark and mode, and go back byte for byte", () => {
		const root = folder();
		const before = tree(root);
		const written = new Files(root, plan);
		written.write();
		expect([
			read(root, "a.ts"),
			read(root, "b.ts"),
			read(root, "new.ts"),
		]).toEqual(["\ufeffA\n", "B\n", "new\n"]);
		if (process.platform !== "win32")
			expect(fs.statSync(path.join(root, "a.ts")).mode & 0o777).toBe(
				0o755,
			);
		expect(written.restore()).toEqual([]);
		expect(tree(root)).toEqual(before);
	});

	it("change nothing when one is not what was read", () => {
		const root = folder("saved meanwhile\n");
		const before = tree(root);
		expect(() => new Files(root, plan).write()).toThrow(
			/b\.ts is not what upgrade read.*Every file is as it was/,
		);
		expect(tree(root)).toEqual(before);
	});

	it("go back when a write fails in the middle", () => {
		const root = folder();
		const before = tree(root);
		const written = new Files(root, [
			plan[1],
			// It is there by the time its turn comes.
			{ path: "b.ts", after: "B\n" },
		]);
		expect(() => written.write()).toThrow(/Every file is as it was/);
		expect(tree(root)).toEqual(before);
	});

	it("leave what someone saved after the write", () => {
		const root = folder();
		const written = new Files(root, plan);
		written.write();
		fs.writeFileSync(path.join(root, "b.ts"), "my work\n");
		expect(written.restore()).toEqual(["b.ts"]);
		expect(read(root, "b.ts")).toBe("my work\n");
		expect(read(root, "a.ts")).toBe("\ufeffa\n");
		expect(fs.existsSync(path.join(root, "new.ts"))).toBe(false);
	});
});

it("puts every file back when the result does not pass check", async () => {
	const root = committed(files());
	const before = tree(root);
	const app = "src/app.ts";
	await expect(
		write({
			root,
			files: [
				{ path: "src/env.ts", after: "export {};\n" },
				{
					path: app,
					before: fs.readFileSync(path.join(root, app), "utf8"),
					after: `import { controller, createApp, createModule, GET, inject } from "@expressots/core/next";
class Gone { constructor(readonly name: string) {} }
@controller("/") class Home { gone = inject(Gone as never); @GET("/") a() { return { a: 1 }; } }
export const app = createApp([createModule([Home])]);
`,
				},
			],
			v4: { sourceRoot: "src", entryPoint: "main", stays: false },
			app,
			env: "src/env.ts",
			needsMicro: true,
		}),
	).rejects.toThrow(
		/does not pass expressots check: EXP1\d+: .*Every file is as it was/s,
	);
	expect(tree(root)).toEqual(before);
});

it("puts every file back when only v4's half does not pass check", async () => {
	const root = committed(files());
	const before = tree(root);
	const read = (file: string) =>
		fs.readFileSync(path.join(root, file), "utf8");
	await expect(
		write({
			root,
			files: [
				{
					path: "src/home.ts",
					before: read("src/home.ts"),
					after: `import { controller, Get } from "@expressots/adapter-express";
import { inject } from "@expressots/core";
export class Gone {}
@controller("/") export class Home { @inject(Gone) gone: Gone; @Get("/") a() { return { a: 1 }; } }
`,
				},
				{
					path: "src/app.ts",
					before: read("src/app.ts"),
					after: `${read("src/app.ts")}
import { createApp } from "@expressots/core/next";
export const app = createApp([]);
`,
				},
			],
			v4: { sourceRoot: "src", entryPoint: "main", stays: true },
			app: "src/app.ts",
			needsMicro: true,
		}),
	).rejects.toThrow(
		/does not pass expressots check: EXP1001.*Every file is as it was/s,
	);
	expect(tree(root)).toEqual(before);
});

it("puts every file back when it is stopped during the check", async () => {
	const root = committed(files());
	const before = tree(root);
	const child = spawn(process.execPath, [CLI, "upgrade", "--write"], {
		cwd: root,
	});
	const ended = within(child, 90_000, once(child, "exit"));
	const env = path.join(root, "src/env.ts");
	while (
		!fs.existsSync(env) &&
		child.exitCode === null &&
		child.signalCode === null
	)
		await new Promise((resolve) => setTimeout(resolve, 10));
	child.kill("SIGINT");
	const [status] = await ended;
	// Windows ends a process at once, without telling it.
	if (process.platform === "win32") return;
	expect(status).toBe(130);
	expect(tree(root)).toEqual(before);
});

it("takes v4's class away once its list is empty, though v4 no longer starts", () => {
	const root = committed({
		"expressots.config.ts": `const config = { sourceRoot: "src", entryPoint: "main", preview: "v5" };
export default config;
`,
		"src/done.ts": `import { controller, createModule, GET } from "@expressots/core/next";
@controller("/done") export class Done { @GET("/") a() { return { a: 1 }; } }
export const DoneModule = createModule([Done]);
`,
		"src/app.ts": `${appWith("[]", {
			before: `import { createApp } from "@expressots/core/next";
import { DoneModule } from "./done";`,
		})}
export const app = createApp([DoneModule], { prefix: "/api" });
`,
		"src/main.ts": `import { serve } from "@expressots/micro/node";
import { App, app } from "./app";

async function main(): Promise<void> {
    const v4 = new App();
    await serve(app, { port: 3000, fallback: await v4.getRequestListener() });
}

void main();
`,
	});
	const { status, json } = cli(root, "--write");
	expect(json.error).toBeUndefined();
	expect(status).toBe(0);
	expect(json.written).toContain("src/app.ts");
	expect(
		fs.readFileSync(path.join(root, "src/app.ts"), "utf8"),
	).not.toContain("AppExpress");
});

it("checks the v5 application with the .env that main.ts loads", () => {
	const root = committed(
		files({
			"src/home.ts": `import { controller, Get } from "@expressots/adapter-express";
import { inject, provideSingleton } from "@expressots/core";
@provideSingleton(Key)
export class Key {
    readonly value: string;
    constructor() {
        if (!process.env.KEY) throw new Error("KEY is not set");
        this.value = process.env.KEY;
    }
}
@controller("/") export class Home {
    @inject(Key) private key: Key;
    @Get("/") a() { return { a: this.key.value.length }; }
}
`,
		}),
	);
	fs.writeFileSync(path.join(root, ".env"), "KEY=abc\n");
	const { status, json } = cli(root, "--write");
	expect(json.error).toBeUndefined();
	expect(status).toBe(0);
});

/** The benchmark's recovery tasks: a mistake must not be hidden by the upgrade. */
describe("a project with a mistake", () => {
	const service = (
		field: string,
		provide = "@provide(Users)",
	) => `import { controller, Get } from "@expressots/adapter-express";
import { inject, provide } from "@expressots/core";
${provide}
export class Users { all() { return ["ada"]; } }
@controller("/")
export class Home {
    ${field}
    @Get("/") list() { return { users: this.users.all() }; }
}
`;

	it("recover-unbound-dependency: check fails first, and nothing is written", () => {
		const root = committed(
			files({
				"src/home.ts": service(
					"constructor(@inject(Users) private readonly users: Users) {}",
					"",
				),
			}),
		);
		const { status, json } = refused(root);
		expect(status).toBe(2);
		expect(json.error?.message).toMatch(
			/check fails before the upgrade: EXP1001/,
		);
	});

	it("recover-missing-inject: the same, and the dry run shows inject()", () => {
		const root = committed(
			files({
				"src/home.ts": service(
					"constructor(private readonly users: Users) {}",
				),
			}),
		);
		expect(JSON.stringify(cli(root).json.changes)).toContain(
			"private readonly users = inject(Users);",
		);
		const { status, json } = refused(root);
		expect(status).toBe(2);
		expect(json.error?.message).toMatch(
			/check fails before the upgrade: EXP100[12]/,
		);
	});

	const body = (
		parameter: string,
	) => `import { body, controller, Post, validatedBody } from "@expressots/adapter-express";
import { z } from "zod";
export const Note = z.object({ text: z.string() });
@controller("/")
export class Home {
    @Post("/") add(${parameter}) { return { text: note.text }; }
}
`;

	it("recover-body-not-parsed: goes away, and says so", () => {
		const root = committed(
			files({
				"src/home.ts": body(
					"@validatedBody(Note) note: z.infer<typeof Note>",
				),
			}),
		);
		const { status, json } = cli(root, "--write");
		expect(status).toBe(0);
		expect(rules(json.findings)).toContain("changed body-parsing");
		expect(build(root)).toEqual([]);
	});

	it("recover-validation-skipped: unvalidated-body", () => {
		const { status, json } = refused(
			committed(
				files({
					"src/home.ts": body("@body() note: { text: string }"),
				}),
			),
		);
		expect(status).toBe(1);
		expect(rules(json.findings)).toContain("blocked unvalidated-body");
	});

	it("recover-controller-not-served: unlisted-controller", () => {
		const { status, json } = refused(
			committed(
				files({
					"src/lost.ts": `import { controller, Get } from "@expressots/adapter-express";
@controller("/lost") export class Lost { @Get("/") a() { return { a: 1 }; } }
`,
				}),
			),
		);
		expect(status).toBe(1);
		expect(rules(json.findings)).toContain("blocked unlisted-controller");
	});
});
