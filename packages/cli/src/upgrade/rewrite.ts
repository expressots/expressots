/**
 * What the modules that can move become in v5: injection, providers,
 * modules, events and life cycle here, controllers in `routes.ts`, guard and
 * interceptor classes in `guards.ts`. Each rewrite makes text edits; none is
 * written, and `proof.ts` checks them together. The application follows in
 * `application.ts`: whole, or beside v4's class while modules stay there.
 */

import type TS from "typescript";
import { type Application, ApplicationRewrite } from "./application";
import { unnamedTargets } from "./by-hand";
import type { ClassRules, Report } from "./class-rules";
import { type Class, type Classes, PROVIDE, type Token } from "./classes";
import { type Comment, FileEdits } from "./edits";
import { AroundRoutes } from "./guards";
import { PLAIN } from "./names";
import { specifier } from "./paths";
import type { Project } from "./project";
import { V5_BESIDE_V4 } from "./project-files";
import { Routes } from "./routes";

/** A module that moves. */
export interface Moving {
	name: string;
	/** `CreateModule([…])`. */
	node: TS.Node;
	listed: ReadonlySet<Class>;
	classes: ReadonlySet<Class>;
	report: Report;
}

/** Around the modules: what `configContainer()` was given. */
export interface Around {
	/** The class that extends `AppExpress`. */
	app: Class;
	/** What the application becomes. */
	application: Application;
	/** v4's authenticator, which is not rewritten and which v5 cannot make. */
	authProvider?: Class;
	/** For what concerns every module. */
	report: Report;
	/** Whether the application denies by default, so an open route says so. */
	authenticates: boolean;
	/** Routes that only a middleware v5 does not run kept closed: they never say `public`. */
	closed: ReadonlySet<TS.Node>;
	/** Every class of a module, whether it moves or not. */
	reached: ReadonlySet<Class>;
	/** `combineModules()` calls whose modules all move. */
	combined: ReadonlyArray<TS.CallExpression>;
	/** `Array<ContainerModule>` on a list whose modules all move. */
	listTypes: ReadonlyArray<TS.TypeNode>;
	/** Code beside the classes that stays v4's: its modules, and lists that keep one. */
	staying: ReadonlyArray<TS.Node>;
}

const V5 = V5_BESIDE_V4;

/** v4's names that keep their place in the code and change their import. */
const RENAMED: Readonly<Record<string, string>> = {
	EventEmitter: "EventEmitter",
	IEventHandler: "EventHandler",
	IBootstrap: "Bootstrap",
	IShutdown: "Shutdown",
	Principal: "Principal",
	IGuard: "Guard",
	GuardContext: "GuardContext",
	IInterceptor: "Interceptor",
	ExecutionContext: "InterceptorContext",
};
/** v4 sorts a handler with no priority, or with 0, as this. */
const V4_PRIORITY = 100;
const LINE_WIDTH = 80;

/** One use of a name imported from v4. */
interface Reference {
	/** The name, or `core.name` for a namespace. */
	node: TS.Node;
	name: string;
	/** The import it goes through. */
	through: TS.ImportSpecifier | TS.NamespaceImport;
}

/** What one file needs from v5, and what it still uses of v4. */
export interface FilePlan {
	edits: FileEdits;
	/** v5's names, and whether only a type needs them. */
	needs: Map<string, { typeOnly: boolean }>;
	/** Classes of the project it did not import. */
	classes: Map<string, { from: TS.SourceFile; isDefault: boolean }>;
	/** Names of other packages it did not import, and from where. */
	packages: Map<string, string>;
	/** Local names the new text uses again. */
	reused: Set<string>;
	/** Uses that now go through v5's import, with no edit of their own. */
	moved: Set<TS.Node>;
	/** Ranges whose text is gone: an import only they used goes too. */
	removed: Array<[start: number, end: number]>;
	report: Report;
}

export class Rewrite {
	private readonly plans = new Map<TS.SourceFile, FilePlan>();
	private readonly moving = new Set<Class>();
	/** Files that hold code of both versions once `edits` is applied. */
	readonly unfinished = new Set<TS.SourceFile>();
	/** New files, by name, and edits of files that only name the application. */
	created: ReadonlyMap<string, string> = new Map();
	private renamed: ReadonlyMap<TS.SourceFile, FileEdits> = new Map();
	/** A class could not be rewritten, so its names of v4's are left. */
	private isRefused = false;
	/** Files whose every v4 name `imports()` has looked at. */
	private readonly looked = new Set<TS.SourceFile>();
	private given?: Map<TS.Node, Array<Class>>;
	private readonly routes: Routes;
	private readonly wrappers: AroundRoutes;

	constructor(
		private readonly p: Project,
		private readonly classes: Classes,
		private readonly modules: ReadonlyArray<Moving>,
		readonly around: Around,
		rules: ClassRules,
	) {
		this.routes = new Routes(
			p,
			classes,
			rules,
			around.authenticates,
			around.closed,
			this,
		);
		this.wrappers = new AroundRoutes(p, classes, this);
	}

	/** The edits of every module together: a file may serve two. */
	run(): Map<TS.SourceFile, FileEdits> {
		for (const { classes } of this.modules)
			for (const node of classes) this.moving.add(node);
		const done = new Set<Class>();
		for (const module of this.modules) {
			this.module(module);
			for (const node of module.classes) {
				if (done.has(node)) continue;
				done.add(node);
				this.plan(node, module.report);
				// An event or a base class moves along; nothing makes it.
				if (module.listed.has(node) || this.classes.isMade(node))
					this.class(node, module);
				else if (this.classes.injectableBases.has(node))
					for (const { node: at } of this.p.v4(node, "injectable"))
						this.removeDecorator(at, node, this.plan(node));
			}
		}
		for (const call of this.around.combined) this.combine(call);
		// A file may have no more than a list, whose type changes.
		for (const type of this.around.listTypes) this.plan(type);
		const app = new ApplicationRewrite(
			this.p,
			this.around.app,
			this.around.application,
			this,
		);
		app.run();
		this.created = app.created;
		this.renamed = app.renamed;
		for (const [file, plan] of this.plans) this.imports(file, plan);
		if (!this.isRefused) {
			for (const module of this.modules) this.helpers(module);
			this.byHand();
		}
		const edits = new Map<TS.SourceFile, FileEdits>();
		for (const [file, plan] of this.plans)
			if (!plan.edits.isEmpty) edits.set(file, plan.edits);
		for (const [file, edit] of this.renamed) edits.set(file, edit);
		return edits;
	}

