/**
 * What only the source of a v5 project says: which parameters of a
 * constructor are required, which class has routes, and what stands on the
 * line a stack trace names. Both decorator modes read the same here.
 *
 * It needs TypeScript, so the loader loads this file only when a class or a
 * failure has to be looked up.
 */

import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { globSync } from "glob";
import type TS from "typescript";
import { loadTypeScript, type TypeScript } from "../upgrade/typescript";
import { importedNames, TEST_FILE } from "./unlisted";
import { fieldsOf, membersOf, type SourceMember } from "./v5-members";

/** A class as its file has it. */
export interface SourceClass {
	name: string;
	/** `src/users/user.repository.ts:4`. */
	at: string;
	/** Its constructor, or `undefined` where it inherits one. */
	params?: Array<{ text: string; name: string; type?: string }>;
	/** `length` of the class at runtime, as far as its own constructor says. */
	length: number;
	/** Whether a method has `@GET()` or a sibling. */
	hasRoutes: boolean;
	hasController: boolean;
	/** What an abstract class leaves to its subclasses, or `undefined`. */
	open?: Array<string>;
	/** The fields it has itself, parameter properties too. */
	own: Array<string>;
	/** Its methods, and what each changes of the instance. */
	members: Array<SourceMember>;
	/** Its fields: `items: Array<string> = []` as a provider can have it. */
	fields: Map<string, string>;
}

/** A class with `@onEvent()`. */
export interface SourceListener {
	name: string;
	at: string;
	/** The event of its first one, as written. */
	event: string;
}

/** A `{ provide: X, ... }` as its file has it. */
export interface SourceProvider {
	/** What stands after `provide:`. */
	token: string;
	at: string;
	/** The other keys. */
	keys: Array<string>;
	/** Where a spread may bring more keys. */
	hasSpread: boolean;
	start: number;
	end: number;
}

/** An object that says how a provider is made, and not of what. */
export interface SourceEntry {
	at: string;
	keys: Array<string>;
}

const ROUTES = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** The source files of a folder, parsed when they are asked for. */
export class ProjectSource {
	private readonly texts = new Map<string, string>();
	private readonly parsed = new Map<string, TS.SourceFile>();
	/** `null` where the project's cannot be used, as TypeScript 7. */
	private loaded: TypeScript | null | undefined;

	constructor(
		private readonly folder: string,
		private readonly cwd: string,
	) {
		for (const file of globSync("**/*.{ts,tsx,mts,cts}", {
			cwd: folder,
			ignore: "**/node_modules/**",
		}).sort())
			if (!TEST_FILE.test(file))
				this.texts.set(
					join(folder, file),
					readFileSync(join(folder, file), "utf8"),
				);
	}

	/** Only after `parse()`, which gives nothing without it. */
	private get ts(): TypeScript {
		return this.loaded!;
	}

	private parse(file: string): TS.SourceFile | undefined {
		let source = this.parsed.get(file);
		if (source) return source;
		if (this.loaded === undefined)
			try {
				this.loaded = loadTypeScript(this.folder);
			} catch {
				this.loaded = null;
			}
		if (!this.loaded) return undefined;
		let text = this.texts.get(file);
		try {
			text ??= readFileSync(file, "utf8");
		} catch {
			return undefined;
		}
		source = this.loaded.createSourceFile(
			file,
			text,
			this.loaded.ScriptTarget.Latest,
			true,
		);
		this.parsed.set(file, source);
		return source;
	}

	private at(source: TS.SourceFile, node: TS.Node): string {
		const { line } = source.getLineAndCharacterOfPosition(
			node.getStart(source),
		);
		return `${relative(this.cwd, source.fileName).replace(/\\/g, "/")}:${line + 1}`;
	}

	/** The classes of this name. `text` picks the files worth parsing. */
	classes(name: string, text?: RegExp): Array<SourceClass> {
		const declared = new RegExp(
			`\\bclass\\s+${name.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}(?![\\w$])`,
		);
		const files = [...this.texts]
			.filter(
				([, body]) => declared.test(body) && (!text || text.test(body)),
			)
			.map(([file]) => file);
		return files.flatMap((file) => this.classesIn(file, name));
	}

