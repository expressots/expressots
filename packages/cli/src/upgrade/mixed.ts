/**
 * A project on both versions: the modules that move leave the lists v4's
 * `configContainer()` was given, in whatever file those are, and v4's class
 * forgets their classes. `application.ts` gives them to `createApp()`.
 */

import type TS from "typescript";
import type { Report } from "./class-rules";
import type { Class } from "./classes";
import type { Project } from "./project";
import type { FilePlan, Rewrite } from "./rewrite";

/** A module in a list: the expression that makes it, and who hears of it. */
export interface Listed {
	node: TS.Node;
	report: Report;
}

/** How far the comma after an entry reaches, past the comments before it. 0 where there is none. */
function commaAfter(text: string): number {
	let at = 0;
	while (at < text.length) {
		if (text[at] === ",") return at + 1;
		if (/\s/.test(text[at])) {
			at++;
			continue;
		}
		const close = text.startsWith("/*", at)
			? "*/"
			: text.startsWith("//", at)
				? "\n"
				: undefined;
		const end = close ? text.indexOf(close, at + 2) : -1;
		if (!close || end < 0) return 0;
		at = end + close.length;
	}
	return 0;
}

/** Take entries out of a list, each run of them as one edit. */
function remove(
	entries: ReadonlyArray<TS.Expression>,
	isGone: (entry: TS.Expression) => boolean,
	plan: FilePlan,
	startOf: (entry: TS.Expression) => number = (entry) => entry.getStart(),
): void {
	for (let index = 0; index < entries.length; index++) {
		if (!isGone(entries[index])) continue;
		const first = index;
		while (entries[index + 1] && isGone(entries[index + 1])) index++;
		const next = entries[index + 1];
		const before = entries[first - 1];
		const from = startOf(entries[first]);
		const { end: last } = entries[index];
		// Before the comma of what stays, unless that takes a comment along:
		// then the comma stays too, and the one after these goes.
		const isTail =
			!next &&
			before !== undefined &&
			plan.edits.comments(before.end, from).length === 0;
		const start = isTail ? before.end : from;
		const end = next
			? startOf(next)
			: isTail
				? last
				: last + commaAfter(plan.edits.file.text.slice(last));
		plan.edits.replace(start, end, "");
		plan.removed.push([start, end]);
	}
}

export class ModuleLists {
	private readonly taken = new Set<TS.Node>();
	private readonly read = new Set<TS.Node>();

	constructor(
		private readonly p: Project,
		private readonly rewrite: Rewrite,
		private readonly app: Class,
		/** Which modules an entry brings, through names, arrays and `combineModules()`. */
		private readonly entries: ReadonlyMap<TS.Node, ReadonlyArray<Listed>>,
		/** The modules that move. */
		private readonly moving: ReadonlySet<TS.Node>,
		/** Keep the names a text uses: their imports stay. */
		private readonly reuse: (node: TS.Node, plan: FilePlan) => void,
	) {}

	/**
	 * What `createApp([…])` lists for the modules that move. `stays` says
	 * that v4 keeps the rest, so what moves leaves its lists.
	 */
	take(modules: TS.Expression, stays: boolean): Array<string> {
		const { ts } = this.p;
		const list = this.p.unwrap(modules);
		if (ts.isArrayLiteralExpression(list))
			return this.from(list.elements, stays);
		// `configContainer(MODULES)`
		const listed = this.entries.get(modules) ?? [];
		if (listed.every(({ node }) => this.moving.has(node)))
			return this.text(list, listed, "...");
		return this.inside(list, stays);
	}

	private from(
		entries: ReadonlyArray<TS.Expression>,
		stays: boolean,
	): Array<string> {
		const gone = new Set<TS.Expression>();
		const texts: Array<string> = [];
		for (const entry of entries) {
			const listed = this.entries.get(entry) ?? [];
			const moves = listed.filter(({ node }) => this.moving.has(node));
			if (moves.length === 0) continue;
			if (moves.length < listed.length) {
				texts.push(...this.inside(entry, stays));
				continue;
			}
			gone.add(entry);
			// The same module in two lists is one module.
			if (listed.every(({ node }) => this.taken.has(node))) continue;
			for (const { node } of listed) this.taken.add(node);
			texts.push(...this.text(entry, listed));
		}
		if (stays && gone.size > 0)
			remove(
				entries,
				(entry) => gone.has(entry),
				this.rewrite.plan(entries[0]),
				(entry) => this.start(entry),
			);
		return texts;
	}

	/** The entries behind a name, or in a `combineModules()`, of which some move. */
	private inside(entry: TS.Expression, stays: boolean): Array<string> {
		const { p } = this;
		const { ts } = p;
		const target = p.unwrap(entry);
		const value = p.valueOf(
			ts.isSpreadElement(target) ? target.expression : target,
		);
		if (this.read.has(value)) return [];
		this.read.add(value);
		if (ts.isArrayLiteralExpression(value))
			return this.from(value.elements, stays);
		return ts.isCallExpression(value)
			? this.from([...value.arguments], stays)
			: [];
	}