	/** Whether a class is v5's after this. */
	moves(node: Class): boolean {
		return this.moving.has(node);
	}

	/** What a file becomes so far, if anything. */
	planned(file: TS.SourceFile): FilePlan | undefined {
		return this.plans.get(file);
	}

	plan(node: TS.Node, report = this.around.report): FilePlan {
		const file = node.getSourceFile();
		let plan = this.plans.get(file);
		if (!plan)
			this.plans.set(
				file,
				(plan = {
					edits: new FileEdits(this.p.ts, file),
					needs: new Map(),
					classes: new Map(),
					packages: new Map(),
					reused: new Set(),
					moved: new Set(),
					removed: [],
					report,
				}),
			);
		return plan;
	}

	/** The name a file calls one of v5's by, which is imported if it is not yet. */
	v5(plan: FilePlan, name: string, typeOnly = false): string {
		for (const { node, isType } of this.v5Imports(plan.edits.file))
			if ((node.propertyName ?? node.name).text === name)
				if (typeOnly || !isType) return node.name.text;
		const known = plan.needs.get(name);
		plan.needs.set(name, {
			typeOnly: typeOnly && (known?.typeOnly ?? true),
		});
		return name;
	}

	/**
	 * What a file calls a value of a package by: `importedAs(file, "zod",
	 * "z")` is `z` in `import * as z from "zod"` too.
	 */
	importedAs(
		file: TS.SourceFile,
		module: string,
		name: string,
	): TS.Identifier | undefined {
		const { ts } = this.p;
		for (const { moduleSpecifier, importClause } of this.importsOf(file)) {
			if ((moduleSpecifier as TS.StringLiteral).text !== module) continue;
			const named = importClause!.namedBindings;
			if (named && ts.isNamedImports(named)) {
				const found = named.elements.find(
					(one) => (one.propertyName ?? one.name).text === name,
				);
				if (found) return found.name;
			} else if (module === "zod" && named) return named.name;
			if (module === "zod" && importClause!.name)
				return importClause!.name;
		}
		return undefined;
	}

	/** The name a file calls a package's by, which is imported if it is not yet. */
	fromPackage(
		plan: FilePlan,
		module: string,
		name: string,
		isType = false,
	): string {
		const { ts } = this.p;
		const { edits } = plan;
		const known = this.importedAs(edits.file, module, name);
		if (!known) {
			plan.packages.set(name, module);
			return name;
		}
		if (isType) return known.text;
		// `import type { z }` has no value: the `type` goes.
		for (
			let at: TS.Node = known;
			!ts.isImportDeclaration(at);
			at = at.parent
		)
			if (
				(ts.isImportClause(at) || ts.isImportSpecifier(at)) &&
				at.isTypeOnly &&
				!edits.covers(at.getStart())
			)
				edits.replace(
					at.getStart(),
					at.getStart() + /^type\s+/.exec(at.getText())![0].length,
					"",
				);
		return known.text;
	}

	private v5Imports(
		file: TS.SourceFile,
	): Array<{ node: TS.ImportSpecifier; isType: boolean }> {
		return this.importsOf(file).flatMap((declaration) => {
			const clause = declaration.importClause!;
			const named = clause.namedBindings;
			return (declaration.moduleSpecifier as TS.StringLiteral).text ===
				V5 &&
				named &&
				this.p.ts.isNamedImports(named)
				? named.elements.map((node) => ({
						node,
						isType: clause.isTypeOnly || node.isTypeOnly,
					}))
				: [];
		});
	}

	private importsOf(file: TS.SourceFile): Array<TS.ImportDeclaration> {
		const { ts } = this.p;
		return file.statements.filter(
			(one): one is TS.ImportDeclaration =>
				ts.isImportDeclaration(one) &&
				one.importClause !== undefined &&
				ts.isStringLiteral(one.moduleSpecifier),
		);
	}

	// ── Modules ────────────────────────────────────────────────────────

	private module(module: Moving): void {
		const { p } = this;
		const { ts } = p;
		const call = module.node as TS.CallExpression;
		const plan = this.plan(call, module.report);
		plan.edits.replace(
			call.expression.getStart(),
			call.expression.end,
			this.v5(plan, "createModule"),
		);
		// `: ContainerModule` is what v4's gives; v5's needs no type.
		const { parent } = call;
		if (
			ts.isVariableDeclaration(parent) &&
			parent.type &&
			ts.isTypeReferenceNode(parent.type) &&
			p.origin(parent.type.typeName)?.name === "ContainerModule"
		)
			plan.edits.replace(parent.name.end, parent.type.end, "");
		const missing = this.unlisted(module);
		const list = call.arguments[0] && p.valueOf(call.arguments[0]);
		if (list && ts.isArrayLiteralExpression(list))
			this.withoutProvider(list, module.report);
		if (missing.length > 0 && list && ts.isArrayLiteralExpression(list))
			this.list(list, missing, module.report);
	}

