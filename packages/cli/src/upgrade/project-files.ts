/**
 * The files beside the sources: package.json, tsconfig.json and
 * expressots.config.ts. Edits of their text, as everywhere here, so their
 * comments and their order stay.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import type TS from "typescript";
import { RANGE_5 } from "../utils/version";
import type { FileEdits } from "./edits";
import { join, relative } from "./paths";
import { installed, majorOf, type Project, readTsconfig } from "./project";
import type { TypeScript } from "./typescript";

export const ADAPTER = "@expressots/adapter-express";
export const CORE = "@expressots/core";
/** v5's names where the name `@expressots/core` is v4's API, and where it is v5's. */
export const V5_BESIDE_V4 = `${CORE}/next`;
export const V5_ALONE = CORE;
const COMPAT = "@expressots/compat";
/** The packages that have one version with core. */
const WITH_CORE =
	/^@expressots\/(core|adapter-express|shared|micro|auth|cli|studio|studio-agent)$/;
/** What core 5 has under `/testing`; the rest of 4.6's is only in compat. */
export const TESTING_5 = new Set([
	"createTestApp",
	"isV5App",
	"startTestApp",
	"createFluentRequest",
	"request",
	"CreateTestAppOptions",
	"FluentRequest",
	"FluentRequestBuilder",
	"FluentResponse",
	"HttpMethod",
	"MockProviderConfig",
	"TestAppResult",
	"TimeAssertion",
]);
/** Whether a test reads what only compat's `createTestApp()` returns, as its container and port. */
export function readsCompatResult(p: Project, file: TS.SourceFile): boolean {
	const { ts, checker } = p;
	let found = false;
	p.walk(file, (node) => {
		if (found) return false;
		const [from, name] = ts.isPropertyAccessExpression(node)
			? [node.expression, node.name.text]
			: ts.isBindingElement(node)
				? [node.parent, (node.propertyName ?? node.name).getText()]
				: [];
		if (!from || !name) return;
		const type = checker.getTypeAtLocation(from).symbol?.name;
		found =
			(type === "TestAppResult" &&
				!/^(request|app|baseUrl|cleanup)$/.test(name)) ||
			(type === "ITestApp" && !/^(get|isBound|close)$/.test(name));
	});
	return found;
}
/** What `@expressots/core` has under the same name and meaning in compat and in 5. */
const IN_BOTH = new Set(["AppError", "StatusCode"]);
/** Options of `createTestApp()` that only compat's takes. */
const TESTING_4 = /^(skipModules|enableLogging|autoCleanup|shutdown|port)$/;
/** What v4 needed, and the package whose import says that the project still does. */
const V4_PACKAGES: Readonly<Record<string, string>> = {
	[ADAPTER]: ADAPTER,
	"@expressots/shared": "@expressots/shared",
	express: "express",
	"@types/express": "express",
};
/** A package named to a function that loads it, or stands in for it. */
const LOADED =
	/\b(?:mock|doMock|unmock|requireActual|requireMock|resolve)\(\s*["'`]([^"'`]+)["'`]/g;
/** `Express.Multer.File`, which `@types/express` declares for every file. */
const EXPRESS_TYPE = /\bExpress\.[A-Z]/;
/** Where package managers pin versions, by the path in package.json. */
const PINS = [["overrides"], ["resolutions"], ["pnpm", "overrides"]];
const LEGACY = ["experimentalDecorators", "emitDecoratorMetadata"];
const SKIPPED = new Set(["node_modules", "dist", "coverage"]);

type Edited = Map<TS.SourceFile, FileEdits>;

/** A package only v4 needed that package.json goes on naming. */
export interface Kept {
	name: string;
	/** Where the project uses it: the first place in each file. */
	uses: Array<{ file: string; line: number; isAppError?: boolean }>;
	/** Nothing does: the setting that names it, as `overrides`. */
	list?: string;
}

/**
 * A range that allows 5: the same where it does already or is a tag. None for
 * what is no range, as `file:`, `workspace:` or `$name`.
 */
function range5(text: string): string | undefined {
	const range = text.replace(/^npm:@expressots\/(?:compat|core)@/, "");
	if (/^[$]|:|\//.test(range) || !range) return undefined;
	return majorOf(range) < 5 ? RANGE_5 : range;
}

export class ProjectFiles {
	private readonly ts: TypeScript;
	/** Whether nothing of v4 is left, as {@link manifest} last found it. */
	isPure = false;

	constructor(private readonly p: Project) {
		this.ts = p.ts;
	}

	/** Whether package.json still names v4's adapter. */
	get hasAdapter(): boolean {
		return this.dependencies().some(({ name }) => name === ADAPTER);
	}

	/**
	 * Add `@expressots/micro` at core's version, and take out what nothing
	 * imports any more, unless v4 stays: its adapter needs Express's types.
	 * `texts` is what files become, by name. Gives what stays, and why.
	 */
	manifest(
		texts: ReadonlyMap<string, string>,
		edited: Edited,
		v4Stays = false,
	): Array<Kept> {
		const { p } = this;
		const file = this.json("package.json");
		if (!file) return [];
		const edits = p.edit(file);
		const all = this.dependencies(file);
		const used = this.stillUsed(texts);
		this.isPure = !v4Stays && !used.has(ADAPTER) && !used.has(CORE);
		const isGone = ({ name }: { name: string }): boolean =>
			!v4Stays && name in V4_PACKAGES && !used.has(name);
		const core = all.find(({ name }) => name === CORE);
		const adds =
			core && !all.some(({ name }) => name === "@expressots/micro")
				? core
				: undefined;
		// Whether what is added after core ends the list, once the rest goes.
		const isLast =
			adds !== undefined &&
			all
				.filter(({ list }) => list === adds.list)
				.slice(all.indexOf(adds) + 1)
				.every(isGone);
		if (adds) {
			this.add(
				edits,
				adds.list,
				adds.property,
				`"@expressots/micro": ${JSON.stringify(this.microVersion(file, adds.property))}`,
				isLast,
			);
		}
		const root = this.root(file)!;
		const pins = PINS.map((path) => ({
			path,
			list: this.pinned(root, path),
		}));
		for (const one of [
			...all.filter((one) => !isGone(one)),
			...pins.flatMap(({ list }) =>
				list
					? this.properties(list).map((property) => ({
							name: this.key(property),
							property,
						}))
					: [],
			),
		])
			this.toVersion5(edits, one.name, one.property);
		for (const list of new Set(all.map((one) => one.list)))
			this.remove(
				edits,
				list,
				all
					.filter((one) => one.list === list && isGone(one))
					.map(({ property }) => property),
				isLast && list === adds?.list,
			);
		if (!edits.isEmpty) edited.set(file, edits);
		if (v4Stays) return [];
		return [
			...all.flatMap(({ name }) => {
				const uses = used.get(name);
				return uses ? [{ name, uses }] : [];
			}),
			...pins.flatMap(({ path, list }) => {
				if (!list) return [];
				return this.properties(list)
					.map((one) => this.key(one))
					.filter((name) => name in V4_PACKAGES && !used.has(name))
					.map((name) => ({
						name,
						uses: [],
						list: path.join("."),
					}));
			}),
		];
	}

	private pinned(
		root: TS.ObjectLiteralExpression,
		path: ReadonlyArray<string>,
	): TS.ObjectLiteralExpression | undefined {
		let list: TS.Expression | undefined = root;
		for (const key of path)
			list =
				list && this.ts.isObjectLiteralExpression(list)
					? this.value(list, key)
					: undefined;
		return list && this.ts.isObjectLiteralExpression(list)
			? list
			: undefined;
	}

	/**
	 * A package of ExpressoTS at 5. Core is compat under core's name while
	 * something of v4 is left, and itself once nothing is.
	 */
	private toVersion5(
		edits: FileEdits,
		name: string,
		{ initializer }: TS.PropertyAssignment,
	): void {
		if (!WITH_CORE.test(name) || !this.ts.isStringLiteral(initializer))
			return;
		const { text } = initializer;
		const range = range5(text);
		let next = range ?? text;
		if (name === CORE) {
			const wanted = this.isPure ? "core" : "compat";
			if (range === undefined) next = this.tarball(text, wanted) ?? text;
			else if (!this.isPure) next = `npm:${COMPAT}@${range}`;
		}
		if (next !== text)
			edits.replace(
				initializer.getStart(edits.file),
				initializer.end,
				JSON.stringify(next),
			);
	}

	/** The tarball of another package beside core's, as `file:` names it. */
	private tarball(version: string, name: string): string | undefined {
		const [, protocol, path] =
			/^(file|link|portal):(.*)$/.exec(version) ?? [];
		if (!protocol) return undefined;
		const at = path.search(/[^/\\]*[/\\]?$/);
		const folder = path.slice(0, at);
		const last = path.slice(at);
		if (/^(core|compat)[/\\]?$/.test(last))
			return `${protocol}:${folder}${last.replace(/^(core|compat)/, name)}`;
		// The name of a tarball has a hash of its own.
		const [, start, isLinked] =
			/^(.*)(?:core|compat)-.*?(-linked-\w+)?\.(?:tgz|tar\.gz)$/.exec(
				last,
			) ?? [];
		if (start === undefined) return undefined;
		const from = isAbsolute(folder) ? folder : join(this.p.root, folder);
		const beside = (existsSync(from) ? readdirSync(from) : [])
			.filter(
				(one) =>
					one.startsWith(`${start}${name}-`) &&
					/\.(tgz|tar\.gz)$/.test(one) &&
					one.includes("-linked-") === Boolean(isLinked),
			)
			.sort();
		return beside.length > 0
			? `${protocol}:${folder}${beside[beside.length - 1]}`
			: undefined;
	}

	/** The version of `@expressots/micro` that goes with core's, as package.json says that. */
	private microVersion(
		file: TS.JsonSourceFile,
		core: TS.PropertyAssignment,
	): string {
		const { ts, p } = this;
		const { initializer } = core;
		const version = ts.isStringLiteral(initializer) ? initializer.text : "";
		const range = range5(version);
		if (range !== undefined) return range;
		if (!/^(file|link|portal):/.test(version)) return version;
		// npm refuses a version that is not the one its overrides name.
		const root = this.root(file)!;
		for (const key of ["overrides", "resolutions"]) {
			const pins = this.value(root, key);
			const pin =
				pins &&
				ts.isObjectLiteralExpression(pins) &&
				this.value(pins, "@expressots/micro");
			if (pin && ts.isStringLiteral(pin)) return pin.text;
		}
		// Beside core: a folder, or a tarball.
		const beside = this.tarball(version, "micro");
		if (beside) return beside;
		return installed(p.root, "@expressots/core")?.version ?? "latest";
	}

	/** Where the project's test runner is set up, and what it runs before each test file. */
	jest(): {
		file: string;
		isJson: boolean;
		/** Jest's config as code: what it sets, every test finds, in a worker too. */
		code?: string;
		/** The setting that lists setup files, if there is one. */
		setting?: string;
		/** Those of its files that are the project's own. */
		setup: Array<{ file: string; text: string }>;
		/** A file of the project, as `setupFiles` names it. */
		path: (file: string) => string;
	} {
		const { ts } = this;
		const { root } = this.p;
		const own = readdirSync(root).find((name) =>
			/^(jest|vitest)\.config\.\w+$/.test(name),
		);
		const file = own ?? "package.json";
		let text = own ? readFileSync(join(root, own), "utf8") : "";
		if (!own) {
			const manifest = this.json("package.json");
			const top = manifest && this.root(manifest);
			text = (top && this.value(top, "jest"))?.getText(manifest) ?? "";
		}
		const isJson = !own || file.endsWith(".json");
		const folder =
			/\brootDir["']?\s*:\s*["'`]([^"'`]+)["'`]/.exec(text)?.[1] ?? ".";
		const base = isAbsolute(folder) ? folder : join(root, folder);

		const listed = new Map<string, Array<string>>();
		this.p.walk(
			ts.createSourceFile(
				"config.ts",
				isJson ? `(${text})` : text,
				ts.ScriptTarget.Latest,
				true,
			),
			(node) => {
				if (!ts.isPropertyAssignment(node)) return;
				const name = this.key(node);
				if (!/^setupFiles(AfterEnv)?$/.test(name)) return;
				const found = listed.get(name) ?? [];
				const read = (one: TS.Node): void => {
					if (ts.isStringLiteralLike(one)) found.push(one.text);
					ts.forEachChild(one, read);
				};
				read(node.initializer);
				listed.set(name, found);
			},
		);
		// Both run before a test imports app.ts. What one adds goes in the first.
		const settings = [...listed.keys()].sort();
		const setup = settings.flatMap((setting) =>
			listed.get(setting)!.flatMap((name) => {
				const plain = name.replace(/^<rootDir>[/\\]?/, "");
				const from = isAbsolute(plain) ? plain : join(base, plain);
				const at = ["", ".ts", ".js", ".mts", ".cts", ".mjs", ".cjs"]
					.map((ending) => from + ending)
					.find((one) => /\.\w+$/.test(one) && existsSync(one));
				// A package, as reflect-metadata, is not the project's to change.
				return at && !at.includes("/node_modules/")
					? [
							{
								file: relative(root, at),
								text: readFileSync(at, "utf8"),
							},
						]
					: [];
			}),
		);
		return {
			file: own ?? "jest in package.json",
			isJson,
			...(!isJson && file.startsWith("jest") && { code: text }),
			...(settings.length > 0 && { setting: settings[0] }),
			setup,
			path: (name) =>
				file.startsWith("vitest")
					? `./${name}`
					: `<rootDir>/${relative(base, join(root, name))}`,
		};
	}

	/**
	 * tsconfig.json without v4's decorator settings, and the settings the
	 * project then has. Nothing where another file sets them.
	 */
	standardDecorators():
		| { file: TS.SourceFile; edits: FileEdits; options: TS.CompilerOptions }
		| undefined {
		const { p, ts } = this;
		const file = this.json("tsconfig.json");
		const root = file && this.root(file);
		const settings = root && this.value(root, "compilerOptions");
		if (!settings || !ts.isObjectLiteralExpression(settings))
			return undefined;
		const legacy = this.properties(settings).filter((one) =>
			LEGACY.includes(this.key(one)),
		);
		if (legacy.length === 0) return undefined;
		const edits = p.edit(file);
		this.remove(edits, settings, legacy);
		const after = edits.apply();
		const { options } = readTsconfig(ts, p.root, {
			...ts.sys,
			readFile: (name: string) =>
				name === file.fileName ? after : ts.sys.readFile(name),
		});
		return options.experimentalDecorators
			? undefined
			: { file, edits, options };
	}

	/** `preview: "v5"` in expressots.config.ts. False where its object is not found. */
	config(edited: Edited): boolean {
		const { p, ts } = this;
		if (p.isPreview) return true;
		const name = join(p.root, "expressots.config.ts");
		const file =
			p.files.find((one) => one.fileName === name) ??
			ts.createSourceFile(
				name,
				readFileSync(name, "utf8"),
				ts.ScriptTarget.Latest,
				true,
			);
		let config: TS.ObjectLiteralExpression | undefined;
		p.walk(file, (node) => {
			if (
				!config &&
				ts.isObjectLiteralExpression(node) &&
				(this.value(node, "sourceRoot") ??
					this.value(node, "entryPoint"))
			)
				config = node;
		});
		if (!config) return false;
		const edits = p.edit(file);
		const { properties } = config;
		this.add(
			edits,
			config,
			properties[properties.length - 1],
			`preview: ${edits.quote}v5${edits.quote}`,
		);
		edited.set(file, edits);
		return true;
	}

	/** Whether package.json has a script. */
	hasScript(name: string): boolean {
		const file = this.json("package.json");
		const root = file && this.root(file);
		const scripts = root && this.value(root, "scripts");
		return (
			scripts !== undefined &&
			this.ts.isObjectLiteralExpression(scripts) &&
			this.value(scripts, name) !== undefined
		);
	}

	// ── What still needs v4's packages ─────────────────────────────────

	/** The uses of each, one for a file, in every code file, tools' own configuration included. */
	private stillUsed(
		texts: ReadonlyMap<string, string>,
	): Map<string, Kept["uses"]> {
		const { ts } = this;
		const used = new Map<string, Kept["uses"]>();
		const read = (file: string, text: string): void => {
			// Most files name neither, and need no closer look.
			if (!/express/i.test(text)) return;
			const { importedFiles, typeReferenceDirectives } =
				ts.preProcessFile(text, true, true);
			const named = [
				...importedFiles.map(({ fileName, pos }) => [fileName, pos]),
				...typeReferenceDirectives.map(({ fileName, pos }) => [
					fileName,
					pos,
				]),
				...[...text.matchAll(LOADED)].map(({ 1: name, index }) => [
					name,
					index,
				]),
			] as Array<[string, number]>;
			const add = (
				name: string,
				position: number,
				isAppError = false,
			): void => {
				const uses = used.get(name) ?? [];
				if (uses.some((one) => one.file === file)) return;
				const line = text.slice(0, position).split("\n").length;
				used.set(name, [
					...uses,
					{ file, line, ...(isAppError ? { isAppError } : {}) },
				]);
			};
			for (const [name, needs] of Object.entries(V4_PACKAGES))
				for (const [module, position] of named)
					if (module === needs || module.startsWith(`${needs}/`))
						add(name, position);
			const type = text.search(EXPRESS_TYPE);
			if (type >= 0) add("@types/express", type);
			for (const [module, position] of named)
				if (
					!this.p.isCore5 &&
					((module === CORE && this.takesV4(file, text)) ||
						/^@expressots\/core\/(di|render|path-resolver)$/.test(
							module,
						) ||
						(module === `${CORE}/testing` &&
							this.onlyInCompat(file, text)))
				)
					add(CORE, position);
				else if (!this.p.isCore5 && module === CORE) {
					const at = this.appErrorOf4(file, text);
					if (at !== undefined) add(CORE, at, true);
				}
		};
		for (const file of this.codeFiles())
			read(file, texts.get(file) ?? readFileSync(file, "utf8"));
		return used;
	}

	/**
	 * Whether a file takes more from `@expressots/core` than what core 5 has
	 * there too: a module moved while others stayed keeps that import.
	 */
	private takesV4(file: string, text: string): boolean {
		const { ts } = this;
		const { statements } = ts.createSourceFile(
			file,
			text,
			ts.ScriptTarget.Latest,
			true,
		);
		const imports = statements.filter(
			(one): one is TS.ImportDeclaration =>
				ts.isImportDeclaration(one) &&
				ts.isStringLiteral(one.moduleSpecifier) &&
				one.moduleSpecifier.text === CORE,
		);
		const named = text.split(new RegExp(`["'\`]${CORE}["'\`]`)).length - 1;
		return (
			// A require(), a mock or a re-export is not looked into.
			imports.length !== named ||
			imports.some(({ importClause }) => {
				const names = importClause?.namedBindings;
				return !(
					names &&
					!importClause.name &&
					ts.isNamedImports(names) &&
					names.elements.every(({ name, propertyName }) =>
						IN_BOTH.has((propertyName ?? name).text),
					)
				);
			})
		);
	}

	/**
	 * Where a file uses `AppError` as only v4 has it: with the service as its
	 * third argument, or through a static as `AppError.notFound()`.
	 */
	private appErrorOf4(file: string, text: string): number | undefined {
		if (!text.includes("AppError")) return undefined;
		const { ts } = this;
		const source = ts.createSourceFile(
			file,
			text,
			ts.ScriptTarget.Latest,
			true,
		);
		// The class goes by another name after `import { AppError as … }`.
		const names = new Set(
			source.statements.flatMap((one) => {
				const named =
					ts.isImportDeclaration(one) &&
					ts.isStringLiteral(one.moduleSpecifier) &&
					one.moduleSpecifier.text === CORE
						? one.importClause?.namedBindings
						: undefined;
				return named && ts.isNamedImports(named)
					? named.elements
							.filter(
								({ name, propertyName }) =>
									(propertyName ?? name).text === "AppError",
							)
							.map(({ name }) => name.text)
					: [];
			}),
		);
		const isClass = (node: TS.Node): boolean =>
			ts.isIdentifier(node) && names.has(node.text);
		const isBase = (node: TS.Node): boolean => {
			const parent = ts.findAncestor(node, ts.isClassLike);
			return !!parent?.heritageClauses?.some(({ types }) =>
				types.some(({ expression }) => isClass(expression)),
			);
		};
		const visit = (node: TS.Node): number | undefined => {
			const args =
				(ts.isNewExpression(node) && isClass(node.expression)) ||
				(ts.isCallExpression(node) &&
					node.expression.kind === ts.SyntaxKind.SuperKeyword &&
					isBase(node))
					? node.arguments
					: undefined;
			const third = args?.[2];
			const isOf4 =
				(third !== undefined &&
					(args!.length > 3 ||
						!ts.isObjectLiteralExpression(third))) ||
				(ts.isPropertyAccessExpression(node) &&
					isClass(node.expression) &&
					node.name.text !== "prototype");
			return isOf4 ? node.getStart(source) : ts.forEachChild(node, visit);
		};
		return visit(source);
	}

	/** Whether a file takes something from `/testing` that core 5 does not have there. */
	private onlyInCompat(file: string, text: string): boolean {
		const { ts } = this;
		const { statements } = ts.createSourceFile(
			file,
			text,
			ts.ScriptTarget.Latest,
			true,
		);
		const givesOption = (node: TS.Node): boolean =>
			(ts.isCallExpression(node) &&
				ts.isIdentifier(node.expression) &&
				node.expression.text === "createTestApp" &&
				node.arguments.some(
					(options) =>
						ts.isObjectLiteralExpression(options) &&
						options.properties.some(
							({ name }) =>
								name !== undefined &&
								ts.isIdentifier(name) &&
								TESTING_4.test(name.text),
						),
				)) ||
			(ts.forEachChild(node, givesOption) ?? false);
		if (statements.some(givesOption)) return true;
		const source = this.p.files.find(
			(one) => this.p.path(one) === relative(this.p.root, file),
		);
		if (source && readsCompatResult(this.p, source)) return true;
		return statements.some((one) => {
			if (
				!ts.isImportDeclaration(one) ||
				!ts.isStringLiteral(one.moduleSpecifier) ||
				one.moduleSpecifier.text !== `${CORE}/testing`
			)
				return false;
			const names = one.importClause?.namedBindings;
			return !(
				names &&
				ts.isNamedImports(names) &&
				names.elements.every(({ name, propertyName }) =>
					TESTING_5.has((propertyName ?? name).text),
				)
			);
		});
	}

	/** Every code file of the project, tests and tools' own configuration included. */
	private codeFiles(): Array<string> {
		const found: Array<string> = [];
		const visit = (folder: string): void => {
			for (const entry of readdirSync(folder, { withFileTypes: true })) {
				if (entry.name.startsWith(".") || SKIPPED.has(entry.name))
					continue;
				const file = join(folder, entry.name);
				if (entry.isDirectory()) visit(file);
				else if (/\.[cm]?[jt]sx?$/.test(entry.name)) found.push(file);
			}
		};
		visit(this.p.root);
		return found;
	}

	/**
	 * The edits of each file once more, with v5's names from
	 * `@expressots/core`: for a project with nothing of v4 left, once the
	 * packages this run writes are installed.
	 */
	alone(edited: ReadonlyMap<TS.SourceFile, FileEdits>): Edited {
		const { p, ts } = this;
		const result: Edited = new Map();
		const known = new Map(
			[...p.files, ...edited.keys()].map((file) => [file.fileName, file]),
		);
		for (const name of this.codeFiles()) {
			const file = known.get(name);
			const own = file && edited.get(file);
			const text = own?.apply() ?? readFileSync(name, "utf8");
			if (!text.includes(V5_BESIDE_V4)) continue;
			const source =
				file ??
				ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
			const edits = own?.copy() ?? p.edit(source);
			edits.rename(V5_BESIDE_V4, V5_ALONE);
			if (!edits.isEmpty) result.set(source, edits);
		}
		return result;
	}

	private dependencies(file = this.json("package.json")): Array<{
		name: string;
		property: TS.PropertyAssignment;
		list: TS.ObjectLiteralExpression;
	}> {
		const root = file && this.root(file);
		return ["dependencies", "devDependencies"].flatMap((key) => {
			const list = root && this.value(root, key);
			return list && this.ts.isObjectLiteralExpression(list)
				? this.properties(list).map((property) => ({
						name: this.key(property),
						property,
						list,
					}))
				: [];
		});
	}

	// ── Objects, in JSON and in TypeScript ─────────────────────────────

	private json(name: string): TS.JsonSourceFile | undefined {
		const path = join(this.p.root, name);
		return existsSync(path)
			? this.ts.parseJsonText(path, readFileSync(path, "utf8"))
			: undefined;
	}

	private root(
		file: TS.JsonSourceFile,
	): TS.ObjectLiteralExpression | undefined {
		const root = file.statements[0]?.expression;
		return root && this.ts.isObjectLiteralExpression(root)
			? root
			: undefined;
	}

	private properties(
		node: TS.ObjectLiteralExpression,
	): Array<TS.PropertyAssignment> {
		return node.properties.filter(this.ts.isPropertyAssignment);
	}

	private key({ name }: TS.PropertyAssignment): string {
		return this.ts.isStringLiteral(name) || this.ts.isIdentifier(name)
			? name.text
			: "";
	}

	private value(
		node: TS.ObjectLiteralExpression,
		name: string,
	): TS.Expression | undefined {
		return this.properties(node).find((one) => this.key(one) === name)
			?.initializer;
	}

	/** Add an entry after another, on a line of its own where the others have one. */
	private add(
		edits: FileEdits,
		list: TS.ObjectLiteralExpression,
		after: TS.ObjectLiteralElementLike,
		text: string,
		/** Whether what follows goes, so that this one ends the list. */
		isLast = false,
	): void {
		const { file, newline } = edits;
		const start = after.getStart(file);
		if (!edits.isBlank(edits.lineStart(start), start))
			return edits.insert(after.end, `, ${text}`);
		const comma = this.comma(edits, after.end, list.end);
		if (comma === undefined) edits.insert(after.end, ",");
		// After a comment on the same line, which is about the other entry.
		const rest = file.text.slice(comma ?? after.end);
		const beside = /^[ \t]*(\/\/[^\r\n]*|\/\*[^\r\n]*?\*\/)?/.exec(
			rest,
		)![0];
		edits.insert(
			(comma ?? after.end) + beside.trimEnd().length,
			`${newline}${edits.indent(start)}${text}${comma === undefined || isLast ? "" : ","}`,
		);
	}

	/** Take entries away, with their lines and the comma they leave behind. */
	private remove(
		edits: FileEdits,
		list: TS.ObjectLiteralExpression,
		gone: ReadonlyArray<TS.PropertyAssignment>,
		/** Whether the comma before the last ones is needed. */
		keepsComma = false,
	): void {
		if (gone.length === 0) return;
		const { file } = edits;
		const { properties } = list;
		const isGone = (one: TS.ObjectLiteralElementLike): boolean =>
			gone.some((other) => other === one);
		for (let index = 0; index < properties.length; index++) {
			if (!isGone(properties[index])) continue;
			const first = index;
			while (properties[index + 1] && isGone(properties[index + 1]))
				index++;
			const start = properties[first].getStart(file);
			const { end: last } = properties[index];
			const comma = this.comma(edits, last, list.end);
			let from = start;
			let to = comma ?? last;
			if (edits.isBlank(edits.lineStart(start), start)) {
				from = edits.lineStart(start);
				if (edits.isBlank(to, edits.lineEnd(to))) {
					to = edits.lineEnd(to);
					// Of two empty lines that would meet, one stays.
					const after = edits.lineEnd(to);
					if (
						from > 0 &&
						edits.isBlank(edits.lineStart(from - 1), from) &&
						edits.isBlank(to, after)
					)
						to = after;
				}
			}
			edits.replace(from, to, "", { above: start });
			// JSON has no comma after its last entry.
			const kept = properties[first - 1];
			if (
				!keepsComma &&
				kept &&
				index === properties.length - 1 &&
				comma === undefined
			) {
				const end = this.comma(edits, kept.end, start)!;
				edits.replace(end - 1, end, "");
			}
		}
	}

	/** After the comma that follows a place, if one does. */
	private comma(
		edits: FileEdits,
		from: number,
		limit: number,
	): number | undefined {
		const { ScriptTarget, SyntaxKind } = this.ts;
		// TypeScript's scanner: a regular expression that skips any number of
		// comments can take exponential time on a line of slashes.
		const scanner = this.ts.createScanner(
			ScriptTarget.Latest,
			false,
			undefined,
			edits.file.text.slice(from, limit),
		);
		let end = from;
		for (;;) {
			const token = scanner.scan();
			end += scanner.getTokenText().length;
			if (token === SyntaxKind.CommaToken) return end;
			if (
				token < SyntaxKind.FirstTriviaToken ||
				token > SyntaxKind.LastTriviaToken
			)
				return undefined;
		}
	}
}
