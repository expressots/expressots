/**
 * Which of two controllers v4 asks first. It goes by the order their files
 * are loaded in, the last one first, and not by the lists of the modules.
 * v5 goes by the lists.
 */

import type TS from "typescript";
import type { Class } from "./classes";
import { join } from "./paths";
import type { Project } from "./project";

export class LoadOrder {
	/**
	 * The files in the order they finish loading. Twice: `tsc` keeps an
	 * import that only decorator metadata needs, and `tsx` drops it.
	 */
	private readonly orders: ReadonlyArray<ReadonlyMap<TS.SourceFile, number>>;
	/** Files `import()` or `require()` loads, at a time nobody can tell. */
	private readonly late = new Set<TS.SourceFile>();

	constructor(private readonly p: Project) {
		const path = join(p.sourceRoot, `${p.entryPoint}.ts`);
		const entry = p.files.find((file) => p.path(file) === path);
		this.orders = [true, false].map((metadata) =>
			entry ? this.load(entry, metadata) : new Map(),
		);
	}

	/** Whether v4 asks `one` before `other`; nothing where the code does not tell. */
	isFirst(one: Class, other: Class): boolean | undefined {
		const [file, another] = [one.getSourceFile(), other.getSourceFile()];
		if (file === another) return one.pos > other.pos;
		if (this.late.has(file) || this.late.has(another)) return undefined;
		const answers = this.orders.map((order) => {
			const [at, against] = [order.get(file), order.get(another)];
			return at === undefined || against === undefined
				? undefined
				: at > against;
		});
		return answers.every((answer) => answer === answers[0])
			? answers[0]
			: undefined;
	}

	/** The files the entry point loads, or may. */
	get files(): ReadonlySet<TS.SourceFile> {
		return new Set([
			...this.orders.flatMap((order) => [...order.keys()]),
			...this.late,
		]);
	}

	private load(
		entry: TS.SourceFile,
		metadata: boolean,
	): Map<TS.SourceFile, number> {
		const order = new Map<TS.SourceFile, number>();
		const started = new Set<TS.SourceFile>();
		const visit = (file: TS.SourceFile): void => {
			if (started.has(file)) return;
			started.add(file);
			for (const next of this.imports(file, metadata)) visit(next);
			order.set(file, order.size);
		};
		visit(entry);
		return order;
	}

	/** The project's files one loads, in order. */
	private imports(
		file: TS.SourceFile,
		metadata: boolean,
	): Array<TS.SourceFile> {
		const { p } = this;
		const { ts } = p;
		const found: Array<TS.SourceFile> = [];
		const target = (from: TS.Node | undefined): void => {
			const to =
				from && p.checker.getSymbolAtLocation(from)?.declarations?.[0];
			if (to && ts.isSourceFile(to) && p.files.includes(to))
				found.push(to);
		};
		const used = this.used(file, metadata);
		const { verbatimModuleSyntax } = p.options;
		for (const statement of file.statements) {
			if (ts.isImportDeclaration(statement)) {
				const clause = statement.importClause;
				if (clause?.isTypeOnly) continue;
				const bound = clause?.namedBindings;
				const names = [
					clause?.name,
					...(bound && ts.isNamedImports(bound)
						? bound.elements
								.filter((one) => !one.isTypeOnly)
								.map((one) => one.name)
						: [bound?.name]),
				];
				if (
					!clause ||
					verbatimModuleSyntax ||
					names.some((name) => name && used.has(name.text))
				)
					target(statement.moduleSpecifier);
			} else if (ts.isExportDeclaration(statement)) {
				if (!statement.isTypeOnly) target(statement.moduleSpecifier);
			} else if (
				ts.isImportEqualsDeclaration(statement) &&
				ts.isExternalModuleReference(statement.moduleReference)
			)
				target(statement.moduleReference.expression);
		}
		return found;
	}

	/** The names a file uses as values, and those its decorators' metadata has. */
	private used(file: TS.SourceFile, metadata: boolean): Set<string> {
		const { p } = this;
		const { ts } = p;
		const names = new Set<string>();
		const typed = (node: TS.TypeNode | undefined): void => {
			if (!node || !ts.isTypeReferenceNode(node)) return;
			let name: TS.Node = node.typeName;
			while (ts.isQualifiedName(name)) name = name.left;
			const declared = p.declarationOf(node.typeName as TS.Identifier);
			// An interface is no value: its import goes.
			if (
				declared &&
				!ts.isInterfaceDeclaration(declared) &&
				!ts.isTypeAliasDeclaration(declared)
			)
				names.add(name.getText());
		};
		p.walk(file, (node) => {
			if (ts.isImportDeclaration(node)) return false;
			if (
				ts.isInterfaceDeclaration(node) ||
				ts.isTypeAliasDeclaration(node) ||
				(ts.isHeritageClause(node) &&
					node.token === ts.SyntaxKind.ImplementsKeyword) ||
				(ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node))
			)
				return false;
			if (metadata && ts.isClassDeclaration(node))
				for (const member of [node, ...node.members]) {
					const parameters =
						ts.isMethodDeclaration(member) ||
						ts.isConstructorDeclaration(member)
							? [...member.parameters]
							: [];
					const owner = ts.isConstructorDeclaration(member)
						? node
						: member;
					if (
						[owner, ...parameters].every(
							(one) => p.allDecorators(one).length === 0,
						)
					)
						continue;
					for (const { type } of parameters) typed(type);
					if (
						ts.isPropertyDeclaration(member) ||
						ts.isMethodDeclaration(member)
					)
						typed(member.type);
				}
			if (ts.isIdentifier(node)) names.add(node.text);
			if (
				ts.isCallExpression(node) &&
				(node.expression.kind === ts.SyntaxKind.ImportKeyword ||
					node.expression.getText() === "require") &&
				node.arguments[0]
			) {
				const to = p.checker.getSymbolAtLocation(node.arguments[0])
					?.declarations?.[0];
				if (to && ts.isSourceFile(to)) this.late.add(to);
			}
			return true;
		});
		return names;
	}
}
