/**
 * The project's v4 classes: what each one is, what it injects, whether it
 * keeps data, and how long v5 would keep it.
 */

import type TS from "typescript";
import { isFromPackage } from "./callees";
import type { Project } from "./project";

export type Class = TS.ClassDeclaration;

/** What a class asks the container for. */
export type Token =
	| { kind: "class"; class: Class }
	/** A class of ExpressoTS itself, as `Logger`. */
	| { kind: "framework"; name: string }
	/** A string or a symbol. */
	| { kind: "text"; text: string }
	| { kind: "unknown"; text: string };

export interface Injection {
	node: TS.Node;
	token: Token;
}

export interface Lifetime {
	scope: "application" | "request" | "transient";
	/** Why it cannot live as long as the application: the end of "AuditTrail …". */
	reason?: string;
	/** The class the reason is about, when a chain of injections leads to it. */
	cause?: Class;
}

export const PROVIDE = ["provide", "provideSingleton", "provideTransient"];
/** Fields the framework reads, not data. */
const FRAMEWORK_FIELDS = new Set(["priority", "cacheable"]);

export class Classes {
	/** Every class in the sources with a v4 decorator, by file order. */
	readonly all: Array<Class> = [];
	readonly controllers = new Set<Class>();
	readonly guards = new Set<Class>();
	readonly interceptors = new Set<Class>();
	/** The handlers of each event class. */
	readonly handlers = new Map<Class, Array<Class>>();
	/** Classes others extend that v4 only asks to be `@injectable()`: the container makes none. */
	readonly injectableBases = new Set<Class>();
	private readonly handlerClasses = new Set<Class>();
	/** `@provide(Token)` on another class: who is injected for the token. */
	private readonly providers = new Map<Class, Class>();
	private readonly lifetimes = new Map<Class, Lifetime>();

	constructor(private readonly p: Project) {
		const { ts } = p;
		const found: Array<Class> = [];
		for (const file of p.files) {
			if (!p.isSource(file)) continue;
			p.walk(file, (node) => {
				if (ts.isClassDeclaration(node)) found.push(node);
			});
		}
		for (const node of found) {
			const base = this.baseOf(node);
			const [only, more] = base ? p.v4(base) : [];
			if (base && !more && only?.origin.name === "injectable")
				this.injectableBases.add(base);
		}
		for (const node of found) this.read(node);
	}

	private read(node: Class): void {
		const { p } = this;
		const decorators = p.v4(node);
		if (decorators.length === 0 || this.injectableBases.has(node)) return;
		this.all.push(node);
		for (const { origin, args } of decorators) {
			if (origin.name === "controller") this.controllers.add(node);
			if (origin.name === "Guard") this.guards.add(node);
			if (origin.name === "Interceptor") this.interceptors.add(node);
			if (PROVIDE.includes(origin.name) && args[0]) {
				const token = p.classOf(args[0]);
				if (token && token !== node) this.providers.set(token, node);
			}
			if (origin.name === "OnEvent" || origin.name === "OnEvents") {
				this.handlerClasses.add(node);
				const events =
					args[0] && p.ts.isArrayLiteralExpression(args[0])
						? args[0].elements
						: args.slice(0, 1);
				for (const event of events) {
					const found = p.classOf(event);
					if (!found) continue;
					this.handlers.set(found, [
						...(this.handlers.get(found) ?? []),
						node,
					]);
				}
			}
		}
		for (const target of [node, ...node.members]) {
			for (const { args } of p.v4(target, "UseGuards"))
				this.addClasses(args, this.guards);
			for (const { args } of p.v4(target, "UseInterceptors"))
				this.addClasses(args, this.interceptors);
		}
	}

	private addClasses(
		args: ReadonlyArray<TS.Expression>,
		to: Set<Class>,
	): void {
		for (const arg of args) {
			const found = this.p.classOf(arg);
			if (found) to.add(found);
			else if (
				this.p.ts.isCallExpression(arg) &&
				this.p.v4Call(arg) === "combineGuards"
			)
				this.addClasses(arg.arguments, to);
		}
	}