	/**
	 * What v5 would not find by its import, as v4 does: event handlers, and
	 * classes with `bootstrap()` or `shutdown()` that nothing injects.
	 */
	private unlisted(module: Moving): Array<Class> {
		const { p, classes } = this;
		const listed = (node: Class): boolean =>
			this.modules.some((one) => one.listed.has(node));
		const reached = new Set<Class>();
		const waiting = this.modules.flatMap((one) => [
			...one.listed,
			...[...one.classes].filter(
				(node) =>
					classes.isHandler(node) ||
					classes.guards.has(node) ||
					classes.interceptors.has(node),
			),
		]);
		for (let node = waiting.pop(); node; node = waiting.pop()) {
			if (reached.has(node)) continue;
			reached.add(node);
			for (const { token, node: at } of classes.injections(node))
				// A parameter that is no field goes, and what it injects with it.
				if (
					token.kind === "class" &&
					(p.ts.isPropertyDeclaration(at) ||
						p.ts.isParameterPropertyDeclaration(at, at.parent))
				)
					waiting.push(classes.providerOf(token.class));
		}
		const first = (node: Class): boolean =>
			this.modules.find((one) => one.classes.has(node)) === module;
		return [...module.classes].filter(
			(node) =>
				!listed(node) &&
				first(node) &&
				(classes.isHandler(node) ||
					(classes.isMade(node) &&
						!reached.has(node) &&
						["bootstrap", "shutdown"].some((name) =>
							classes.method(node, name),
						))),
		);
	}

	/** v5 gets its own authenticator, and must not make v4's. */
	private withoutProvider(
		list: TS.ArrayLiteralExpression,
		report: Report,
	): void {
		const { authProvider } = this.around;
		const { elements } = list;
		const index = elements.findIndex(
			(one) => authProvider && this.p.classOf(one) === authProvider,
		);
		if (index < 0) return;
		const plan = this.plan(list, report);
		const next = elements[index + 1];
		const before = elements[index - 1];
		const start = next || !before ? elements[index].getStart() : before.end;
		const end = next ? next.getStart() : elements[index].end;
		plan.edits.replace(start, end, "");
		plan.removed.push([start, end]);
	}

	private list(
		list: TS.ArrayLiteralExpression,
		missing: ReadonlyArray<Class>,
		report: Report,
	): void {
		const file = list.getSourceFile();
		const plan = this.plan(list, report);
		const { edits } = plan;
		const names = missing.map((node) => this.imported(node, file, plan));
		const last = list.elements[list.elements.length - 1];
		if (!last) return edits.insert(list.getStart() + 1, names.join(", "));
		const oneLine = !file.text.slice(last.end, list.end).includes("\n");
		const between = oneLine
			? ", "
			: `,${edits.newline}${edits.indent(last.getStart())}`;
		edits.insert(last.end, names.map((name) => between + name).join(""));
	}

	/** A class of the project by its name in a file, which imports it if it does not yet. */
	imported(node: Class, file: TS.SourceFile, plan: FilePlan): string {
		const { p } = this;
		const { ts } = p;
		const name = p.name(node);
		if (node.getSourceFile() === file) return name;
		for (const { importClause } of this.importsOf(file)) {
			const named = importClause!.namedBindings;
			for (const one of [
				importClause!.name,
				...(named && ts.isNamedImports(named)
					? named.elements.map((element) => element.name)
					: []),
			])
				if (one && p.classOf(one) === node) return one.text;
		}
		plan.classes.set(name, {
			from: node.getSourceFile(),
			isDefault:
				node.modifiers?.some(
					({ kind }) => kind === ts.SyntaxKind.DefaultKeyword,
				) ?? false,
		});
		return name;
	}

	private combine(call: TS.CallExpression): void {
		const plan = this.plan(call, this.modules[0].report);
		const name = this.v5(plan, "combineModules");
		if (call.expression.getText() === name) plan.moved.add(call.expression);
		else
			plan.edits.replace(
				call.expression.getStart(),
				call.expression.end,
				name,
			);
	}

	// ── Classes ────────────────────────────────────────────────────────

	private class(node: Class, module: Moving): void {
		const plan = this.plan(node, module.report);
		this.provider(node, plan, module);
		this.handler(node, plan);
		if (this.classes.controllers.has(node))
			this.routes.controller(node, plan);
		if (this.classes.guards.has(node)) this.wrappers.guard(node, plan);
		if (this.classes.interceptors.has(node))
			this.wrappers.interceptor(node, plan);
		for (const member of node.members)
			if (this.p.ts.isPropertyDeclaration(member))
				this.property(member, plan);
		this.construction(node, plan, module.report);
	}

	private provider(node: Class, plan: FilePlan, module: Moving): void {
		const { p, classes } = this;
		const found = p.v4(node, ...PROVIDE);
		const once = classes.lifetime(node).scope === "application";
		const handles = classes.isHandler(node);
		for (const { node: at, origin, args } of found) {
			const token = args[0] && p.classOf(args[0]);
			const own = !token || token === node;
			// A handler lives once per application, by @onEvent alone.
			if (handles && own) {
				this.removeDecorator(at, node, plan);
				continue;
			}
			const name =
				origin.name === "provide" && once
					? "provideSingleton"
					: origin.name;
			plan.edits.replace(
				at.getStart(),
				at.end,
				`@${this.v5(plan, name)}(${own ? "" : args[0].getText()})`,
				{ above: node.getStart() },
			);
		}
		// v5 makes a listed class that says nothing once per request. What
		// can live as long as the application says so, as with @provide().
		if (
			found.length === 0 &&
			once &&
			module.listed.has(node) &&
			!handles &&
			!classes.controllers.has(node) &&
			!p.decorators(node).some(({ origin }) => origin.api === "v5")
		)
			plan.edits.insert(
				node.getStart(),
				`@${this.v5(plan, "provideSingleton")}()${plan.edits.newline}${plan.edits.indent(node.getStart())}`,
			);
	}

	/** Add a line before a member or a statement, and the comments above it. */
	before(node: TS.Node, line: string, { edits }: FilePlan): void {
		const start = node.getStart();
		const isAlone = edits.isBlank(edits.lineStart(start), start);
		edits.insert(
			this.withComments(node),
			line + (isAlone ? edits.newline + edits.indent(start) : " "),
			start,
		);
	}

