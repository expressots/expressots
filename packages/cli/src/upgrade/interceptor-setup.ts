/**
 * When v4 counts `@Interceptor({ priority })`. In 5.0, `@expressots/compat`,
 * always. In 4.x, measured: only where
 * `setupInterceptorsForExpress()` of the adapter runs, with `autoDiscover` on
 * as it is by default, and only for a class the container has and can make:
 * by `@provide()` or one like it, or by `customInterceptors` where it is
 * `@injectable()`. Everywhere else the class sorts as 100. A `priority` field counts always.
 */

import type TS from "typescript";
import type { Class } from "./classes";
import { type Project, UNKNOWN } from "./project";

/** Whether something happens when v4 starts, or only the code run would tell. */
type Happens = "yes" | "no" | "maybe";

const PROVIDE = ["provide", "provideSingleton", "provideTransient"];
const SETUP = "setupInterceptorsForExpress";

const either = (all: ReadonlyArray<Happens>): Happens =>
	all.includes("yes") ? "yes" : all.includes("maybe") ? "maybe" : "no";
const both = (one: Happens, other: Happens): Happens =>
	one === "no" || other === "no"
		? "no"
		: one === "yes" && other === "yes"
			? "yes"
			: "maybe";

export class InterceptorSetup {
	private static readonly known = new WeakMap<Project, InterceptorSetup>();
	private found?: Array<{
		at: TS.Node;
		runs: Happens;
		/** The classes in `customInterceptors`, or nothing where they are not written out. */
		custom: ReadonlyArray<Class> | undefined;
	}>;
	private uses?: Map<TS.Symbol, Array<TS.Identifier>>;

	private constructor(private readonly p: Project) {}

	/** One for a project: the calls are looked up once. */
	static of(p: Project): InterceptorSetup {
		let setup = this.known.get(p);
		if (!setup) this.known.set(p, (setup = new InterceptorSetup(p)));
		return setup;
	}

	/**
	 * Whether v4 counts the priority in the decorator of a class: `call`
	 * where that depends on whether the setup is called, `list` where it
	 * depends on what is in `customInterceptors`.
	 */
	counts(node: Class): "yes" | "no" | "call" | "list" {
		const { p } = this;
		if (p.isCompat) return "yes";
		this.found ??= this.calls();
		const isBound = p
			.v4(node, ...PROVIDE)
			.some(({ args }) => !args[0] || p.classOf(args[0]) === node);
		// Of the others, v4 can make only one with a decorator of the container's.
		if (!isBound && p.v4(node, "injectable", ...PROVIDE).length === 0)
			return "no";
		const calls = this.found.filter(
			({ runs, custom }) =>
				runs !== "no" && (isBound || !custom || custom.includes(node)),
		);
		if (calls.length === 0) return "no";
		const known = calls.filter(
			({ custom }) => isBound || custom?.includes(node),
		);
		if (known.some(({ runs }) => runs === "yes")) return "yes";
		return known.length === calls.length ? "call" : "list";
	}

	/** The first call of which the code does not say whether it runs, or with which classes. */
	unclear(): TS.Node | undefined {
		this.found ??= this.calls();
		return this.found.find(
			({ runs, custom }) =>
				runs === "maybe" || (runs === "yes" && !custom),
		)?.at;
	}

