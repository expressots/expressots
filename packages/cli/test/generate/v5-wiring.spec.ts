import {
	addEntryToCreateModule,
	addModuleToCreateApp,
	relativeImport,
} from "../../src/utils/v5-wiring";

const IMPORT = `import { UserModule } from "./user/user.module";`;

describe("addModuleToCreateApp", () => {
	it("appends to an inline array and adds the import", () => {
		const source = [
			`import { createApp } from "@expressots/core/next";`,
			`import { AppModule } from "./app.module";`,
			``,
			`export const app = createApp([AppModule], { prefix: "/api" });`,
			``,
		].join("\n");
		const edit = addModuleToCreateApp(source, "UserModule", IMPORT);
		expect(edit.result).toBe("added");
		expect(edit.source).toContain("createApp([AppModule, UserModule], {");
		expect(edit.source).toContain(
			`import { AppModule } from "./app.module";\n${IMPORT}\n`,
		);
	});

	it("appends to a multi-line array on its own line", () => {
		const source = [
			`import { AppModule } from "./app.module";`,
			`export const app = createApp(`,
			`    [`,
			`        AppModule,`,
			`    ],`,
			`    {},`,
			`);`,
		].join("\n");
		const edit = addModuleToCreateApp(source, "UserModule", IMPORT);
		expect(edit.result).toBe("added");
		expect(edit.source).toContain(
			"        AppModule,\n        UserModule,\n    ],",
		);
	});

	it("appends after a controller listed beside modules, and to a lone one", () => {
		for (const [before, after] of [
			[
				"[AppModule, HealthController]",
				"[AppModule, HealthController, UserModule]",
			],
			["HealthController", "[HealthController, UserModule]"],
		]) {
			const source = `import { AppModule } from "./app.module";\nexport const app = createApp(${before}, { prefix: "/api" });\n`;
			const edit = addModuleToCreateApp(source, "UserModule", IMPORT);
			expect(edit.result).toBe("added");
			expect(edit.source).toContain(
				`createApp(${after}, { prefix: "/api" })`,
			);
		}
	});

	it("turns a lone module into an array", () => {
		const source = `import { AppModule } from "./app.module";\nexport const app = createApp(AppModule, { prefix: "/api" });\n`;
		const edit = addModuleToCreateApp(source, "UserModule", IMPORT);
		expect(edit.result).toBe("added");
		expect(edit.source).toContain(
			`createApp([AppModule, UserModule], { prefix: "/api" })`,
		);
	});

	it("turns a lone module with no options into an array", () => {
		const source = `import { AppModule } from "./app.module";\nexport const app = createApp(AppModule);\n`;
		const edit = addModuleToCreateApp(source, "UserModule", IMPORT);
		expect(edit.source).toContain(`createApp([AppModule, UserModule])`);
	});

	it("leaves a module that is already listed and imported", () => {
		const source = `${IMPORT}\nexport const app = createApp([UserModule]);\n`;
		const edit = addModuleToCreateApp(source, "UserModule", IMPORT);
		expect(edit).toEqual({ source, result: "present" });
	});

	it("reports a conflict when another module of that name is listed", () => {
		const source = `import { UserModule } from "./users/user.module";\nexport const app = createApp([UserModule]);\n`;
		const edit = addModuleToCreateApp(source, "UserModule", IMPORT);
		expect(edit).toEqual({ source, result: "conflict" });
	});

	it.each([
		["no createApp call", `export const app = build();\n`],
		["a spread argument", `export const app = createApp(...modules);\n`],
		[
			"a call as the argument",
			`export const app = createApp(modules(), {});\n`,
		],
		[
			"only a mention in a comment",
			`// createApp([AppModule])\nexport const x = 1;\n`,
		],
		["only a mention in a string", `const s = "createApp([A])";\n`],
		[
			"a method of the same name",
			`export const app = factory.createApp([A]);\n`,
		],
	])("does not touch %s", (_label, source) => {
		const edit = addModuleToCreateApp(source, "UserModule", IMPORT);
		expect(edit).toEqual({ source, result: "unreadable" });
	});

	it("skips a commented-out call and edits the real one", () => {
		const source = `// createApp([Old])\nexport const app = createApp([AppModule]);\n`;
		const edit = addModuleToCreateApp(source, "UserModule", IMPORT);
		expect(edit.source).toContain("// createApp([Old])");
		expect(edit.source).toContain("createApp([AppModule, UserModule])");
	});
});

describe("addEntryToCreateModule", () => {
	const line = `import { CreateController } from "./create/create.controller";`;

	it("adds a controller to the module's list", () => {
		const source = `import { createModule } from "@expressots/core/next";\n\nexport const UserModule = createModule([UserController]);\n`;
		const edit = addEntryToCreateModule(source, "CreateController", line);
		expect(edit.result).toBe("added");
		expect(edit.source).toContain(
			"createModule([UserController, CreateController])",
		);
		expect(edit.source).toContain(line);
	});

	it("keeps options passed after the list", () => {
		const source = `export const M = createModule([], { name: "Users" });\n`;
		const edit = addEntryToCreateModule(source, "CreateController", line);
		expect(edit.source).toContain(
			`createModule([CreateController], { name: "Users" })`,
		);
	});

	it("does not edit a module built from a variable", () => {
		const source = `export const M = createModule(entries);\n`;
		const edit = addEntryToCreateModule(source, "CreateController", line);
		expect(edit.result).toBe("unreadable");
	});
});

describe("relativeImport", () => {
	it.each([
		["src/app.ts", "src/user/user.module.ts", "./user/user.module"],
		[
			"src/user/user.module.ts",
			"src/user/create/create.controller.ts",
			"./create/create.controller",
		],
		["src/events/a.handler.ts", "src/users/a.event.ts", "../users/a.event"],
		["src\\app.ts", "src\\user\\user.module.ts", "./user/user.module"],
	])("from %s to %s", (from, to, expected) => {
		expect(relativeImport(from, to)).toBe(expected);
	});
});