	/** Take a member away with its lines, and one empty line by it. */
	removeMember(member: TS.ClassElement, owner: Class, plan: FilePlan): void {
		const { edits } = plan;
		const start = member.getStart();
		if (
			!edits.isBlank(edits.lineStart(start), start) ||
			!edits.isBlank(member.end, edits.lineEnd(member.end))
		)
			return edits.replace(start, member.end, "");
		let from = edits.lineStart(start);
		let to = edits.lineEnd(member.end);
		// A comment above it stays where it is.
		if (this.withComments(member) !== start)
			return edits.replace(from, to, "");
		const after = edits.lineEnd(to);
		if (edits.isBlank(to, after)) to = after;
		else if (member === owner.members[owner.members.length - 1]) {
			const before = edits.lineStart(from - 1);
			if (edits.isBlank(before, from)) from = before;
		}
		edits.replace(from, to, "");
	}

	/** Take a decorator away, up to what follows it. */
	removeDecorator(
		decorator: TS.Decorator,
		owner: Class | TS.PropertyDeclaration | TS.MethodDeclaration,
		plan: FilePlan,
	): void {
		const next = [
			...(owner.modifiers ?? []),
			...(owner.name ? [owner.name] : []),
		]
			.map((one) => one.getStart())
			.find((start) => start >= decorator.end);
		plan.edits.replace(decorator.getStart(), next ?? decorator.end, "", {
			above: owner.getStart(),
		});
	}

	private handler(node: Class, plan: FilePlan): void {
		const { p, classes } = this;
		for (const { node: at, args } of p.v4(node, "OnEvent")) {
			const event = p.classOf(args[0]);
			// v4 runs a handler without a priority as 100, v5 as 0: written
			// out where another handler has one, so the order stays.
			const ordered = (event ? (classes.handlers.get(event) ?? []) : [])
				.flatMap((other) => p.v4(other, "OnEvent"))
				.some(
					(other) =>
						p.classOf(other.args[0]) === event &&
						this.priority(other.args[1]) !== 0,
				);
			const options =
				this.priority(args[1]) !== 0
					? `, ${args[1].getText()}`
					: ordered
						? `, { priority: ${V4_PRIORITY} }`
						: "";
			plan.edits.replace(
				at.getStart(),
				at.end,
				`@${this.v5(plan, "onEvent")}(${args[0].getText()}${options})`,
				{ above: node.getStart() },
			);
		}
	}

	private priority(options: TS.Expression | undefined): number {
		const value = this.p.literal(options) as
			{ priority?: number } | undefined;
		return value?.priority ?? 0;
	}

	// ── Injection ──────────────────────────────────────────────────────

	/** `@inject(X) private x: X;` */
	private property(node: TS.PropertyDeclaration, plan: FilePlan): void {
		const { p } = this;
		const { edits } = plan;
		const [inject] = p.v4(node, "inject");
		if (!inject) return;
		const above = node.getStart();
		for (const decorator of p.v4(node, "inject", "optional"))
			this.removeDecorator(decorator.node, node, plan);
		const { value, typed } = this.injected(node, inject.args[0], plan);
		const mark = node.exclamationToken;
		const end =
			node.initializer?.end ??
			node.type?.end ??
			mark?.end ??
			node.questionToken?.end ??
			node.name.end;
		if (typed) {
			if (mark) edits.replace(mark.getStart(), mark.end, "", { above });
			edits.replace(node.type!.end, end, ` = ${value}`, { above });
		} else edits.replace(node.name.end, end, ` = ${value}`, { above });
	}

	/** What a field is given, and whether it still needs its type written. */
	private injected(
		node: TS.PropertyDeclaration | TS.ParameterDeclaration,
		named: TS.Expression,
		plan: FilePlan,
	): { value: string; typed: boolean } {
		const { p } = this;
		const { ts } = p;
		const token = this.classes.token(named);
		const optional = p.v4(node, "optional").length > 0;
		const text = named.getText();
		const root = /^[\w$]+/.exec(text)?.[0];
		// The type goes where it says again what `inject()` gives. For a
		// generic class, `inject()` has to be told: `inject<Repo<User>>(Repo)`.
		const parts =
			node.type && ts.isUnionTypeNode(node.type)
				? node.type.types.filter(
						({ kind }) => kind !== ts.SyntaxKind.UndefinedKeyword,
					)
				: node.type
					? [node.type]
					: [];
		const says = parts.length === 1 ? parts[0] : undefined;
		const again =
			says !== undefined &&
			(optional || says === node.type) &&
			ts.isTypeReferenceNode(says) &&
			ts.isIdentifier(says.typeName) &&
			same(this.classes.token(says.typeName), token);
		const generic =
			again && (says as TS.TypeReferenceNode).typeArguments
				? `<${this.written(says, plan)}>`
				: "";

		let value: string;
		if (token.kind === "framework" && token.name === "Logger") {
			// Nothing provides v4's Logger in v5, and it needs nothing.
			value = `new ${text}()`;
			if (root) plan.reused.add(root);
		} else {
			const name =
				token.kind === "framework" ? this.v5(plan, token.name) : text;
			value = `${this.v5(plan, "inject")}${generic}(${name}${optional ? ", { optional: true }" : ""})`;
		}

		return { value, typed: node.type !== undefined && !again };
	}