	private classesIn(file: string, name: string): Array<SourceClass> {
		const source = this.parse(file);
		if (!source) return [];
		const { ts } = this;
		const names = importedNames(ts, source, ["controller", ...ROUTES]);
		const uses = (node: TS.Node, wanted: Array<string>): boolean =>
			(ts.canHaveDecorators(node) ? ts.getDecorators(node) : undefined)
				?.map((one) => one.expression)
				.some(
					(one) =>
						ts.isCallExpression(one) &&
						wanted.includes(
							names.get(one.expression.getText(source)) ?? "",
						),
				) ?? false;
		const has = (node: TS.Node, modifier: TS.SyntaxKind): boolean =>
			(ts.canHaveModifiers(node) &&
				ts.getModifiers(node)?.some((one) => one.kind === modifier)) ||
			false;
		const found: Array<SourceClass> = [];
		const visit = (node: TS.Node): void => {
			if (ts.isClassLike(node) && node.name?.text === name) {
				const own = node.members.find(
					(one): one is TS.ConstructorDeclaration =>
						ts.isConstructorDeclaration(one) && !!one.body,
				);
				const params = own?.parameters.filter(
					(one) => one.name.getText(source) !== "this",
				);
				const optional = params?.findIndex(
					(one) => one.initializer ?? one.dotDotDotToken,
				);
				found.push({
					name,
					at: this.at(source, node.name),
					params: params
						?.filter(
							(one) =>
								!one.questionToken &&
								!one.initializer &&
								!one.dotDotDotToken,
						)
						.map((one) => ({
							text: one.getText(source),
							name: one.name.getText(source),
							type:
								one.type &&
								ts.isTypeReferenceNode(one.type) &&
								!one.type.typeArguments
									? one.type.getText(source)
									: undefined,
						})),
					length:
						optional === undefined || optional < 0
							? (params?.length ?? 0)
							: optional,
					hasRoutes: node.members.some((one) => uses(one, ROUTES)),
					hasController: uses(node, ["controller"]),
					open: has(node, ts.SyntaxKind.AbstractKeyword)
						? node.members
								.filter(
									(one) =>
										has(
											one,
											ts.SyntaxKind.AbstractKeyword,
										) &&
										!(
											one as {
												questionToken?: TS.QuestionToken;
											}
										).questionToken,
								)
								.map((one) => one.name!.getText(source))
						: undefined,
					own: [
						...node.members.filter(
							(one) =>
								ts.isPropertyDeclaration(one) &&
								!has(one, ts.SyntaxKind.AbstractKeyword),
						),
						...(own?.parameters ?? []).filter((one) =>
							ts.isParameterPropertyDeclaration(one, own!),
						),
					].map((one) => one.name!.getText(source)),
					members: membersOf(ts, node, source).map(
						({ node: member, changes, ...rest }) => ({
							...rest,
							at: this.at(source, member.name ?? member),
							isRoute: uses(member, ROUTES),
							changes: changes.map(({ node: at, ...change }) => ({
								...change,
								at: this.at(source, at),
							})),
						}),
					),
					fields: fieldsOf(ts, node, source),
				});
			}
			ts.forEachChild(node, visit);
		};
		visit(source);
		return found;
	}

	/**
	 * The classes with `@onEvent()`. No file is parsed where every class
	 * beside one has a name that is `known`, and has it alone.
	 */
	listeners(known: ReadonlySet<string>): Array<SourceListener> {
		const files = [...this.texts].filter(
			([, body]) =>
				body.includes("@expressots/core") && /\bonEvent\b/.test(body),
		);
		const names = files.flatMap(([, body]) =>
			[...body.matchAll(/\bclass\s+([\w$]+)/g)].map(([, name]) => name),
		);
		if (
			names.every((name) => known.has(name)) &&
			new Set(names).size === names.length
		)
			return [];
		return files.flatMap(([file]) => {
			const source = this.parse(file);
			if (!source) return [];
			const { ts } = this;
			const imported = importedNames(ts, source, [
				"onEvent",
				"controller",
			]);
			return source.statements.flatMap((node): Array<SourceListener> => {
				if (
					!ts.isClassDeclaration(node) ||
					!node.name ||
					// Nobody can list an abstract class: its subclasses are.
					node.modifiers?.some(
						(one) => one.kind === ts.SyntaxKind.AbstractKeyword,
					)
				)
					return [];
				const calls = (ts.getDecorators(node) ?? [])
					.map((one) => one.expression)
					.filter((one): one is TS.CallExpression =>
						ts.isCallExpression(one),
					);
				const named = (name: string): TS.CallExpression | undefined =>
					calls.find(
						(one) =>
							imported.get(one.expression.getText(source)) ===
							name,
					);
				const call = named("onEvent");
				// One that is a controller too is warned of as a controller.
				return call && !named("controller")
					? [
							{
								name: node.name.text,
								at: this.at(source, node.name),
								event:
									call.arguments[0]?.getText(source) ??
									"its event",
							},
						]
					: [];
			});
		});
	}

