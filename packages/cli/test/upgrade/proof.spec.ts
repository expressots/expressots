/** The proof: a module is ready only if what it becomes compiles. */

import { formatReport } from "../../src/upgrade/report";
import { upgrade } from "../../src/upgrade/upgrade";
import {
	appWith,
	contents,
	project,
	removeProjects,
	rules,
	run,
} from "./project";

jest.setTimeout(60_000);
afterAll(removeProjects);

const imports = (...names: Array<string>): string =>
	names
		.map(
			(name) =>
				`import { ${name}Module } from "./${name.toLowerCase()}.module";`,
		)
		.join("\n");

/** A module with one service that injects `Users`. */
const service = (name: string, body: string, list = name) =>
	`import { CreateModule, inject, optional, provideSingleton } from "@expressots/core";
import { Users } from "./users";

@provideSingleton(${name})
export class ${name} {
${body}
}

export const ${name}Module = CreateModule([${list}]);
`;

const USERS = `import { provideSingleton } from "@expressots/core";

@provideSingleton(Users)
export class Users { all(): Array<string> { return []; } }
`;

describe("a rewrite that does not compile", () => {
	const root = project({
		"src/app.ts": appWith("[OneModule, TwoModule, ThreeModule]", {
			before: imports("One", "Two", "Three"),
		}),
		"src/users.ts": USERS,
		// v4 does not check what a decorator injects; `inject()` does.
		"src/one.module.ts": service(
			"One",
			`    @inject(Users)
    private users: { count(): number };

    run() { return this.users.count(); }`,
		),
		"src/two.module.ts": service(
			"Two",
			"    @inject(Users) private users: Users;\n    run() { return this.users.all(); }",
		),
		"src/three.module.ts": `import { CreateModule, provideSingleton } from "@expressots/core";

@provideSingleton(Three)
export class Three {}

export const ThreeModule = CreateModule([Three]);
`,
	});
	const before = contents(root);
	const { ok, modules, findings, changes } = run(root);

	it("blocks its module at the v4 line, with the compiler's words", () => {
		expect(ok).toBe(false);
		expect(findings[0]).toEqual({
			level: "blocked",
			rule: "type-error",
			module: "OneModule",
			file: "src/one.module.ts",
			line: 7,
			message: expect.stringMatching(
				/^Rewritten, this does not compile: TS2741: Property 'count' is missing in type 'Users'.* In: private users: \{ count\(\): number \} = inject\(Users\);$/,
			),
			fix: expect.stringContaining("Change the v4 code"),
		});
	});

	it("holds back what shares a class with it, and nothing else", () => {
		expect(rules(findings)).toEqual([
			"blocked type-error",
			"blocked shared-class",
			"changed mixed-state",
		]);
		expect(modules.map(({ status }) => status)).toEqual([
			"blocked",
			"blocked",
			"ready",
		]);
		// No file is half done: one of a blocked module is not there at all.
		expect(
			changes
				.map(({ file }) => file)
				.filter((file) => /module/.test(file)),
		).toEqual(["src/three.module.ts"]);
	});

	it("writes nothing", () => expect(contents(root)).toEqual(before));
});

it("blocks a module whose class a test makes by hand", () => {
	const { findings } = run(
		project({
			"src/app.ts": appWith("[OneModule]", { before: imports("One") }),
			"src/users.ts": USERS,
			"src/one.module.ts": service(
				"One",
				"    constructor(@inject(Users) private readonly users: Users) {}\n    run() { return this.users.all(); }",
			),
			"test/one.check.ts": `import { One } from "../src/one.module";
import { Users } from "../src/users";
export const one = new One(new Users());
`,
		}),
	);
	expect(findings).toMatchObject([
		{
			level: "blocked",
			rule: "type-error",
			module: "OneModule",
			file: "test/one.check.ts",
			line: 3,
			message: expect.stringMatching(
				/^With OneModule rewritten, this no longer compiles: TS2554: /,
			),
			fix: expect.stringContaining("running application"),
		},
	]);
});