	/** `constructor(@inject(X) private readonly x: X) {}` */
	private construction(node: Class, plan: FilePlan, report: Report): void {
		const { p, classes } = this;
		const { ts } = p;
		const { edits } = plan;
		const constructor = classes.constructorOf(node);
		if (!constructor?.body || constructor.parameters.length === 0) return;
		const closing = constructor
			.getChildren()
			.find(({ kind }) => kind === ts.SyntaxKind.CloseParenToken)!;
		const comments = this.byParameter(constructor, closing, edits);

		const fields: Array<{ lines: Array<string>; from: number }> = [];
		for (const parameter of constructor.parameters) {
			if (parameter.initializer || parameter.dotDotDotToken) {
				this.isRefused = true;
				report(
					"blocked",
					"unknown-code",
					parameter,
					`The parameter \`${parameter.name.getText()}\` in the constructor of ${p.name(node)} ${parameter.initializer ? "has a default value" : "takes the rest of the arguments"}. v5 creates a class with no arguments.`,
					"Inject one class for each parameter, with no default.",
				);
				return;
			}
			// One that is no field and that nothing reads has no use in v5.
			if (!ts.isParameterPropertyDeclaration(parameter, constructor))
				continue;
			const [inject] = p.v4(parameter, "inject");
			const named =
				inject?.args[0] ??
				((parameter.type as TS.TypeReferenceNode)
					.typeName as TS.Identifier);
			const { value, typed } = this.injected(parameter, named, plan);
			const modifiers = (parameter.modifiers ?? [])
				.filter((one) => !ts.isDecorator(one))
				.map((one) => `${one.getText()} `)
				.join("");
			const type = typed
				? `${parameter.questionToken ? "?" : ""}: ${this.written(parameter.type!, plan)}`
				: "";
			const own = comments.get(parameter) ?? [];
			for (const comment of own) edits.keep(comment);
			fields.push({
				from: parameter.getStart(),
				lines: [
					...own.map((comment) => comment.text),
					`${modifiers}${parameter.name.getText()}${type} = ${value}${edits.semicolon}`,
				],
			});
		}

		const start = constructor.getStart();
		const alone = edits.isBlank(edits.lineStart(start), start);
		const between = alone ? edits.newline + edits.indent(start) : " ";
		const isEmpty = constructor.body.statements.length === 0;
		// A field's first value may read what is injected, so what is
		// injected comes before the first field that has one.
		const reader = node.members.find(
			(member) =>
				member.end <= start &&
				ts.isPropertyDeclaration(member) &&
				member.initializer &&
				!edits.covers(member.name.getStart()) &&
				p.v4(member, "inject").length === 0 &&
				!member.modifiers?.some(
					({ kind }) => kind === ts.SyntaxKind.StaticKeyword,
				),
		);
		const isMoved = reader !== undefined || !isEmpty;
		const at = this.withComments(reader ?? constructor);
		// Before the constructor itself, with an empty line between.
		const tail = !reader && alone ? edits.newline + between : between;
		if (isMoved)
			fields.forEach(({ lines, from }, index) =>
				edits.insert(
					at,
					lines.join(between) +
						(index < fields.length - 1 ? between : tail),
					from,
				),
			);
		if (!isEmpty) {
			edits.replace(constructor.parameters.pos, closing.getStart(), "", {
				above: start,
			});
			return;
		}
		if (isMoved || fields.length === 0) {
			// The constructor goes, with its lines and one empty line by it.
			let from = isMoved ? this.withComments(constructor) : start;
			let to = constructor.end;
			if (alone && edits.isBlank(to, edits.lineEnd(to))) {
				from = edits.lineStart(from);
				to = edits.lineEnd(to);
				const before = edits.lineStart(from - 1);
				if (from > 0 && edits.isBlank(before, from)) from = before;
			}
			edits.replace(from, to, "", { above: isMoved ? at : from });
			return;
		}
		// In its place: one edit for each field, so an error in one is
		// reported at its parameter.
		edits.replace(start, constructor.end, "", { above: start });
		fields.forEach(({ lines, from }, index) =>
			edits.insert(
				start,
				(index > 0 ? between : "") + lines.join(between),
				from,
			),
		);
	}

	/** A type or a value written again in another place, with v5's names in it. */
	written(type: TS.Node, plan: FilePlan): string {
		const { p } = this;
		let text = type.getText();
		for (const comment of plan.edits.comments(type.getStart(), type.end))
			plan.edits.keep(comment);
		const names: Array<TS.Identifier> = p.ts.isIdentifier(type)
			? [type]
			: [];
		p.walk(type, (node) => {
			if (p.ts.isIdentifier(node)) names.push(node);
		});
		for (const node of names.reverse()) {
			const name = p.origin(node)?.name;
			const becomes = name && RENAMED[name];
			if (!becomes) {
				plan.reused.add(node.text);
				continue;
			}
			const at = node.getStart() - type.getStart();
			text =
				text.slice(0, at) +
				this.v5(plan, becomes, true) +
				text.slice(at + node.text.length);
		}
		return text;
	}

	/** Where a member starts, with the comments above it. */
	private withComments(member: TS.Node): number {
		const { ts } = this.p;
		const { text } = member.getSourceFile();
		return (
			ts.getLeadingCommentRanges(text, member.pos)?.[0]?.pos ??
			member.getStart()
		);
	}

	/** The comments of a parameter list, by the parameter each is about. */
	private byParameter(
		constructor: TS.ConstructorDeclaration,
		closing: TS.Node,
		edits: FileEdits,
	): Map<TS.ParameterDeclaration, Array<Comment>> {
		const line = (position: number): number =>
			edits.file.getLineAndCharacterOfPosition(position).line;
		const { parameters } = constructor;
		const found = new Map<TS.ParameterDeclaration, Array<Comment>>();
		for (const comment of edits.comments(
			parameters.pos,
			closing.getStart(),
		)) {
			const beside = [...parameters]
				.reverse()
				.find(
					(one) =>
						one.end <= comment.pos &&
						line(one.end) === line(comment.pos),
				);
			const owner =
				beside ??
				parameters.find((one) => one.end >= comment.pos) ??
				parameters[parameters.length - 1];
			found.set(owner, [...(found.get(owner) ?? []), comment]);
		}
		return found;
	}

	// ── Names and imports ──────────────────────────────────────────────