	/** Every `{ provide: X, ... }` of the project, or of one file. */
	providers(only?: string): Array<SourceProvider> {
		const files = only
			? [only]
			: [...this.texts]
					.filter(([, body]) => /\bprovide\b/.test(body))
					.map(([file]) => file);
		return files.flatMap((file) => {
			const source = this.parse(file);
			if (!source) return [];
			const { ts } = this;
			const found: Array<SourceProvider> = [];
			const visit = (node: TS.Node): void => {
				if (ts.isObjectLiteralExpression(node)) {
					const key = (one: TS.ObjectLiteralElementLike): string =>
						one.name && !ts.isComputedPropertyName(one.name)
							? one.name
									.getText(source)
									.replace(/^["']|["']$/g, "")
							: "";
					const provide = node.properties.find(
						(one) => key(one) === "provide",
					);
					if (provide)
						found.push({
							token: ts.isPropertyAssignment(provide)
								? provide.initializer.getText(source)
								: "provide",
							at: this.at(source, node),
							keys: node.properties
								.filter((one) => one !== provide && key(one))
								.map(key),
							hasSpread: node.properties.some((one) => !key(one)),
							start: node.getStart(source),
							end: node.end,
						});
				}
				ts.forEachChild(node, visit);
			};
			visit(source);
			return found;
		});
	}

	/** The innermost provider written around a place in a file. */
	providerAt(
		file: string,
		line: number,
		column: number,
	): SourceProvider | undefined {
		const source = this.parse(file);
		if (!source || line > source.getLineStarts().length) return undefined;
		const place = source.getLineStarts()[line - 1] + column - 1;
		return this.providers(file)
			.filter(({ start, end }) => start <= place && place < end)
			.pop();
	}

	/**
	 * The entry without `provide` in the call at a place, or in its file where
	 * the list stands elsewhere. `ways` are the keys that show a provider.
	 */
	entryAt(
		file: string,
		line: number,
		column: number,
		ways: ReadonlyArray<string>,
	): SourceEntry | undefined {
		const source = this.parse(file);
		if (!source || line > source.getLineStarts().length) return undefined;
		const { ts } = this;
		const place = source.getLineStarts()[line - 1] + column - 1;
		const found: Array<SourceEntry & { isInCall: boolean }> = [];
		const visit = (node: TS.Node, isInCall: boolean): void => {
			if (
				ts.isCallExpression(node) &&
				node.getStart(source) <= place &&
				place < node.end &&
				/\bcreateModule$/.test(node.expression.getText(source))
			)
				isInCall = true;
			if (
				ts.isObjectLiteralExpression(node) &&
				node.properties.every(
					({ name }) => name && !ts.isComputedPropertyName(name),
				)
			) {
				const keys = node.properties.map(({ name }) =>
					name!.getText(source).replace(/^["']|["']$/g, ""),
				);
				if (
					!keys.includes("provide") &&
					keys.some((key) => ways.includes(key))
				)
					found.push({ at: this.at(source, node), keys, isInCall });
			}
			ts.forEachChild(node, (child) => visit(child, isInCall));
		};
		visit(source, false);
		return (
			found.find(({ isInCall }) => isInCall) ??
			(found.length === 1 ? found[0] : undefined)
		);
	}

	/** The first place that matches, comments and all. */
	search(text: RegExp): { match: RegExpExecArray; at: string } | undefined {
		for (const [file, body] of this.texts) {
			const match = text.exec(body);
			if (!match) continue;
			const line = body.slice(0, match.index).split("\n").length;
			const name = relative(this.cwd, file).replace(/\\/g, "/");
			return { match, at: `${name}:${line}` };
		}
		return undefined;
	}

	/** One line of a file, as written. */
	line(file: string, line: number): string {
		return this.parse(file)?.text.split(/\r?\n/)[line - 1] ?? "";
	}
}
