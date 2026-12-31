/**
 * The project as the TypeScript compiler reads it, and the questions the
 * rules ask of it. Nothing here runs project code or writes a file: the
 * config is read as text too.
 */

import { existsSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import type TS from "typescript";
import { allOfV4 } from "../check/run-check";
import { compatInPlaceOfMicro } from "../check/v5-failure";
import { getAddPackageArgs } from "../utils/package-manager-commands";
import { projectApi } from "../utils/project-api";
import { installLine, packageManagerOf } from "../utils/project-packages";
import { FileEdits } from "./edits";
import { dirname, isInside, join, relative, slashes } from "./paths";
import { loadTypeScript, type TypeScript } from "./typescript";
import { UpgradeError } from "./upgrade-error";

/** A name imported from an ExpressoTS package, whatever the file calls it. */
export interface Origin {
	/**
	 * `v4` for core and the adapter, `v5` for `@expressots/core/next`, and for
	 * `@expressots/core` where that is core 5 itself.
	 */
	api: "v4" | "v5" | "other";
	module: string;
	name: string;
}

export interface Decorator {
	node: TS.Decorator;
	origin: Origin;
	args: ReadonlyArray<TS.Expression>;
}

/** What {@link Project.literal} gives for a value only running the code would tell. */
export const UNKNOWN: unique symbol = Symbol("unknown");

export const V4_MODULE = /^@expressots\/(core|adapter-express)(\/|$)/;
const V5_MODULE = /^@expressots\/core\/next$/;
/** Core 5 under its own name: nothing in it is v4's. */
const V5_CORE = /^@expressots\/core(\/|$)/;

/** Settings that make a program check and leave no file behind. */
const CHECK_ONLY = {
	skipLibCheck: true,
	noEmit: true,
	incremental: false,
	composite: false,
	tsBuildInfoFile: undefined,
};

export class Project {
	private constructor(
		readonly ts: TypeScript,
		/** With `/`, as every path here: see `paths.ts`. */
		readonly root: string,
		readonly sourceRoot: string,
		readonly entryPoint: string,
		/** Whether `expressots.config.ts` says `preview: "v5"` already. */
		readonly isPreview: boolean,
		readonly options: TS.CompilerOptions,
		readonly checker: TS.TypeChecker,
		/** The project's own files, tests included. */
		readonly files: ReadonlyArray<TS.SourceFile>,
		private readonly program: TS.Program,
		/** Whether v4's API is that of 5.0, `@expressots/compat` under core's name. */
		readonly isCompat: boolean,
		/** Whether the installed `@expressots/core` is v5 itself, from 5.0 on. */
		readonly isCore5: boolean,
	) {}

	private configured?: TS.Program;
	private zod?: boolean;

	static open(cwd: string): Project {
		let root = slashes(cwd);
		while (!existsSync(join(root, "expressots.config.ts"))) {
			const parent = dirname(root);
			if (parent === root)
				throw new UpgradeError(
					"No expressots.config.ts here or in a folder above.",
					"Run it in the root of an ExpressoTS project.",
				);
			root = parent;
		}
		requireV5(root);
		const isCore5 = core5At(root);
		const ts = loadTypeScript(root);
		const { sourceRoot, entryPoint, preview } = readConfig(ts, root);
		const manifest = join(root, "package.json");
		const { dependencies, devDependencies } = (
			existsSync(manifest) ? readJson(ts, manifest, ts.sys) : {}
		) as Record<string, Record<string, string> | undefined>;
		const core = { ...devDependencies, ...dependencies }[
			"@expressots/core"
		];

		notInstalledYet(root, core);
		requireOwnMicro(root);

		const parsed = readTsconfig(ts, root);
		const options: TS.CompilerOptions = {
			...parsed.options,
			// Whether a handler can return `undefined` is a question for the
			// types even where the project does not ask it.
			strictNullChecks: true,
			...CHECK_ONLY,
		};
		const program = ts.createProgram(parsed.fileNames, options);
		const files = program
			.getSourceFiles()
			.filter(
				(file) =>
					!file.isDeclarationFile &&
					!program.isSourceFileFromExternalLibrary(file) &&
					isInside(root, file.fileName),
			);
		return new Project(
			ts,
			root,
			sourceRoot,
			entryPoint,
			preview === "v5",
			parsed.options,
			program.getTypeChecker(),
			files,
			program,
			/^npm:@expressots\/compat(@|$)/.test(String(core)),
			isCore5,
		);
	}

	/** Where upgrade looks for the application, in words. */
	lookedIn(): string {
		const read = this.files.filter((file) => this.isSource(file)).length;
		const folder = relative(this.root, join(this.root, this.sourceRoot));
		return `${folder ? `${folder}/` : "the project's folder"} (${read} file${read === 1 ? "" : "s"})`;
	}

	/**
	 * The first place in the sources that is no TypeScript: what follows it is
	 * misread. With `everywhere`, in any file of the project.
	 */
	syntaxError(
		everywhere = false,
	): { file: string; line: number; message: string } | undefined {
		for (const file of this.files) {
			if (!everywhere && !this.isSource(file)) continue;
			const [found] = this.program.getSyntacticDiagnostics(file);
			if (!found) continue;
			return {
				file: this.path(file),
				line: file.getLineAndCharacterOfPosition(found.start).line + 1,
				message: `TS${found.code}: ${this.ts.flattenDiagnosticMessageText(found.messageText, " ")}`,
			};
		}
		return undefined;
	}

	/** The project under its own settings, which may be less strict than those it is read with. */
	programAsConfigured(): TS.Program {
		return (this.configured ??=
			(this.options.strictNullChecks ?? this.options.strict)
				? this.program
				: this.programWith(new Map()));
	}

	/** The project under its own settings with other text in some files, by name. Nothing is written. */
	programWith(
		texts: ReadonlyMap<string, string>,
		configured = this.options,
	): TS.Program {
		const { ts, program } = this;
		const options: TS.CompilerOptions = { ...configured, ...CHECK_ONLY };
		const host = ts.createCompilerHost(options, true);
		const exists = host.fileExists.bind(host);
		host.fileExists = (name) => texts.has(name) || exists(name);
		const read = host.getSourceFile.bind(host);
		host.getSourceFile = (name, settings, ...rest) => {
			const text = texts.get(name);
			if (text !== undefined)
				return ts.createSourceFile(name, text, settings, true);
			// A file parsed once is not parsed again. The same package in two
			// folders is one file with two names, which a program sorts out.
			const known = program.getSourceFile(name) as
				(TS.SourceFile & { redirectInfo?: unknown }) | undefined;
			return known && !known.redirectInfo
				? known
				: read(name, settings, ...rest);
		};
		return ts.createProgram({
			rootNames: program.getRootFileNames(),
			options,
			host,
			oldProgram: program,
		});
	}

	/** Whether the project has a zod that `@GET(…, { params })` takes: 3.24 or later. */
	get hasZod(): boolean {
		return (this.zod ??= this.readZod());
	}

	/** Whether a package is installed, as v4 asks before it applies middleware. */
	hasPackage(name: string): boolean {
		// pnpm and Bun keep what no package.json names in a directory of their
		// own, where v4 finds it from where it is installed itself.
		const places = [".", ".pnpm/node_modules", ".bun/node_modules"];
		return upwards(this.root).some((dir) =>
			places.some((place) =>
				existsSync(join(dir, "node_modules", place, name)),
			),
		);
	}

	/**
	 * Whether a package is installed, or a package.json from here up names it:
	 * then an installation elsewhere may have it.
	 */
	mayHavePackage(name: string): boolean {
		return (
			this.hasPackage(name) ||
			upwards(this.root).some((dir) =>
				dependsOn(dir, name, [
					"dependencies",
					"devDependencies",
					"optionalDependencies",
				]),
			)
		);
	}

	private readZod(): boolean {
		const { ts, root } = this;
		const isNamed =
			this.files.some((file) =>
				file.statements.some(
					(one) =>
						ts.isImportDeclaration(one) &&
						ts.isStringLiteral(one.moduleSpecifier) &&
						one.moduleSpecifier.text === "zod",
				),
			) || dependsOn(root, "zod");
		if (!isNamed) return false;
		const version = ts.resolveModuleName(
			"zod",
			join(root, "index.ts"),
			this.options,
			ts.sys,
		).resolvedModule?.packageId?.version;
		if (!version) return false;
		const [major, minor] = version.split(".").map(Number);
		return major > 3 || (major === 3 && minor >= 24);
	}

	edit(file: TS.SourceFile): FileEdits {
		return new FileEdits(this.ts, file);
	}

	/** Whether a file is application code, not a test or a tool's config. */
	isSource(file: TS.SourceFile): boolean {
		return (
			isInside(join(this.root, this.sourceRoot), file.fileName) &&
			!/\.(spec|test)\.[cm]?tsx?$/.test(file.fileName)
		);
	}

	/**
	 * The imports of application code that lead nowhere: a package that is
	 * not installed, a file that is not there. What they bring is `any`, so
	 * the rules that ask for types would find nothing wrong.
	 */
	unresolved(): Array<TS.StringLiteral> {
		const { ts, options, checker } = this;
		const found: Array<TS.StringLiteral> = [];
		for (const file of this.files) {
			if (!this.isSource(file)) continue;
			for (const statement of file.statements) {
				// `import "x"` brings no type.
				const from =
					(ts.isImportDeclaration(statement) &&
						statement.importClause) ||
					ts.isExportDeclaration(statement)
						? statement.moduleSpecifier
						: undefined;
				if (
					!from ||
					!ts.isStringLiteral(from) ||
					isBuiltin(from.text) ||
					checker.getSymbolAtLocation(from)
				)
					continue;
				// A file without exports, or a package in plain JavaScript,
				// has no symbol either, but it is there. ExpressoTS's own
				// packages must have their types.
				const { resolvedModule } = ts.resolveModuleName(
					from.text,
					file.fileName,
					options,
					ts.sys,
					undefined,
					undefined,
					file.impliedNodeFormat,
				);
				if (!resolvedModule || V4_MODULE.test(from.text))
					found.push(from);
			}
		}
		return found;
	}

	path(file: TS.SourceFile): string {
		return relative(this.root, file.fileName);
	}

	place(node: TS.Node): { file: string; line: number } {
		const file = node.getSourceFile();
		return {
			file: this.path(file),
			line:
				file.getLineAndCharacterOfPosition(node.getStart(file)).line +
				1,
		};
	}

	/** Every descendant, depth first. Return `false` to skip what is below a node. */
	walk(node: TS.Node, visit: (node: TS.Node) => boolean | void): void {
		this.ts.forEachChild(node, (child) => {
			if (visit(child) !== false) this.walk(child, visit);
		});
	}

	/** `a as T`, `(a)`, `a!` and `await a`, without their wrapping. */
	unwrap(node: TS.Expression): TS.Expression {
		const { ts } = this;
		while (
			ts.isParenthesizedExpression(node) ||
			ts.isAsExpression(node) ||
			ts.isNonNullExpression(node) ||
			ts.isAwaitExpression(node) ||
			ts.isVoidExpression(node) ||
			(ts.isSatisfiesExpression?.(node) ?? false)
		)
			node = (node as TS.ParenthesizedExpression).expression;
		return node;
	}

	/**
	 * Where a name comes from, when it comes from an ExpressoTS package. It
	 * follows the imports, not the spelling: `Get as HttpGet` and a
	 * project's own re-export are found, another library's `controller` is
	 * not.
	 */
	origin(node: TS.Node): Origin | undefined {
		const { ts } = this;
		if (
			ts.isPropertyAccessExpression(node) &&
			ts.isIdentifier(node.expression)
		) {
			const declared = this.checker.getSymbolAtLocation(node.expression)
				?.declarations?.[0];
			if (!declared || !ts.isNamespaceImport(declared)) return undefined;
			const from = declared.parent.parent.moduleSpecifier;
			return ts.isStringLiteral(from)
				? this.originOf(from.text, node.name.text)
				: undefined;
		}
		if (!ts.isIdentifier(node)) return undefined;
		let symbol =
			ts.isShorthandPropertyAssignment(node.parent) &&
			node.parent.name === node
				? this.checker.getShorthandAssignmentValueSymbol(node.parent)
				: this.checker.getSymbolAtLocation(node);
		for (let hops = 0; symbol && hops < 20; hops++) {
			const found = symbol.declarations?.[0];
			if (!found) return undefined;
			let from: TS.Expression | undefined;
			if (ts.isImportSpecifier(found))
				from = found.parent.parent.parent.moduleSpecifier;
			else if (ts.isExportSpecifier(found))
				from = found.parent.parent.moduleSpecifier;
			if (from && ts.isStringLiteral(from)) {
				const specifier = found as TS.ImportSpecifier;
				const origin = this.originOf(
					from.text,
					(specifier.propertyName ?? specifier.name).text,
				);
				if (origin) return origin;
			}
			if (!(symbol.flags & ts.SymbolFlags.Alias)) return undefined;
			symbol = this.nextAlias(symbol);
		}
		return undefined;
	}

	private originOf(module: string, name: string): Origin | undefined {
		if (!module.startsWith("@expressots/")) return undefined;
		const isV5 =
			V5_MODULE.test(module) || (this.isCore5 && V5_CORE.test(module));
		const api = isV5 ? "v5" : V4_MODULE.test(module) ? "v4" : "other";
		return { api, module, name };
	}

	/** One step along an import: public in TypeScript 5.9 and present in all of 5. */
	private nextAlias(symbol: TS.Symbol): TS.Symbol | undefined {
		const checker = this.checker as TS.TypeChecker & {
			getImmediateAliasedSymbol?(s: TS.Symbol): TS.Symbol | undefined;
		};
		const next = checker.getImmediateAliasedSymbol
			? checker.getImmediateAliasedSymbol(symbol)
			: this.checker.getAliasedSymbol(symbol);
		return next === symbol ? undefined : next;
	}

	/** The declaration a name stands for, through imports. */
	declarationOf(node: TS.Expression): TS.Declaration | undefined {
		let symbol = this.checker.getSymbolAtLocation(node);
		if (symbol && symbol.flags & this.ts.SymbolFlags.Alias)
			symbol = this.checker.getAliasedSymbol(symbol);
		return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
	}

	/** The function or class a declaration gives a name to: `const load = () => …`, `export default () => …`. */
	madeBy(declared: TS.Declaration): TS.Node {
		const { ts } = this;
		const value = ts.isVariableDeclaration(declared)
			? declared.initializer
			: ts.isExportAssignment(declared)
				? declared.expression
				: undefined;
		return value ? this.unwrap(value) : declared;
	}

	/** The project's class a name stands for. */
	classOf(node: TS.Expression): TS.ClassDeclaration | undefined {
		if (
			!this.ts.isIdentifier(node) &&
			!this.ts.isPropertyAccessExpression(node)
		)
			return undefined;
		const found = this.declarationOf(node);
		return found &&
			this.ts.isClassDeclaration(found) &&
			this.files.includes(found.getSourceFile())
			? found
			: undefined;
	}

	/** Whether a name is JavaScript's or Node's own: `Error`, `EventEmitter` of `node:events`. */
	isBuiltin(node: TS.Expression): boolean {
		const { ts, program } = this;
		node = this.unwrap(node);
		const root = ts.isPropertyAccessExpression(node)
			? node.expression
			: node;
		if (!ts.isIdentifier(root)) return false;
		let from: TS.Node | undefined =
			this.checker.getSymbolAtLocation(root)?.declarations?.[0];
		if (from && program.isSourceFileDefaultLibrary(from.getSourceFile()))
			return true;
		while (from && !ts.isImportDeclaration(from)) from = from.parent;
		return (
			from !== undefined &&
			ts.isStringLiteral(from.moduleSpecifier) &&
			isBuiltin(from.moduleSpecifier.text)
		);
	}

	/** The value of a project's `const`, through imports; else the node itself. */
	valueOf(node: TS.Expression): TS.Expression {
		const { ts } = this;
		node = this.unwrap(node);
		if (!ts.isIdentifier(node)) return node;
		const found = this.declarationOf(node);
		if (!found || !this.files.includes(found.getSourceFile())) return node;
		if (
			ts.isVariableDeclaration(found) &&
			found.initializer &&
			ts.getCombinedNodeFlags(found) & ts.NodeFlags.Const
		)
			return this.unwrap(found.initializer);
		if (ts.isExportAssignment(found)) return this.unwrap(found.expression);
		return node;
	}

	/** The decorators of a node that come from ExpressoTS. */
	decorators(node: TS.Node): Array<Decorator> {
		const { ts } = this;
		const found: Array<Decorator> = [];
		for (const decorator of this.allDecorators(node)) {
			const call = ts.isCallExpression(decorator.expression)
				? decorator.expression
				: undefined;
			const origin = this.origin(
				call?.expression ?? decorator.expression,
			);
			if (origin)
				found.push({
					node: decorator,
					origin,
					args: call?.arguments ?? [],
				});
		}
		return found;
	}

	allDecorators(node: TS.Node): ReadonlyArray<TS.Decorator> {
		return this.ts.canHaveDecorators(node)
			? (this.ts.getDecorators(node) ?? [])
			: [];
	}

	/** v4 decorators by name: `v4(node, "provide")`. */
	v4(node: TS.Node, ...names: Array<string>): Array<Decorator> {
		return this.decorators(node).filter(
			({ origin }) =>
				origin.api === "v4" &&
				(names.length === 0 || names.includes(origin.name)),
		);
	}

	/** The name of the v4 function a call calls. */
	v4Call(node: TS.Node): string | undefined {
		if (!this.ts.isCallExpression(node)) return undefined;
		const origin = this.origin(node.expression);
		return origin?.api === "v4" ? origin.name : undefined;
	}

	/** A value written out in the code, or {@link UNKNOWN}, at any depth. */
	literal(node: TS.Expression | undefined): unknown {
		const { ts } = this;
		if (!node) return undefined;
		node = this.valueOf(node);
		if (ts.isStringLiteralLike(node)) return node.text;
		if (ts.isNumericLiteral(node)) return Number(node.text);
		if (
			ts.isPrefixUnaryExpression(node) &&
			node.operator === ts.SyntaxKind.MinusToken &&
			ts.isNumericLiteral(node.operand)
		)
			return -Number(node.operand.text);
		if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
		if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
		if (node.kind === ts.SyntaxKind.NullKeyword) return null;
		if (ts.isArrayLiteralExpression(node))
			return node.elements.map((element) => this.literal(element));
		if (ts.isObjectLiteralExpression(node)) {
			const value: Record<string, unknown> = {};
			for (const property of node.properties) {
				if (
					property.name === undefined ||
					ts.isComputedPropertyName(property.name)
				)
					return UNKNOWN;
				value[property.name.text] = ts.isPropertyAssignment(property)
					? this.literal(property.initializer)
					: UNKNOWN;
			}
			return value;
		}
		return UNKNOWN;
	}

	/** Name a class as its messages do. */
	name(node: TS.ClassDeclaration): string {
		return node.name?.text ?? "(anonymous class)";
	}
}

/** A directory and those above it. */
function upwards(dir: string): Array<string> {
	const above = dirname(dir);
	return above === dir ? [dir] : [dir, ...upwards(above)];
}

/** Whether a directory's package.json has a package among these. */
function dependsOn(
	root: string,
	name: string,
	kinds: ReadonlyArray<string> = ["dependencies"],
): boolean {
	const file = join(root, "package.json");
	if (!existsSync(file)) return false;
	let named: Record<string, Record<string, string> | undefined>;
	try {
		named = JSON.parse(readFileSync(file, "utf8"));
	} catch {
		// One above the project may be anybody's. No package manager reads it.
		return false;
	}
	return kinds.some((kind) => named?.[kind]?.[name] !== undefined);
}

/** `expressots.config.ts:3`, and what TypeScript says of that place. */
function wrongAt(ts: TypeScript, found: TS.Diagnostic, name: string): string {
	const line =
		found.file && found.start !== undefined
			? `:${found.file.getLineAndCharacterOfPosition(found.start).line + 1}`
			: "";
	return `${name}${line} cannot be read: ${ts.flattenDiagnosticMessageText(found.messageText, " ")}`;
}

/** A file of JSON, or a refusal that names the line. */
function readJson(
	ts: TypeScript,
	file: string,
	sys: Pick<TS.ParseConfigHost, "readFile">,
): unknown {
	const name = file.slice(dirname(file).length + 1);
	const { config, error } = ts.readConfigFile(file, (one) =>
		sys.readFile(one),
	);
	if (error)
		throw new UpgradeError(
			wrongAt(ts, error, name),
			`Correct ${name}. Then run upgrade again.`,
		);
	return config;
}

/** The project's files and compiler options. `root` is written with `/`. */
export function readTsconfig(
	ts: TypeScript,
	root: string,
	sys: TS.ParseConfigHost = ts.sys,
): TS.ParsedCommandLine {
	const tsconfig = join(root, "tsconfig.json");
	if (!sys.fileExists(tsconfig))
		throw new UpgradeError(
			"This project has no tsconfig.json, so its files and types cannot be read.",
			"Add the tsconfig.json of the application template: https://github.com/expressots/expressots/tree/main/templates/application",
		);
	const config = readJson(ts, tsconfig, sys);
	const parsed = ts.parseJsonConfigFileContent(config, sys, root);
	if (parsed.fileNames.length === 0)
		throw new UpgradeError(
			"tsconfig.json includes no TypeScript file.",
			'Name the sources in "include", as in ["src/**/*.ts", "test/**/*.ts"].',
		);
	return parsed;
}

interface Manifest {
	name?: string;
	version?: string;
	exports?: Record<string, unknown>;
}

/** The package.json of a package as installed for a project. */
export function installed(root: string, name: string): Manifest | undefined {
	for (let dir = root; ; dir = dirname(dir)) {
		const file = join(dir, "node_modules", name, "package.json");
		if (existsSync(file))
			return JSON.parse(readFileSync(file, "utf8")) as Manifest;
		if (dirname(dir) === dir) return undefined;
	}
}

/**
 * An `@expressots/micro` older than core, whose `serve()` may not have what
 * upgrade writes. Nothing where it is not installed yet, or fits.
 */
export function oldMicro(
	root: string,
): { message: string; fix: string } | undefined {
	const micro = installed(root, "@expressots/micro")?.version;
	const core = installed(root, "@expressots/core")?.version;
	if (!micro || !core || !isOlder(micro, core)) return undefined;
	const manager = packageManagerOf(root);
	return {
		message: `@expressots/micro ${micro} is installed, older than @expressots/core ${core}, and what upgrade writes needs both at one version.`,
		fix: `${manager} ${getAddPackageArgs(manager).join(" ")} @expressots/micro@${core}`,
	};
}

/** Whether a version comes before another, as `4.6.0-beta.1` does before `4.6.0`. */
export function isOlder(version: string, than: string): boolean {
	const [[one, before], [other, after]] = [version, than].map((text) => {
		const [, numbers, tag] = /^v?([\d.]+)(?:-([^+]*))?/.exec(text) ?? [];
		return [(numbers ?? "").split(".").map(Number), tag] as const;
	});
	for (let at = 0; at < 3; at++) {
		const difference = (one[at] ?? 0) - (other[at] ?? 0);
		if (difference !== 0) return difference < 0;
	}
	if (!before || !after) return Boolean(before) && !after;
	return before.localeCompare(after, "en", { numeric: true }) < 0;
}

/** The installed core must have the v5 API: from 4.6. */
function requireV5(root: string): void {
	const core = installed(root, "@expressots/core");
	const version = core && (core.version ?? "unknown");
	const hasNext = core?.exports?.["./next"] !== undefined;
	if (version === undefined)
		throw new UpgradeError(
			"@expressots/core is not installed here, so the project's types cannot be read.",
			`Install the project's packages (${installLine(root, root)}), then run upgrade again.`,
		);
	if (!hasNext)
		throw new UpgradeError(
			`@expressots/core ${version} does not have the v5 API; it comes with 4.6.`,
			allOfV4(root),
		);
}

/** Whether the name `@expressots/core` is v5's own package there. */
const core5At = (root: string): boolean => {
	const project = projectApi({ preview: "v5" }, root);
	return project.api === "v5" && project.coreImport === "@expressots/core";
};

/**
 * `upgrade` of CLI 4.6 gave `@expressots/micro` the range of core, and so
 * compat's package, which has none of what the upgraded code imports.
 */
function requireOwnMicro(root: string): void {
	const wrong = compatInPlaceOfMicro(root, root);
	if (!wrong) return;
	throw new UpgradeError(
		`${wrong.summary} ${wrong.why}`,
		`${wrong.fix} Then run upgrade again.`,
	);
}

/** The major version a range in package.json asks for, if it says one. */
export const majorOf = (range: string): number =>
	Number(/^(?:npm:.+@)?[\^~>=v\s]*(\d+)/.exec(range)?.[1] ?? NaN);

/**
 * What an earlier run wrote into package.json has to be there: the types of
 * the packages before it would say something else.
 */
function notInstalledYet(root: string, range: string | undefined): void {
	const is = installed(root, "@expressots/core");
	if (!range || !is?.version || !(majorOf(range) >= 5)) return;
	const wants = range.startsWith("npm:@expressots/compat@")
		? "@expressots/compat"
		: "@expressots/core";
	if (is.name === wants && majorOf(is.version) >= 5) return;
	const install =
		packageManagerOf(root) === "npm"
			? `with npm: npm install "@expressots/core@${range}"`
			: installLine(root, root);
	throw new UpgradeError(
		`package.json asks for "@expressots/core": "${range}", and ${is.name} ${is.version} is installed.`,
		`Install the project's packages (${install}), then run upgrade again. If the project still uses v4: ${allOfV4(root)}`,
	);
}

function readConfig(
	ts: TypeScript,
	root: string,
): { sourceRoot: string; entryPoint: string; preview: string } {
	const file = join(root, "expressots.config.ts");
	const text = readFileSync(file, "utf8");
	// Misread, it could name another folder. Only its syntax is looked at.
	const [wrong] =
		ts.transpileModule(text, { fileName: file, reportDiagnostics: true })
			.diagnostics ?? [];
	if (wrong)
		throw new UpgradeError(
			wrongAt(ts, wrong, "expressots.config.ts"),
			"Correct expressots.config.ts. Then run upgrade again.",
		);
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
	const found = { sourceRoot: "src", entryPoint: "main", preview: "" };
	const visit = (node: TS.Node): void => {
		if (
			ts.isPropertyAssignment(node) &&
			ts.isIdentifier(node.name) &&
			ts.isStringLiteralLike(node.initializer) &&
			node.name.text in found
		)
			found[node.name.text as keyof typeof found] = node.initializer.text;
		ts.forEachChild(node, visit);
	};
	visit(source);
	return found;
}