	/** Every use of a name imported from v4 in a file. */
	private references(file: TS.SourceFile): Array<Reference> {
		const { p } = this;
		const { ts, checker } = p;
		const found: Array<Reference> = [];
		p.walk(file, (node) => {
			if (ts.isImportDeclaration(node)) return false;
			if (!ts.isIdentifier(node)) return true;
			const symbol = ts.isExportSpecifier(node.parent)
				? checker.getExportSpecifierLocalTargetSymbol(node.parent)
				: ts.isShorthandPropertyAssignment(node.parent)
					? checker.getShorthandAssignmentValueSymbol(node.parent)
					: checker.getSymbolAtLocation(node);
			const through = symbol?.declarations?.[0];
			if (!through || through.getSourceFile() !== file) return true;
			if (ts.isImportSpecifier(through)) {
				const origin = p.origin(through.name);
				if (origin?.api === "v4")
					found.push({ node, name: origin.name, through });
			} else if (ts.isNamespaceImport(through)) {
				const access = node.parent;
				const origin =
					ts.isPropertyAccessExpression(access) &&
					access.expression === node
						? p.origin(access)
						: undefined;
				if (origin?.api === "v4")
					found.push({ node: access, name: origin.name, through });
			}
			return true;
		});
		return found;
	}

	private isType(node: TS.Node): boolean {
		const { ts } = this.p;
		for (let at = node; at.parent; at = at.parent) {
			const { parent } = at;
			if (ts.isHeritageClause(parent))
				return (
					parent.token === ts.SyntaxKind.ImplementsKeyword ||
					ts.isInterfaceDeclaration(parent.parent)
				);
			if (
				ts.isTypeNode(parent) &&
				!ts.isExpressionWithTypeArguments(parent)
			)
				return true;
			if (ts.isStatement(parent) || ts.isClassElement(parent))
				return ts.isTypeAliasDeclaration(parent);
		}
		return false;
	}

	/** Move the names that change their import, and write the file's imports. */
	private imports(file: TS.SourceFile, plan: FilePlan): void {
		const { p, around } = this;
		const { edits } = plan;
		const references = this.references(file);
		// Code beside the classes moves with them, unless the file also has
		// a class that stays.
		const { stays } = around.application;
		const staying =
			around.app.getSourceFile() === file && stays
				? around.app
				: this.classes.all.find(
						(node) =>
							node !== around.app &&
							node.getSourceFile() === file &&
							!this.moving.has(node),
					);
		const left = around.staying.filter(
			(one) => one.getSourceFile() === file,
		);
		if (!staying && left.length === 0) this.looked.add(file);
		const moves = (node: TS.Node): boolean => {
			if (left.some(({ pos, end }) => pos <= node.pos && node.end <= end))
				return false;
			if (!staying) return true;
			for (let at = node; at; at = at.parent)
				if (p.ts.isClassDeclaration(at) && this.moving.has(at))
					return true;
			return false;
		};
		const gone = new Set<TS.Node>();
		for (const { node, name } of references) {
			const start = node.getStart();
			if (edits.covers(start) || plan.moved.has(node)) {
				gone.add(node);
				continue;
			}
			const becomes =
				name === "ContainerModule" &&
				around.listTypes.some(
					(type) =>
						type.getSourceFile() === file &&
						type.pos <= start &&
						start < type.end,
				)
					? "ModuleRecord"
					: moves(node)
						? RENAMED[name]
						: undefined;
			if (becomes === undefined || p.ts.isExportSpecifier(node.parent)) {
				if (PLAIN.has(name)) continue;
				this.unfinished.add(file);
				if (this.isRefused || !moves(node)) continue;
				if (this.isType(node))
					plan.report(
						"blocked",
						"unknown-code",
						node,
						`${name} is a type of v4's, which has no v5 form upgrade knows.`,
						"Take it out, or write the type the code needs in its place.",
					);
				else
					plan.report(
						"blocked",
						"unknown-code",
						node,
						`upgrade does not know this use of ${name}, which would stay v4's among v5 code.`,
						"Use it where v4's own examples do, as a decorator or in its list, or take it out.",
					);
				continue;
			}
			const local = this.v5(plan, becomes, this.isType(node));
			if (local !== node.getText()) edits.replace(start, node.end, local);
			gone.add(node);
		}

		// An import stays while one use of it does.
		const used = new Set<TS.Node>();
		const kept = new Set<TS.Node>();
		for (const { node, through } of references) {
			used.add(through);
			if (!gone.has(node) || plan.reused.has(through.name.text))
				kept.add(through);
		}
		const both = [...kept].find((node) =>
			plan.needs.has((node as TS.ImportSpecifier).name.text),
		) as TS.ImportSpecifier | undefined;
		if (both) {
			const name = staying ? p.name(staying) : "Other code";
			const why =
				staying &&
				staying !== around.app &&
				!around.reached.has(staying)
					? `no module lists or injects ${name}, so it is left alone`
					: `${name} in it stays on v4`;
			plan.report(
				"blocked",
				"shared-class",
				references.find(
					({ node, through }) => through === both && !gone.has(node),
				)?.node ?? both,
				`${p.path(file)} needs \`${both.name.text}\` of both versions: ${why}, and the rest moves.`,
				`Move ${staying === around.app ? "the classes and lists beside it" : staying ? name : "what does not belong to the module"} to a file of its own${why.startsWith("no") ? ", or delete it if nothing uses it" : ""}.`,
			);
			return;
		}
		const swept = this.swept(file, plan);
		// One that was not used goes where its name is needed, and with the
		// application: it would keep v4's packages for nothing.
		this.writeImports(file, plan, (node) =>
			used.has(node)
				? !kept.has(node)
				: swept.has(node) ||
					(p.ts.isImportSpecifier(node) &&
						(!stays || plan.needs.has(node.name.text)) &&
						p.origin(node.name)?.api === "v4"),
		);
	}