	isHandler(node: Class): boolean {
		return this.handlerClasses.has(node);
	}

	/** Whether the container makes it, by its decorators or its use. */
	isMade(node: Class): boolean {
		return (
			this.all.includes(node) ||
			this.guards.has(node) ||
			this.interceptors.has(node)
		);
	}

	/** The class injected for a token. */
	providerOf(token: Class): Class {
		return this.providers.get(token) ?? token;
	}

	constructorOf(node: Class): TS.ConstructorDeclaration | undefined {
		return node.members.find(
			(member): member is TS.ConstructorDeclaration =>
				this.p.ts.isConstructorDeclaration(member) &&
				member.body !== undefined,
		);
	}

	method(node: Class, name: string): TS.MethodDeclaration | undefined {
		return node.members.find(
			(member): member is TS.MethodDeclaration =>
				this.p.ts.isMethodDeclaration(member) &&
				member.body !== undefined &&
				this.p.ts.isIdentifier(member.name) &&
				member.name.text === name,
		);
	}

	/** The class it extends, when that is one of the project's. */
	baseOf(node: Class): Class | undefined {
		const base = this.extended(node);
		return base && this.classBehind(base, new Set());
	}

	/** Through `(Staff as any)`, `const Alias = Staff` and `bases.Staff` of an object in the code. */
	private classBehind(
		named: TS.Expression,
		seen: Set<TS.Node>,
	): Class | undefined {
		const { p } = this;
		const { ts, checker } = p;
		const node = p.unwrap(named);
		const found = p.classOf(node);
		if (found || seen.has(node)) return found;
		seen.add(node);
		let declared = p.declarationOf(node);
		if (declared && ts.isShorthandPropertyAssignment(declared))
			declared =
				checker.getShorthandAssignmentValueSymbol(
					declared,
				)?.valueDeclaration;
		if (!declared || !p.files.includes(declared.getSourceFile()))
			return undefined;
		if (ts.isClassDeclaration(declared)) return declared;
		const value = ts.isExportAssignment(declared)
			? declared.expression
			: ts.isPropertyAssignment(declared) ||
				  (ts.isVariableDeclaration(declared) &&
						ts.getCombinedNodeFlags(declared) & ts.NodeFlags.Const)
				? declared.initializer
				: undefined;
		return value && this.classBehind(value, seen);
	}

	/**
	 * The first `extends` above a class that leads to no class of the project:
	 * a mixin, a value the code works out, or a package's class. Those of
	 * ExpressoTS and of JavaScript itself hold no guard.
	 */
	unreadBase(
		node: Class,
	): { owner: Class; base: TS.Expression; isPackage: boolean } | undefined {
		const { p } = this;
		for (const owner of [node, ...this.bases(node)]) {
			const base = this.extended(owner);
			if (!base || this.baseOf(owner) || p.origin(base)) continue;
			if (p.isBuiltin(base)) continue;
			const named = p.unwrap(base);
			return {
				owner,
				base,
				isPackage:
					(p.ts.isIdentifier(named) ||
						p.ts.isPropertyAccessExpression(named)) &&
					isFromPackage(p, named),
			};
		}
		return undefined;
	}

	/** Every class of the project above it, the nearest first. */
	bases(node: Class): Array<Class> {
		const found: Array<Class> = [];
		for (
			let base = this.baseOf(node);
			base && base !== node && !found.includes(base);
			base = this.baseOf(base)
		)
			found.push(base);
		return found;
	}

	extended(node: Class): TS.Expression | undefined {
		return node.heritageClauses?.find(
			(clause) => clause.token === this.p.ts.SyntaxKind.ExtendsKeyword,
		)?.types[0]?.expression;
	}