it("says that a query value may be missing", () => {
	const { findings } = run(
		project({
			"src/app.ts": appWith("[CreateModule([Search])]", {
				before: `import { Search } from "./search";`,
			}),
			"src/search.ts": `import { controller, Get, query } from "@expressots/adapter-express";
import { z } from "zod";

export const Term = z.string();

@controller("/search")
export class Search {
    @Get("/")
    find(@query("q") q: string) {
        return { q: q.trim() };
    }
}
`,
		}),
	);
	expect(findings[0]).toMatchObject({
		level: "blocked",
		rule: "type-error",
		line: 10,
		message: expect.stringContaining("'q' is possibly 'undefined'"),
		fix: expect.stringContaining('@query("page") page = "1"'),
	});
});

it("does not blame a module for an error v4's code has", () => {
	const { ok, changes } = run(
		project({
			"src/app.ts": appWith("[OneModule]", { before: imports("One") }),
			"src/users.ts": USERS,
			"src/one.module.ts": service(
				"One",
				'    @inject(Users) private users: Users;\n    readonly n: number = "one";\n    run() { return this.users.all(); }',
			),
		}),
	);
	expect(ok).toBe(true);
	expect(changes.map(({ file }) => file)).toContain("src/one.module.ts");
});

it("checks with the project's own settings", () => {
	const files = {
		"src/app.ts": appWith("[OneModule]", { before: imports("One") }),
		"src/users.ts": USERS,
		"src/one.module.ts": service(
			"One",
			"    constructor(@inject(Users) @optional() private readonly users: Users) {}\n    run() { return this.users.all(); }",
		),
	};
	// `inject(…, { optional: true })` can give undefined, which only a
	// strict project is told.
	expect(rules(run(project(files)).findings)).toEqual(["blocked type-error"]);
	const loose = {
		compilerOptions: {
			target: "ES2021",
			module: "commonjs",
			moduleResolution: "node",
			esModuleInterop: true,
			experimentalDecorators: true,
			emitDecoratorMetadata: true,
			skipLibCheck: true,
			types: [],
		},
		include: ["src/**/*.ts"],
	};
	expect(
		run(project({ ...files, "tsconfig.json": JSON.stringify(loose) })).ok,
	).toBe(true);
});

it("refuses what it cannot write whole", () => {
	const { findings, changes } = run(
		project({
			"src/app.ts": appWith("[OneModule, TwoModule]", {
				before: imports("One", "Two"),
			}),
			"src/users.ts": USERS,
			"src/one.module.ts": service(
				"One",
				"    constructor(@inject(Users) readonly users: Users = new Users()) {}",
			),
			// A file with a class that stays needs `provideSingleton` twice.
			"src/two.module.ts": `import { CreateModule, provideSingleton } from "@expressots/core";

@provideSingleton(Two)
export class Two {}

@provideSingleton(Unused)
export class Unused {}

export const TwoModule = CreateModule([Two]);
`,
		}),
	);
	expect(findings).toMatchObject([
		{
			rule: "unknown-code",
			module: "OneModule",
			message: expect.stringContaining("has a default value"),
		},
		{
			rule: "shared-class",
			module: "TwoModule",
			line: 6,
			message: expect.stringContaining(
				"no module lists or injects Unused",
			),
		},
	]);
	expect(changes).toEqual([]);
});