	/**
	 * v4's names in code that moving classes use, or that is given one of
	 * them, in any file: `lock(StaffController)`, which calls
	 * `RequireRoles()` on it. Left there, it would do nothing in v5.
	 */
	private helpers(module: Moving): void {
		const { p, around } = this;
		const { ts, checker } = p;
		const seen = new Set<TS.Node>();
		const told = new Set<string>();
		const visit = (node: TS.Node): boolean => {
			if (ts.isImportDeclaration(node) || ts.isTypeAliasDeclaration(node))
				return false;
			if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node))
				return false;
			if (
				ts.isHeritageClause(node) &&
				node.token === ts.SyntaxKind.ImplementsKeyword
			)
				return false;
			if (ts.isInterfaceDeclaration(node)) return false;
			if (ts.isIdentifier(node)) {
				this.helperName(node, module, told);
				follow(node);
			}
			return true;
		};
		const follow = (node: TS.Identifier): void => {
			let declared = ts.isShorthandPropertyAssignment(node.parent)
				? checker.getShorthandAssignmentValueSymbol(node.parent)
						?.declarations?.[0]
				: undefined;
			if (!declared || ts.isImportSpecifier(declared))
				declared = p.declarationOf(node);
			if (declared && ts.isShorthandPropertyAssignment(declared))
				declared =
					checker.getShorthandAssignmentValueSymbol(declared)
						?.valueDeclaration ?? declared;
			while (
				declared &&
				(ts.isBindingElement(declared) ||
					ts.isObjectBindingPattern(declared) ||
					ts.isArrayBindingPattern(declared))
			)
				declared = declared.parent as TS.Declaration;
			if (
				!declared ||
				seen.has(declared) ||
				ts.isSourceFile(declared) ||
				!p.files.includes(declared.getSourceFile())
			)
				return;
			seen.add(declared);
			// Classes of the container have rules of their own.
			if (
				ts.isClassDeclaration(declared) &&
				(declared === around.app ||
					declared === around.authProvider ||
					this.moving.has(declared) ||
					this.classes.all.includes(declared))
			)
				return;
			// Overloads, and a function with parts added to it.
			for (const one of checker.getSymbolAtLocation(
				(declared as { name?: TS.Node }).name ?? declared,
			)?.declarations ?? [declared])
				if (visit(one)) p.walk(one, visit);
		};
		for (const node of module.classes) p.walk(node, visit);
		for (const [statement, given] of this.givers())
			if (
				given.some((one) => module.classes.has(one)) &&
				visit(statement)
			)
				p.walk(statement, visit);
	}

	/** A guard given to a class that no statement names may be for any that moves. */
	private byHand(): void {
		const { p, around } = this;
		for (const name of unnamedTargets(p, this.classes.all, [
			around.app,
			around.authProvider,
		]))
			around.report(
				"blocked",
				"unknown-code",
				name,
				`\`${name.text}\` puts a guard or an interceptor of v4 on a class, and upgrade cannot see on which. v5 does not see it, so the class would lose it.`,
				"Write the decorator on the class or the method it is for, and take this call away.",
			);
	}

	/** Code outside of classes that names one that moves: `lock(StaffController)`, in whatever file. */
	private givers(): Map<TS.Node, Array<Class>> {
		if (this.given) return this.given;
		const { p } = this;
		const { ts } = p;
		this.given = new Map();
		for (const file of p.files) {
			if (!p.isSource(file)) continue;
			for (const statement of file.statements) {
				if (
					ts.isClassDeclaration(statement) ||
					ts.isImportDeclaration(statement) ||
					ts.isExportDeclaration(statement)
				)
					continue;
				const found: Array<Class> = [];
				p.walk(statement, (node) => {
					const named = ts.isIdentifier(node) && p.classOf(node);
					if (named && this.moving.has(named)) found.push(named);
				});
				if (found.length > 0) this.given.set(statement, found);
			}
		}
		return this.given;
	}

	private helperName(
		node: TS.Identifier,
		module: Moving,
		told: Set<string>,
	): void {
		const { p } = this;
		const file = node.getSourceFile();
		const plan = this.plans.get(file);
		const { parent } = node;
		const at =
			p.ts.isPropertyAccessExpression(parent) && parent.name === node
				? parent
				: node;
		const origin = p.origin(at);
		if (origin?.api !== "v4" || PLAIN.has(origin.name)) return;
		if (
			this.looked.has(file) ||
			plan?.moved.has(at) ||
			plan?.edits.covers(at.getStart()) ||
			// The lists of modules are read by themselves.
			/^(CreateModule|combineModules|ContainerModule)$/.test(origin.name)
		)
			return;
		const key = `${file.fileName} ${origin.name}`;
		if (told.has(key)) return;
		told.add(key);
		module.report(
			"blocked",
			"unknown-code",
			at,
			`upgrade does not know this use of ${origin.name}, in code that ${module.name} uses or that is given a class of it. It would stay v4's among v5 code, and v5 does not see it.`,
			/^(Require|UseGuards|combineGuards)/.test(origin.name)
				? "It may keep callers out. Write the decorator on the class or the method it is for, and take this call away."
				: origin.name === "GuardResult"
					? "Return true or false in its place: v5 lets a caller in for true alone, so it refuses everyone for a GuardResult, also one that allows."
					: "Use it where v4's own examples do, as a decorator or in its list, or take it out.",
		);
	}

	/** Imports of other packages and files that only removed text used. */
	private swept(file: TS.SourceFile, plan: FilePlan): Set<TS.Node> {
		const { p } = this;
		const { ts } = p;
		const found = new Set<TS.Node>();
		if (plan.removed.length === 0) return found;
		const uses = new Map<string, boolean>();
		p.walk(file, (node) => {
			if (ts.isImportDeclaration(node)) return false;
			if (!ts.isIdentifier(node)) return;
			const at = node.getStart();
			const isGone = plan.removed.some(
				([start, end]) => start <= at && at < end,
			);
			uses.set(node.text, isGone && (uses.get(node.text) ?? true));
		});
		for (const { importClause } of this.importsOf(file)) {
			const named = importClause!.namedBindings;
			const nodes = named
				? ts.isNamedImports(named)
					? [...named.elements]
					: [named]
				: [importClause!];
			for (const node of nodes) {
				const { name } = node;
				if (
					name &&
					uses.get(name.text) &&
					!plan.reused.has(name.text) &&
					p.origin(name)?.api !== "v4"
				)
					found.add(node);
			}
		}
		return found;
	}

	/** `.js` where the file's own imports have it, as ESM wants. */
	suffix(file: TS.SourceFile): string {
		return this.importsOf(file).some(({ moduleSpecifier }) =>
			/^\.\.?\/.*\.js$/.test((moduleSpecifier as TS.StringLiteral).text),
		)
			? ".js"
			: "";
	}

	private writeImports(
		file: TS.SourceFile,
		plan: FilePlan,
		isGone: (node: TS.Node) => boolean,
	): void {
		const { ts } = this.p;
		const { edits } = plan;
		const { newline } = edits;
		const declarations = this.importsOf(file);
		let into = this.specifiers(plan);

		// Beside what the file imports from v5 already.
		const present = declarations.find(
			({ moduleSpecifier, importClause }) =>
				(moduleSpecifier as TS.StringLiteral).text === V5 &&
				!importClause!.isTypeOnly &&
				importClause!.namedBindings &&
				ts.isNamedImports(importClause!.namedBindings) &&
				importClause!.namedBindings.elements.length > 0,
		);
		if (present && into.length > 0) {
			const { elements } = present.importClause!
				.namedBindings as TS.NamedImports;
			const last = elements[elements.length - 1];
			const between = file.text
				.slice(elements.pos, elements[0].getStart())
				.includes("\n")
				? `,${newline}${edits.indent(last.getStart())}`
				: ", ";
			edits.insert(last.end, into.map((one) => between + one).join(""));
			into = [];
		}

		const isV4 = (declaration: TS.ImportDeclaration): boolean =>
			/^@expressots\//.test(
				(declaration.moduleSpecifier as TS.StringLiteral).text,
			);
		const model = declarations.find(isV4) ?? declarations[0];
		const added = [
			...(into.length > 0
				? [this.declaration(into, V5, plan, model)]
				: []),
			...[...new Set(plan.packages.values())].map((from) =>
				this.declaration(
					[...plan.packages.keys()]
						.filter((name) => plan.packages.get(name) === from)
						.sort(),
					from,
					plan,
					model,
				),
			),
			...this.classImports(file, plan, model),
		];
		for (const declaration of declarations) {
			const clause = declaration.importClause!;
			const named = clause.namedBindings;
			const above = declaration.getStart();
			const elements: ReadonlyArray<TS.Node> =
				named && ts.isNamedImports(named)
					? named.elements
					: named
						? [named]
						: [clause];
			const goes = elements.map(isGone);
			if (!goes.includes(true)) continue;
			if (!goes.includes(false) && named && clause.name) {
				edits.replace(clause.name.end, clause.end, "", { above });
				continue;
			}
			if (!goes.includes(false)) {
				// Its line goes to the new import, or goes.
				if (added.length > 0)
					edits.replace(
						above,
						declaration.end,
						added.splice(0).join(newline),
					);
				else
					edits.replace(...edits.linesOf(above, declaration.end), "");
				continue;
			}
			for (let index = 0; index < elements.length; index++) {
				if (!goes[index]) continue;
				const first = index;
				while (goes[index + 1]) index++;
				const next = elements[index + 1];
				if (next)
					edits.replace(
						elements[first].getStart(),
						next.getStart(),
						"",
						{ above },
					);
				else
					edits.replace(
						elements[first - 1].end,
						elements[index].end,
						"",
						{ above },
					);
			}
		}
		if (added.length === 0) return;
		const v4 = declarations.filter(isV4);
		const after =
			v4[v4.length - 1] ?? declarations[declarations.length - 1];
		if (after)
			edits.insertBehind(
				after.end,
				added.map((one) => newline + one).join(""),
			);
		else {
			const start = file.statements[0]?.getStart() ?? 0;
			edits.insert(start, added.map((one) => one + newline).join(""));
		}
	}

	private specifiers(plan: FilePlan): Array<string> {
		return [...plan.needs]
			.sort(([a], [b]) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))
			.map(([name, { typeOnly }]) => (typeOnly ? `type ${name}` : name));
	}

	/** An import in the style of the file's own. */
	private declaration(
		names: ReadonlyArray<string>,
		from: string,
		{ edits }: FilePlan,
		model: TS.ImportDeclaration | undefined,
	): string {
		const space = /\{\S/.test(model?.getText() ?? "") ? "" : " ";
		const type = names.every((name) => name.startsWith("type "));
		const list = type ? names.map((name) => name.slice(5)) : names;
		const tail = `} from ${edits.quote}${from}${edits.quote}${edits.semicolon}`;
		const head = `import ${type ? "type " : ""}{`;
		const line = `${head}${space}${list.join(", ")}${space}${tail}`;
		if (line.length <= LINE_WIDTH) return line;
		const { unit } = edits;
		return [head, ...list.map((name) => `${unit}${name},`), tail].join(
			edits.newline,
		);
	}

	private classImports(
		file: TS.SourceFile,
		plan: FilePlan,
		model: TS.ImportDeclaration | undefined,
	): Array<string> {
		const suffix = this.suffix(file);
		return [...plan.classes].map(([name, { from, isDefault }]) => {
			const path = specifier(file.fileName, from.fileName) + suffix;
			const line = this.declaration([name], path, plan, model);
			return isDefault ? line.replace(/\{ ?([\w$]+) ?\}/, "$1") : line;
		});
	}
}

function same(a: Token, b: Token): boolean {
	return (
		(a.kind === "class" && b.kind === "class" && a.class === b.class) ||
		(a.kind === "framework" && b.kind === "framework" && a.name === b.name)
	);
}