	/** What a class injects: `@inject` fields, and constructor parameters. */
	injections(node: Class): Array<Injection> {
		const { p } = this;
		const { ts } = p;
		const found: Array<Injection> = [];
		for (const member of node.members) {
			if (!ts.isPropertyDeclaration(member)) continue;
			const [inject] = p.v4(member, "inject");
			if (inject)
				found.push({ node: member, token: this.token(inject.args[0]) });
		}
		for (const parameter of this.constructorOf(node)?.parameters ?? []) {
			const [inject] = p.v4(parameter, "inject");
			// Without @inject, a v4 build injects by the parameter's type.
			const type =
				parameter.type &&
				ts.isTypeReferenceNode(parameter.type) &&
				ts.isIdentifier(parameter.type.typeName)
					? parameter.type.typeName
					: undefined;
			found.push({
				node: parameter,
				token: this.token(
					inject ? inject.args[0] : type,
					parameter.type?.getText(),
				),
			});
		}
		return found;
	}

	token(node: TS.Expression | undefined, text = node?.getText()): Token {
		const { p } = this;
		const unknown: Token = { kind: "unknown", text: text ?? "nothing" };
		if (!node) return unknown;
		const { ts } = p;
		const found = p.classOf(node);
		if (found) return { kind: "class", class: found };
		const origin = p.origin(node);
		if (origin) return { kind: "framework", name: origin.name };
		// An interface or a type alias is not a value to inject by.
		if (ts.isTypeReferenceNode(node.parent)) return unknown;
		return p.checker.getTypeAtLocation(node).flags &
			(ts.TypeFlags.StringLike | ts.TypeFlags.ESSymbolLike)
			? { kind: "text", text: node.getText() }
			: unknown;
	}

	/**
	 * The fields that keep data between two uses of one instance: any that
	 * is not injected, a logger, or a `readonly` primitive. Freezing an
	 * instance does not cover an array or a map, so `readonly` alone is not
	 * enough.
	 */
	dataFields(node: Class): Array<string> {
		const { ts } = this.p;
		const fields: Array<string> = [];
		for (const member of node.members) {
			if (
				!ts.isPropertyDeclaration(member) ||
				this.has(member, ts.SyntaxKind.StaticKeyword) ||
				this.has(member, ts.SyntaxKind.DeclareKeyword)
			)
				continue;
			const name = member.name.getText();
			if (FRAMEWORK_FIELDS.has(name)) continue;
			if (this.keepsData(member)) fields.push(name);
		}
		// `this.x = …` outside the constructor, for a field that looked steady.
		for (const name of this.useOfThis(node).sets)
			if (!fields.includes(name)) fields.push(name);
		const base = this.baseOf(node);
		return base ? [...this.dataFields(base), ...fields] : fields;
	}

	private keepsData(field: TS.PropertyDeclaration): boolean {
		const { ts, checker } = this.p;
		if (this.p.v4(field, "inject").length > 0) return false;
		if (this.isLogger(field.initializer)) return false;
		if (!this.has(field, ts.SyntaxKind.ReadonlyKeyword)) return true;
		const primitive =
			ts.TypeFlags.StringLike |
			ts.TypeFlags.NumberLike |
			ts.TypeFlags.BooleanLike |
			ts.TypeFlags.BigIntLike |
			ts.TypeFlags.Undefined |
			ts.TypeFlags.Null;
		const type = checker.getTypeAtLocation(field);
		const parts = type.isUnion() ? type.types : [type];
		return !(
			parts.every((part) => (part.flags & primitive) !== 0) &&
			this.isConstant(field.initializer)
		);
	}

	/** `new Logger()`, or `new Logger().withContext("…")`: it holds no request's data. */
	private isLogger(node: TS.Expression | undefined): boolean {
		const { ts } = this.p;
		while (
			node &&
			(ts.isCallExpression(node) || ts.isPropertyAccessExpression(node))
		)
			node = node.expression;
		return (
			node !== undefined &&
			ts.isNewExpression(node) &&
			this.p.origin(node.expression)?.name === "Logger"
		);
	}

