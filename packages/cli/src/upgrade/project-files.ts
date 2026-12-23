/**
 * The files beside the sources: package.json, tsconfig.json and
 * expressots.config.ts. Edits of their text, as everywhere here, so their
 * comments and their order stay.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import type TS from "typescript";
import type { FileEdits } from "./edits";
import { join, relative } from "./paths";
import { installed, type Project, readTsconfig } from "./project";
import type { TypeScript } from "./typescript";

export const ADAPTER = "@expressots/adapter-express";
/** What v4 needed, and the package whose import says that the project still does. */
const V4_PACKAGES: Readonly<Record<string, string>> = {
	[ADAPTER]: ADAPTER,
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
	uses: Array<{ file: string; line: number }>;
	/** Nothing does: the setting that names it, as `overrides`. */
	list?: string;
}

export class ProjectFiles {
	private readonly ts: TypeScript;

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
		const isGone = ({ name }: { name: string }): boolean =>
			!v4Stays && name in V4_PACKAGES && !used.has(name);
		const core = all.find(({ name }) => name === "@expressots/core");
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
		const root = this.root(file)!;
		return [
			...all.flatMap(({ name }) => {
				const uses = used.get(name);
				return uses ? [{ name, uses }] : [];
			}),
			...PINS.flatMap((path) => {
				let list: TS.Expression | undefined = root;
				for (const key of path)
					list =
						list && this.ts.isObjectLiteralExpression(list)
							? this.value(list, key)
							: undefined;
				if (!list || !this.ts.isObjectLiteralExpression(list))
					return [];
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

	/** The version of `@expressots/micro` that goes with core's, as package.json says that. */
	private microVersion(
		file: TS.JsonSourceFile,
		core: TS.PropertyAssignment,
	): string {
		const { ts, p } = this;
		const { initializer } = core;
		const version = ts.isStringLiteral(initializer) ? initializer.text : "";
		const [, protocol, path] =
			/^(file|link|portal):(.*)$/.exec(version) ?? [];
		if (!protocol) return version;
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
		// Beside core: a folder, or a tarball, whose name has a hash of its own.
		const at = path.search(/[^/\\]*[/\\]?$/);
		const folder = path.slice(0, at);
		const name = path.slice(at);
		if (/^core[/\\]?$/.test(name))
			return `${protocol}:${folder}${name.replace("core", "micro")}`;
		const [, start, isLinked] =
			/^(.*)core-.*?(-linked-\w+)?\.(?:tgz|tar\.gz)$/.exec(name) ?? [];
		if (start !== undefined) {
			const from = isAbsolute(folder) ? folder : join(p.root, folder);
			const beside = (existsSync(from) ? readdirSync(from) : [])
				.filter(
					(one) =>
						one.startsWith(`${start}micro-`) &&
						/\.(tgz|tar\.gz)$/.test(one) &&
						one.includes("-linked-") === Boolean(isLinked),
				)
				.sort();
			if (beside.length > 0)
				return `${protocol}:${folder}${beside[beside.length - 1]}`;
		}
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
			const add = (name: string, position: number): void => {
				const uses = used.get(name) ?? [];
				if (uses.some((one) => one.file === file)) return;
				const line = text.slice(0, position).split("\n").length;
				used.set(name, [...uses, { file, line }]);
			};
			for (const [name, needs] of Object.entries(V4_PACKAGES))
				for (const [module, position] of named)
					if (module === needs || module.startsWith(`${needs}/`))
						add(name, position);
			const type = text.search(EXPRESS_TYPE);
			if (type >= 0) add("@types/express", type);
		};
		const visit = (folder: string): void => {
			for (const entry of readdirSync(folder, { withFileTypes: true })) {
				if (entry.name.startsWith(".") || SKIPPED.has(entry.name))
					continue;
				const file = join(folder, entry.name);
				if (entry.isDirectory()) visit(file);
				else if (/\.[cm]?[jt]sx?$/.test(entry.name))
					read(file, texts.get(file) ?? readFileSync(file, "utf8"));
			}
		};
		visit(this.p.root);
		return used;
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