	/** An entry as `createApp([…])` has it, in the file of the application. */
	private text(
		entry: TS.Expression,
		listed: ReadonlyArray<Listed>,
		spread = "",
	): Array<string> {
		const { p, app, rewrite } = this;
		const { ts } = p;
		const here = app.getSourceFile();
		const plan = rewrite.plan(app);
		if (entry.getSourceFile() === here) {
			this.reuse(entry, plan);
			const { edits } = plan;
			const start = this.start(entry);
			const indent = edits.indent(entry.getStart());
			const text = edits.take(start, entry.end);
			return [
				spread +
					text
						.split(edits.newline)
						.map((line, index) =>
							index > 0 && line.startsWith(indent)
								? line.slice(indent.length)
								: line,
						)
						.join(edits.newline),
			];
		}
		const isSpread = ts.isSpreadElement(entry);
		const named = p.unwrap(isSpread ? entry.expression : entry);
		const declared = ts.isIdentifier(named)
			? p.declarationOf(named)
			: undefined;
		const statement =
			declared && ts.isVariableDeclaration(declared)
				? declared.parent.parent
				: undefined;
		if (
			declared &&
			statement &&
			ts.isVariableStatement(statement) &&
			statement.modifiers?.some(
				({ kind }) => kind === ts.SyntaxKind.ExportKeyword,
			)
		)
			return [
				(isSpread ? "..." : spread) +
					this.imported(
						declared as TS.VariableDeclaration,
						plan,
						here,
					),
			];
		listed[0].report(
			"blocked",
			"unknown-code",
			entry,
			`The module \`${entry.getText().replace(/\s+/g, " ").slice(0, 60)}\` moves to createApp() in ${p.path(here)}, which cannot name it.`,
			"Give it a name of its own, and export it: export const UserModule = CreateModule([UserController]).",
		);
		return [];
	}

	/** The name the application's file has for an exported `const`. */
	private imported(
		declared: TS.VariableDeclaration,
		plan: FilePlan,
		here: TS.SourceFile,
	): string {
		const { p } = this;
		const { ts } = p;
		for (const statement of here.statements) {
			const named =
				ts.isImportDeclaration(statement) &&
				statement.importClause?.namedBindings;
			if (!named || !ts.isNamedImports(named)) continue;
			for (const { name } of named.elements)
				if (p.declarationOf(name) === declared) {
					plan.reused.add(name.text);
					return name.text;
				}
		}
		const name = declared.name.getText();
		plan.classes.set(name, {
			from: declared.getSourceFile(),
			isDefault: false,
		});
		return name;
	}

	/** Where an entry starts, with the comments on the lines above it. */
	private start(entry: TS.Expression): number {
		const { text } = entry.getSourceFile();
		const [comment] =
			this.p.ts.getLeadingCommentRanges(text, entry.pos) ?? [];
		return comment && /\n/.test(text.slice(entry.pos, comment.pos))
			? comment.pos
			: entry.getStart();
	}

	/** v4's class names no class that is v5's now: an interceptor it registers, a provider. */
	forget(moves: (node: Class) => boolean): void {
		const { p, app, rewrite } = this;
		const { ts } = p;
		const plan = rewrite.plan(app);
		const lists = new Set<TS.ArrayLiteralExpression>();
		const isGone = (node: TS.Node): boolean => {
			const named = ts.isIdentifier(node) && p.classOf(node);
			return Boolean(named && moves(named));
		};
		p.walk(app, (node) => {
			if (!isGone(node) || plan.edits.covers(node.getStart())) return;
			const { parent } = node;
			if (ts.isArrayLiteralExpression(parent)) {
				lists.add(parent);
				return;
			}
			// this.Provider.register(Clock)
			const statement = parent.parent;
			if (
				ts.isCallExpression(parent) &&
				ts.isExpressionStatement(statement)
			) {
				const { edits } = plan;
				const start = edits.lineStart(statement.getStart());
				const end = edits.lineEnd(statement.end);
				const isAlone =
					edits.isBlank(start, statement.getStart()) &&
					edits.isBlank(statement.end, end);
				const range: [number, number] = isAlone
					? [start, end]
					: [statement.getStart(), statement.end];
				edits.replace(...range, "");
				plan.removed.push(range);
				return;
			}
			this.rewrite.around.report(
				"blocked",
				"unknown-code",
				node,
				`${p.name(app)} names ${node.getText()}, which moves to v5 while ${p.name(app)} keeps the other modules.`,
				"Take it out of the class, or upgrade every module at once.",
			);
		});
		for (const { elements } of lists) remove(elements, isGone, plan);
	}
}