	/**
	 * What a class does with `this` outside its constructor: the fields it
	 * sets, in any form (`this.x = 1`, `(this as any).x++`, `[this.x] = y`),
	 * and whether it hands itself to code that could set them.
	 */
	private useOfThis(node: Class): { sets: Array<string>; escapes: boolean } {
		const { ts } = this.p;
		const sets: Array<string> = [];
		let escapes = false;
		for (const member of node.members) {
			if (ts.isConstructorDeclaration(member)) continue;
			this.p.walk(member, (child) => {
				if (child.kind !== ts.SyntaxKind.ThisKeyword) return;
				const self = this.wrapped(child);
				const access = self.parent;
				if (
					!(
						ts.isPropertyAccessExpression(access) ||
						ts.isElementAccessExpression(access)
					) ||
					access.expression !== self
				) {
					escapes = true;
					return;
				}
				const name = ts.isPropertyAccessExpression(access)
					? access.name.text
					: ts.isStringLiteralLike(access.argumentExpression)
						? access.argumentExpression.text
						: `[${access.argumentExpression.getText()}]`;
				if (this.isSet(access) && !sets.includes(name)) sets.push(name);
			});
		}
		return { sets, escapes };
	}

	/** A node with the parentheses, `as` and `!` around it. */
	private wrapped(node: TS.Node): TS.Node {
		const { ts } = this.p;
		while (
			ts.isParenthesizedExpression(node.parent) ||
			ts.isAsExpression(node.parent) ||
			ts.isTypeAssertionExpression(node.parent) ||
			ts.isNonNullExpression(node.parent) ||
			(ts.isSatisfiesExpression?.(node.parent) ?? false)
		)
			node = node.parent;
		return node;
	}

	/** Whether an expression is given a value, alone or in a pattern. */
	private isSet(node: TS.Node): boolean {
		const { ts } = this.p;
		const at = this.wrapped(node);
		const { parent } = at;
		if (ts.isBinaryExpression(parent))
			return (
				parent.left === at &&
				parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
				parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
			);
		if (ts.isPrefixUnaryExpression(parent))
			return (
				parent.operator === ts.SyntaxKind.PlusPlusToken ||
				parent.operator === ts.SyntaxKind.MinusMinusToken
			);
		if (
			ts.isPostfixUnaryExpression(parent) ||
			ts.isDeleteExpression(parent)
		)
			return true;
		if (ts.isForOfStatement(parent) || ts.isForInStatement(parent))
			return parent.initializer === at;
		// In a pattern: `[this.a, ...this.b] = …`, `({ x: this.a } = …)`.
		if (
			ts.isArrayLiteralExpression(parent) ||
			ts.isSpreadElement(parent) ||
			ts.isSpreadAssignment(parent)
		)
			return this.isSet(parent);
		return (
			ts.isPropertyAssignment(parent) &&
			parent.initializer === at &&
			this.isSet(parent.parent)
		);
	}

	/**
	 * Whether a field's first value is the same whenever the instance is
	 * made. `Date.now()` or `randomUUID()` is not: one instance for every
	 * caller would give them all the first one's.
	 */
	private isConstant(node: TS.Expression | undefined): boolean {
		if (!node) return true;
		const { ts } = this.p;
		const varies = (child: TS.Node): boolean => {
			if (ts.isCallExpression(child))
				return !/^(Number|String|Boolean|parseInt|parseFloat)$/.test(
					child.expression.getText(),
				);
			if (ts.isIdentifier(child)) {
				const found = this.p.declarationOf(child);
				return (
					found !== undefined &&
					ts.isVariableDeclaration(found) &&
					this.p.files.includes(found.getSourceFile()) &&
					!(ts.getCombinedNodeFlags(found) & ts.NodeFlags.Const)
				);
			}
			return (
				ts.isNewExpression(child) ||
				ts.isAwaitExpression(child) ||
				ts.isTaggedTemplateExpression(child) ||
				child.kind === ts.SyntaxKind.ThisKeyword ||
				((ts.isPropertyAccessExpression(child) ||
					ts.isIdentifier(child)) &&
					this.isSet(child))
			);
		};
		let constant = !varies(node);
		this.p.walk(node, (child) => {
			if (varies(child)) constant = false;
			return constant;
		});
		return constant;
	}

