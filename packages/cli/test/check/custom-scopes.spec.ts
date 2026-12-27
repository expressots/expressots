/** Custom scopes (EXP4013) as `check` reads them from the source, without a start. */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import ts from "typescript";
import {
	controllersIn,
	customScopesIn,
	customScopeWarning,
} from "../../src/check/custom-scopes";

const V4 = `import { bind, CreateModule, Provider, provideInScope, ProviderManager, Scope, scope } from "@expressots/core";\n`;
const found = (code: string, controllers: Array<string> = []) =>
	customScopesIn(ts, "src/a.ts", V4 + code, new Set(controllers)).map(
		({ name, scope, line }) => `${name} ${scope} ${line}`,
	);

describe("customScopesIn", () => {
	it.each([
		["provideInScope", `@provideInScope(A, "tenant") class A {}`],
		["a constant", `const T = "tenant"; @provideInScope(A, T) class A {}`],
		["Provider", `@Provider({ scope: "tenant" }) class A {}`],
		["scope", `@scope("tenant") class A {}`],
		["a module", `CreateModule([A], "tenant");`],
		["a binding", `container.bind(A).toSelf().inScope("tenant");`],
		[
			"a binding to a class",
			`container.bind<I>("I").to(A).inScope("tenant");`,
		],
		["bind() of a container module", `bind(I).to(A).inScope("tenant");`],
		[
			"a provider manager",
			`new ProviderManager(container).register(A, "tenant");`,
		],
		[
			"one in a variable",
			`const m = new ProviderManager(c); m.register(I, A, "tenant");`,
		],
		[
			"one that is injected",
			`class M { constructor(private readonly own: ProviderManager) {} b() { this.own.register(A, "tenant"); } }`,
		],
		[
			"the application's",
			`class App { b() { this.Provider.register(A, "tenant"); } }`,
		],
	])("finds one given by %s", (_name, code) => {
		expect(found(code)).toEqual(["A tenant 2"]);
	});

	it.each([
		["Singleton", `@provideInScope(A, "Singleton") class A {}`],
		["Transient", `@Provider({ scope: "Transient" }) class A {}`],
		["Request", `CreateModule([A], "Request");`],
		["Scope", `CreateModule([A], Scope.Singleton);`],
		["no scope", `@Provider({ name: "a" }) class A {}`],
		["register() of another", `someOther.register("x", "tenant");`],
		["inScope() of another", `task.inScope("tenant");`],
		["inScope() after a call", `run(A).to(A).inScope("tenant");`],
		["a comment", `// @provideInScope(A, "tenant")`],
	])("finds none for %s", (_name, code) => {
		expect(found(code)).toEqual([]);
	});

	it("names a class once, and leaves a controller out", () => {
		expect(
			found(
				`@provideInScope(A, "tenant") class A {}\nCreateModule([A, Home], "tenant");`,
				["Home"],
			),
		).toEqual(["A tenant 2"]);
	});

	it("reads only files that use ExpressoTS", () => {
		expect(
			customScopesIn(ts, "a.ts", `bind(A).toSelf().inScope("tenant");`),
		).toEqual([]);
	});
});

it("controllersIn finds them by their decorator, not their name", () => {
	expect([
		...controllersIn([
			`@controller("/a") export class Home {}\nclass PriceController {}`,
			`@controller("/b")\n@Use(x())\nexport default class Other {}`,
		]),
	]).toEqual(["Home", "Other"]);
});

describe("customScopeWarning", () => {
	const made: Array<string> = [];
	afterAll(() => {
		for (const root of made)
			fs.rmSync(root, { recursive: true, force: true });
	});
	function warning(files: Record<string, string>) {
		const root = fs.realpathSync(
			fs.mkdtempSync(path.join(os.tmpdir(), "expressots-scopes-")),
		);
		made.push(root);
		for (const [name, text] of Object.entries({
			"tsconfig.json": `{ "compilerOptions": { "module": "commonjs", "baseUrl": ".", "paths": { "@/*": ["src/*"] } }, "include": ["src/**/*.ts"] }`,
			...files,
		})) {
			fs.mkdirSync(path.dirname(path.join(root, name)), {
				recursive: true,
			});
			fs.writeFileSync(path.join(root, name), text);
		}
		return customScopeWarning(root, "src", "main");
	}
	const CLASS = (name: string) =>
		`${V4}@provideInScope(${name}, "tenant") export class ${name} {}\n`;

	it("names each class, its place and the fix", () => {
		expect(
			warning({
				"src/main.ts": `import "./app";`,
				"src/app.ts": `export * from "@/a";\nexport { B } from "./b";`,
				"src/a.ts": CLASS("A"),
				"src/b.ts": CLASS("B"),
			}),
		).toMatchObject({
			code: "EXP4013",
			summary: expect.stringContaining("refuses to start with these"),
			fix: expect.stringContaining("@provideSingleton()"),
			controllers: [
				{ name: 'A (scope "tenant")', file: "src/a.ts", line: 2 },
				{ name: 'B (scope "tenant")', file: "src/b.ts", line: 2 },
			],
		});
	});

	it("says nothing of a file that the application does not load, or of a test", () => {
		expect(
			warning({
				"src/main.ts": "export {};",
				"src/unused.ts": CLASS("A"),
				"src/a.spec.ts": CLASS("B"),
			}),
		).toBeUndefined();
	});
});