it("follows lists of modules, and moves them when all of theirs do", () => {
	const plain = (
		name: string,
	) => `import { CreateModule } from "@expressots/core";
export class ${name} {}
export const ${name}Module = CreateModule([${name}]);
`;
	const files = {
		"src/app.ts": appWith("MODULES", {
			before: `import { MODULES } from "./modules";`,
		}),
		"src/modules.ts": `import { combineModules, type ContainerModule } from "@expressots/core";
${imports("One", "Two", "Three")}
const PAIR: Array<ContainerModule> = [OneModule, TwoModule];
export const MODULES = [combineModules(...PAIR), ThreeModule];
`,
		"src/one.module.ts": plain("One"),
		"src/two.module.ts": plain("Two"),
		"src/three.module.ts": plain("Three"),
	};
	const root = project(files);
	const { ok, changes } = run(root);
	expect(ok).toBe(true);
	expect(
		changes.find(({ file }) => file === "src/modules.ts")?.edits,
	).toEqual([
		{
			line: 1,
			old: `import { combineModules, type ContainerModule } from "@expressots/core";`,
			new: `import { combineModules, type ModuleRecord } from "@expressots/core/next";`,
		},
		{
			line: 5,
			old: "const PAIR: Array<ContainerModule> = [OneModule, TwoModule];",
			new: "const PAIR: Array<ModuleRecord> = [OneModule, TwoModule];",
		},
	]);
	// One that moves alone leaves the lists it is in, and the rest stay.
	const one = run(root, { modules: ["OneModule"] });
	expect(rules(one.findings)).toEqual(["changed mixed-state"]);
	const edited = (name: string) =>
		one.changes
			.find(({ file }) => file === name)
			?.edits.map((edit) => edit.new);
	expect(edited("src/modules.ts")).toContain(
		"const PAIR: Array<ContainerModule> = [TwoModule];",
	);
	expect(edited("src/app.ts")).toEqual(
		expect.arrayContaining([
			expect.stringContaining("createApp([OneModule], {"),
		]),
	);
});

it("keeps CRLF, tabs and single quotes", () => {
	const text = `import { inject, provideSingleton } from '@expressots/core'
import { Users } from './users'

@provideSingleton(One)
export class One {
	constructor(
		@inject(Users) private readonly users: Users,
	) {}

	run() { return this.users.all() }
}
`.replace(/\n/g, "\r\n");
	const root = project({
		"src/app.ts": appWith("[CreateModule([One])]", {
			before: `import { One } from "./one";`,
		}),
		"src/users.ts": USERS,
		"src/one.ts": text,
	});
	const { changes } = run(root);
	expect(changes.find(({ file }) => file === "src/one.ts")?.edits).toEqual([
		{
			line: 1,
			old: "import { inject, provideSingleton } from '@expressots/core'",
			new: "import { inject, provideSingleton } from '@expressots/core/next'",
		},
		{
			line: 4,
			old: "@provideSingleton(One)",
			new: "@provideSingleton()",
		},
		{
			line: 6,
			old: "\tconstructor(\r\n\t\t@inject(Users) private readonly users: Users,\r\n\t) {}",
			new: "\tprivate readonly users = inject(Users)",
		},
	]);
});

it("prints a diff of each file", () => {
	const root = project({
		"src/app.ts": appWith("[UserModule]", {
			before: `import { UserModule } from "./user.module";`,
		}),
		"src/users.ts": USERS,
		"src/user.module.ts": `import { ContainerModule, CreateModule } from "@expressots/core";
import { UserController } from "./user.controller";

export const UserModule: ContainerModule = CreateModule([UserController]);
`,
		"src/user.controller.ts": `import { controller, Get } from "@expressots/adapter-express";
import { inject } from "@expressots/core";
import { Users } from "./users";

@controller("/users")
export class UserController {
    @inject(Users) private users: Users;

    @Get("/")
    list() {
        return this.users.all();
    }
}
`,
	});
	const report = upgrade({ cwd: root, modules: [], without: [] });
	expect(report.json.modules).toEqual([
		{
			name: "UserModule",
			status: "ready",
			files: [
				"src/user.controller.ts",
				"src/user.module.ts",
				"src/users.ts",
			],
		},
	]);
	// The test's own paths are in its tsconfig.json.
	report.diffs = report.diffs.filter(
		([, to]) => to !== "+++ b/tsconfig.json",
	);
	expect(formatReport(report).join("\n")).toMatchSnapshot();
});