	private has(node: TS.HasModifiers, kind: TS.SyntaxKind): boolean {
		return node.modifiers?.some((one) => one.kind === kind) ?? false;
	}

	/** How long v5 keeps an instance, when `@provide()` becomes `@provideSingleton()` where nobody can tell. */
	lifetime(node: Class): Lifetime {
		const known = this.lifetimes.get(node);
		if (known) return known;
		// Two classes that inject each other end here, not in a loop.
		this.lifetimes.set(node, { scope: "application" });
		const found = this.readLifetime(node);
		this.lifetimes.set(node, found);
		return found;
	}

	private readLifetime(node: Class): Lifetime {
		const { p } = this;
		if (
			this.isHandler(node) ||
			this.guards.has(node) ||
			this.interceptors.has(node) ||
			p.v4(node, "provideSingleton").length > 0
		)
			return { scope: "application" };
		if (p.v4(node, "provideTransient").length > 0)
			return { scope: "transient" };
		// A class on v5 already says it itself.
		const own = p
			.decorators(node)
			.filter(({ origin }) => origin.api === "v5")
			.map(({ origin }) => origin.name);
		if (own.includes("provideTransient")) return { scope: "transient" };
		if (own.includes("provide"))
			return { scope: "request", reason: "is marked @provide()" };
		if (own.length > 0) return { scope: "application" };
		const data = this.dataFields(node);
		if (data.length > 0)
			return { scope: "request", reason: keeps(data), cause: node };
		if ((this.constructorOf(node)?.body?.statements.length ?? 0) > 0)
			return {
				scope: "request",
				reason: "runs code in its constructor",
				cause: node,
			};
		if (this.useOfThis(node).escapes)
			return {
				scope: "request",
				reason: "passes `this` to other code",
				cause: node,
			};
		const base = this.extended(node);
		if (base)
			return {
				scope: "request",
				reason: `extends ${base.getText()}`,
				cause: node,
			};
		for (const { token } of this.injections(node)) {
			if (token.kind !== "class") continue;
			const injected = this.providerOf(token.class);
			const { scope, cause } = this.lifetime(injected);
			if (scope !== "application")
				return {
					scope: "request",
					reason: `injects ${p.name(injected)}, made ${scope === "request" ? "per request" : "anew each time"}`,
					cause: cause ?? injected,
				};
		}
		return { scope: "application" };
	}

	/** What moves together with a class: what it injects, names in a decorator, extends or emits. */
	related(node: Class): Array<Class> {
		const { p } = this;
		const { ts } = p;
		const found = new Set<Class>();
		const add = (named: Class | undefined): void => {
			if (!named || named === node) return;
			const provider = this.providerOf(named);
			if (
				this.all.includes(provider) ||
				this.guards.has(named) ||
				this.interceptors.has(named) ||
				this.handlers.has(named)
			) {
				found.add(named);
				found.add(provider);
			}
		};
		for (const { token } of this.injections(node))
			if (token.kind === "class") add(token.class);
		p.walk(node, (child) => {
			if (ts.isTypeNode(child)) return false;
			if (ts.isHeritageClause(child)) return false;
			if (ts.isIdentifier(child)) add(p.classOf(child));
			return true;
		});
		const base = this.baseOf(node);
		if (base) found.add(base);
		return [...found];
	}
}

/** "keeps data in `a` and `b`". */
export function keeps(fields: ReadonlyArray<string>): string {
	const names = fields.map((field) => `\`${field}\``);
	return `keeps data in ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]}`;
}