	private calls(): NonNullable<InterceptorSetup["found"]> {
		const { p } = this;
		const { ts } = p;
		const found: NonNullable<InterceptorSetup["found"]> = [];
		for (const file of p.files)
			p.walk(file, (node) => {
				if (
					ts.isImportDeclaration(node) ||
					ts.isExportDeclaration(node)
				)
					return false;
				if (!(
					ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)
				))
					return true;
				const origin = p.origin(node);
				if (origin?.api !== "v4" || origin.name !== SETUP) return true;
				const { parent } = node;
				if (ts.isCallExpression(parent) && parent.expression === node)
					found.push({
						at: node,
						runs: both(this.discovers(parent), this.runs(parent)),
						custom: this.custom(parent),
					});
				else
					// Under another name, or handed on: who calls it is not known.
					found.push({
						at: node,
						runs: p.isSource(file) ? "maybe" : "no",
						custom: undefined,
					});
				return false;
			});
		return found;
	}

	private option(
		call: TS.CallExpression,
		name: string,
	): TS.Expression | undefined | typeof UNKNOWN {
		const { p } = this;
		const { ts } = p;
		if (!call.arguments[1]) return undefined;
		const options = p.valueOf(call.arguments[1]);
		if (!ts.isObjectLiteralExpression(options)) return UNKNOWN;
		let value: TS.Expression | undefined | typeof UNKNOWN;
		for (const one of options.properties) {
			if (!one.name || ts.isComputedPropertyName(one.name))
				value = UNKNOWN;
			else if (one.name.getText().replace(/["']/g, "") !== name) continue;
			else if (ts.isPropertyAssignment(one)) value = one.initializer;
			else
				value = ts.isShorthandPropertyAssignment(one)
					? one.name
					: UNKNOWN;
		}
		return value;
	}

	private discovers(call: TS.CallExpression): Happens {
		const { p } = this;
		const { ts } = p;
		const option = this.option(call, "autoDiscover");
		if (option === undefined) return "yes";
		if (option === UNKNOWN) return "maybe";
		const node = ts.isShorthandPropertyAssignment(option.parent)
			? this.shorthand(option.parent)
			: option;
		const value = node && p.literal(node);
		// v4 spreads the options over its own: `undefined` turns it off too.
		if (node?.getText() === "undefined") return "no";
		return value === UNKNOWN || value === undefined
			? "maybe"
			: value
				? "yes"
				: "no";
	}

	/** The value of the `const` that `{ autoDiscover }` names. */
	private shorthand(
		node: TS.ShorthandPropertyAssignment,
	): TS.Expression | undefined {
		const { ts, checker } = this.p;
		const found =
			checker.getShorthandAssignmentValueSymbol(node)?.valueDeclaration;
		return found &&
			ts.isVariableDeclaration(found) &&
			ts.getCombinedNodeFlags(found) & ts.NodeFlags.Const
			? found.initializer
			: undefined;
	}

	private custom(call: TS.CallExpression): ReadonlyArray<Class> | undefined {
		const { p } = this;
		const { ts } = p;
		const option = this.option(call, "customInterceptors");
		if (option === undefined) return [];
		if (option === UNKNOWN) return undefined;
		const list = ts.isShorthandPropertyAssignment(option.parent)
			? this.shorthand(option.parent)
			: p.valueOf(option);
		if (!list || !ts.isArrayLiteralExpression(list)) return undefined;
		const classes = list.elements.map((one) => p.classOf(one));
		const known = classes.filter((one): one is Class => !!one);
		return known.length === classes.length ? known : undefined;
	}

	/** Whether v4 gets to a place in the code when it starts. */
	private runs(
		node: TS.Node,
		seen: ReadonlySet<TS.Node> = new Set(),
	): Happens {
		const { p } = this;
		const { ts } = p;
		let isSure = true;
		const sure = (): Happens => (isSure ? "yes" : "maybe");
		for (let at = node; ; at = at.parent) {
			const { parent } = at;
			if (!parent) return p.isSource(at.getSourceFile()) ? sure() : "no";
			if (ts.isFunctionLike(at)) {
				// A call in a test or a tool says nothing of the application.
				const called = p.isSource(at.getSourceFile())
					? this.isCalled(at, seen)
					: "no";
				return both(called, sure());
			}
			if (this.isOnePath(at, parent)) isSure = false;
			// A field is set when somebody makes the class.
			if (ts.isPropertyDeclaration(at) && !this.isApplication(parent))
				isSure = false;
		}
	}

	/** Whether what holds a node may pass it by. */
	private isOnePath(node: TS.Node, parent: TS.Node): boolean {
		const { ts } = this.p;
		if (ts.isIfStatement(parent) || ts.isConditionalExpression(parent))
			return (
				node !==
				(ts.isIfStatement(parent)
					? parent.expression
					: parent.condition)
			);
		if (ts.isBinaryExpression(parent))
			return (
				node === parent.right &&
				/^(&&|\|\||\?\?)=?$/.test(parent.operatorToken.getText())
			);
		if (ts.isTryStatement(parent))
			return node !== parent.finallyBlock && !!parent.catchClause;
		if (ts.isIterationStatement(parent, false) || ts.isCaseBlock(parent))
			return true;
		if (!ts.isBlock(parent) && !ts.isSourceFile(parent)) return false;
		// `if (!isOn) return;` above it.
		let leaves = false;
		for (const one of parent.statements) {
			if (one === node) break;
			const look = (child: TS.Node): boolean => {
				if (ts.isFunctionLike(child) || ts.isClassLike(child))
					return false;
				leaves ||=
					ts.isReturnStatement(child) ||
					ts.isBreakOrContinueStatement(child);
				return true;
			};
			if (look(one)) this.p.walk(one, look);
		}
		return leaves;
	}

	private isCalled(
		node: TS.SignatureDeclaration,
		seen: ReadonlySet<TS.Node>,
	): Happens {
		const { p } = this;
		const { ts, checker } = p;
		if (seen.has(node)) return "no";
		const owner = node.parent;
		if (ts.isClassLike(owner)) {
			if (ts.isConstructorDeclaration(node)) return "maybe";
			// v4 calls the hooks of the application itself.
			if (
				HOOKS.has(node.name?.getText() ?? "") &&
				this.isApplication(owner)
			)
				return "yes";
		}
		// `const setup = () => …`
		const name =
			node.name ??
			(ts.isVariableDeclaration(owner) ||
			ts.isPropertyDeclaration(owner) ||
			ts.isPropertyAssignment(owner)
				? owner.name
				: undefined);
		const symbol = name && checker.getSymbolAtLocation(name);
		if (!symbol) return "maybe";
		const inside = new Set([...seen, node]);
		const uses = (this.names().get(symbol) ?? []).filter(
			(use) => use !== name,
		);
		// A method may be called by the name an interface or a base gives it.
		if (
			uses.length === 0 &&
			!ts.isFunctionDeclaration(node) &&
			!ts.isVariableDeclaration(owner)
		)
			return "maybe";
		return either(
			uses.map((use) => {
				const called =
					ts.isPropertyAccessExpression(use.parent) &&
					use.parent.name === use
						? use.parent
						: use;
				if (
					ts.isCallExpression(called.parent) &&
					called.parent.expression === called
				)
					return this.runs(called.parent, inside);
				return p.isSource(use.getSourceFile()) ? "maybe" : "no";
			}),
		);
	}

	private isApplication(node: TS.Node): boolean {
		const { p } = this;
		return (
			p.ts.isClassLike(node) &&
			(node.heritageClauses ?? []).some(({ types }) =>
				types.some(
					({ expression }) =>
						p.origin(expression)?.name === "AppExpress",
				),
			)
		);
	}

	/** Every use of every name in the project, through imports. */
	private names(): Map<TS.Symbol, Array<TS.Identifier>> {
		if (this.uses) return this.uses;
		const { p } = this;
		const { ts, checker } = p;
		const uses = (this.uses = new Map<TS.Symbol, Array<TS.Identifier>>());
		for (const file of p.files)
			p.walk(file, (node) => {
				if (
					ts.isImportDeclaration(node) ||
					ts.isExportDeclaration(node)
				)
					return false;
				if (!ts.isIdentifier(node)) return true;
				let symbol = ts.isShorthandPropertyAssignment(node.parent)
					? checker.getShorthandAssignmentValueSymbol(node.parent)
					: checker.getSymbolAtLocation(node);
				if (symbol && symbol.flags & ts.SymbolFlags.Alias)
					symbol = checker.getAliasedSymbol(symbol);
				if (!symbol) return true;
				const known = uses.get(symbol);
				if (known) known.push(node);
				else uses.set(symbol, [node]);
				return true;
			});
		return uses;
	}
}

/** What v4 calls of an application class, each time it starts. */
const HOOKS: ReadonlySet<string> = new Set([
	"globalConfiguration",
	"configureServices",
	"postServerInitialization",
]);
