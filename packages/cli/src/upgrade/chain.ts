/**
 * What runs before and around a route: v4's guards and interceptors, from
 * the decorators on a method or a class, in the order v4 runs them.
 */

import type TS from "typescript";
import type { Class, Classes } from "./classes";
import { InterceptorSetup } from "./interceptor-setup";
import { type Project, UNKNOWN } from "./project";
import { type CallerReading, readGuard } from "./signed-in";
import type { TypeScript } from "./typescript";

export interface GuardUse {
	/** The decorator that names it. */
	at?: TS.Decorator;
	/** `requireAuth()`, `requireRoles(…)`, or a guard class of the project. */
	kind: "auth" | "roles" | "class";
	/** The roles. */
	args: ReadonlyArray<TS.Expression>;
	/** The class, as the code names it. */
	named?: TS.Expression;
	class?: Class;
	priority: number;
	unclear?: Unclear;
}

/** What gives a class a priority the code does not tell: a field or an accessor, or the options of its decorator. */
type Unclear = "field" | "decorator";

export interface InterceptorUse {
	named: TS.Expression;
	class: Class;
	priority: number;
	/** v4 counts the priority of the decorator in one case and not in another. */
	depends?: "call" | "list";
	unclear?: Unclear;
}

/** What v4 sorts a guard or an interceptor without a priority as. */
const V4_PRIORITY = 100;

export class Chain {
	constructor(
		private readonly p: Project,
		private readonly classes: Classes,
	) {}

	/**
	 * The guards on a class or a method. The caller comes first, since every
	 * other guard refuses an anonymous one with the same 401.
	 */
	guards(target: TS.Node): Array<GuardUse> {
		const found = this.listed(target);
		const auth = found.filter(({ kind }) => kind === "auth").slice(0, 1);
		return [
			...auth,
			...found.filter(({ kind }) => kind !== "auth").sort(byPriority),
		];
	}

	/** The guards of a route as v4 runs them: it sorts the controller's and the route's together. */
	asked(targets: ReadonlyArray<TS.Node>): Array<GuardUse> {
		return targets.flatMap((one) => this.listed(one)).sort(byPriority);
	}

	private listed(target: TS.Node): Array<GuardUse> {
		const { p } = this;
		const found: Array<GuardUse> = [];
		const add = (
			arg: TS.Expression,
			at: TS.Decorator,
			isCombined = false,
		): void => {
			const named = p.classOf(arg);
			if (named) {
				found.push({
					at,
					kind: "class",
					args: [],
					named: arg,
					class: named,
					...(isCombined
						? { priority: V4_PRIORITY }
						: this.guardPriority(named)),
				});
				return;
			}
			const args = p.ts.isCallExpression(arg) ? arg.arguments : [];
			const call = p.v4Call(arg);
			// A combination runs its guards one after another, in one place.
			if (call === "combineGuards")
				for (const one of args) add(one, at, true);
			else if (call === "RequireAuth" || call === "RequireRole")
				found.push({
					at,
					kind: call === "RequireAuth" ? "auth" : "roles",
					args,
					priority: V4_PRIORITY,
				});
		};
		for (const { node: at, origin, args } of this.applied(
			target,
			"RequireAuthentication",
			"RequireRoles",
			"UseGuards",
		)) {
			if (origin.name === "UseGuards")
				for (const arg of args) add(arg, at);
			else
				found.push({
					at,
					kind:
						origin.name === "RequireAuthentication"
							? "auth"
							: "roles",
					args,
					priority: V4_PRIORITY,
				});
		}
		return found;
	}

	interceptors(target: TS.Node): Array<InterceptorUse> {
		return this.named(target).sort(byPriority);
	}

	/**
	 * The orders v4 can run the interceptors around a route in: it sorts
	 * those of the controller and of the route as one list. More than one
	 * where the code does not say which decorators count.
	 */
	orders(owner: Class, member: TS.Node): Array<Array<InterceptorUse>> {
		const uses = [...this.named(owner), ...this.named(member)];
		// Whether the setup is called is one question, what is in its list one for each class.
		const questions = new Set<unknown>(
			uses.flatMap((one) =>
				one.depends ? [one.depends === "call" || one.class] : [],
			),
		);
		let states: Array<Array<InterceptorUse>> = [uses];
		for (const question of questions)
			states = states.flatMap((state) => [
				state,
				state.map((one) =>
					one.depends &&
					(one.depends === "call" || one.class) === question
						? { ...one, priority: V4_PRIORITY }
						: one,
				),
			]);
		const orders = new Map<string, Array<InterceptorUse>>();
		for (const state of states) {
			const order = [...state].sort(byPriority);
			const key = order
				.map(({ named }) =>
					uses.findIndex((one) => one.named === named),
				)
				.join();
			if (!orders.has(key)) orders.set(key, order);
		}
		return [...orders.values()];
	}

	private named(target: TS.Node): Array<InterceptorUse> {
		return this.applied(target, "UseInterceptors")
			.flatMap(({ args }) => [...args])
			.flatMap((named) => {
				const found = this.p.classOf(named);
				return found
					? [{ named, class: found, ...this.sortedAs(found) }]
					: [];
			});
	}

	/** v4's decorators add to a list, and the lowest runs first. */
	private applied(target: TS.Node, ...names: Array<string>) {
		return this.p.v4(target, ...names).reverse();
	}

	/**
	 * v4 makes a guard and then writes the number of `@Guard()` into it, 100
	 * where that names none. Only what the class does after that counts more.
	 */
	private guardPriority(node: Class): Pick<GuardUse, "priority" | "unclear"> {
		const [guard] = this.p.v4(node, "Guard");
		if (!guard) return known(this.priorityField(node), "field");
		if (
			[node, ...this.classes.bases(node)].some(
				(owner) => this.setsPriority(owner) === "later",
			)
		)
			return { priority: V4_PRIORITY, unclear: "field" };
		return known(this.optionsPriority(guard.args[0]), "decorator");
	}

	/** What v4 sorts an interceptor as: its field, or what the decorator says where that counts. */
	private sortedAs(
		node: Class,
	): Pick<InterceptorUse, "priority" | "depends" | "unclear"> {
		const field = this.priorityField(node);
		if (field !== undefined) return known(field, "field");
		const [interceptor] = this.p.v4(node, "Interceptor");
		const sorted = known(
			interceptor && this.optionsPriority(interceptor.args[0]),
			"decorator",
		);
		if (sorted.priority === V4_PRIORITY && !sorted.unclear) return sorted;
		// Where v4 does not count it, it changes no order.
		const counts = this.decoratorCounts(node);
		if (counts === "yes") return sorted;
		return counts === "no"
			? { priority: V4_PRIORITY }
			: { ...sorted, depends: counts };
	}

	/** The number in `{ priority: 5 }`: `UNKNOWN` where the code does not tell it. */
	private optionsPriority(options: TS.Expression | undefined): Priority {
		const value = this.p.literal(options);
		if (value === UNKNOWN) return UNKNOWN;
		const { priority } = (value ?? {}) as { priority?: unknown };
		return priority === undefined || priority === null
			? undefined
			: typeof priority === "number"
				? priority
				: UNKNOWN;
	}

	/** See `interceptor-setup.ts`. */
	decoratorCounts(node: Class): ReturnType<InterceptorSetup["counts"]> {
		return InterceptorSetup.of(this.p).counts(node);
	}

	/**
	 * The `priority` a guard or an interceptor has as an object, its own or a
	 * base's: `UNKNOWN` where it is no number in the code.
	 */
	private priorityField(node: Class): Priority {
		const { ts } = this.p;
		let isDeclared = false;
		for (const owner of [node, ...this.classes.bases(node)]) {
			if (this.setsPriority(owner)) return UNKNOWN;
			const field = owner.members.find(
				(member): member is TS.PropertyDeclaration =>
					ts.isPropertyDeclaration(member) &&
					member.name.getText() === "priority" &&
					!member.modifiers?.some(
						({ kind }) => kind === ts.SyntaxKind.StaticKeyword,
					),
			);
			if (!field) continue;
			if (!field.initializer) {
				isDeclared = true;
				continue;
			}
			const value = this.p.literal(field.initializer);
			// Declared again without a value: the target decides if that empties it.
			return typeof value === "number" && !isDeclared ? value : UNKNOWN;
		}
		return undefined;
	}

	/**
	 * Whether a class gives its `priority` in code: while it is made, or
	 * after that too, by an accessor or in a method.
	 */
	private setsPriority(owner: Class): "made" | "later" | undefined {
		const { p } = this;
		const { ts } = p;
		let found: "made" | "later" | undefined;
		p.walk(owner, (child) => {
			if (ts.isAccessor(child) && child.name.getText() === "priority")
				found = "later";
			else if (
				ts.isParameterPropertyDeclaration(child, child.parent) &&
				child.name.getText() === "priority"
			)
				found ??= "made";
			else if (
				ts.isPropertyAccessExpression(child) &&
				child.expression.kind === ts.SyntaxKind.ThisKeyword &&
				child.name.text === "priority" &&
				isWritten(ts, child)
			) {
				let around: TS.Node = child.parent;
				while (around !== owner && !ts.isFunctionLike(around))
					around = around.parent;
				if (around === owner || ts.isConstructorDeclaration(around))
					found ??= "made";
				else found = "later";
			}
			return found !== "later";
		});
		return found;
	}

	/** What a guard does with an anonymous caller, where it asks `isAuthenticated()` itself. */
	asksCaller(node: Class): CallerReading | undefined {
		const method = this.classes.method(node, "canActivate");
		const reading = method && readGuard(this.p, method);
		return reading && reading.questions.length + reading.unread.length > 0
			? reading
			: undefined;
	}

	/**
	 * Whether a guard class lets no anonymous caller in. In v5 that caller is
	 * `undefined`, so a guard that reads the principal refuses one first,
	 * unless it asks for itself.
	 */
	readsCaller(node: Class): boolean {
		const { ts } = this.p;
		const asks = this.asksCaller(node);
		if (asks) return asks.refuses;
		const method = this.classes.method(node, "canActivate");
		let reads = false;
		if (method)
			this.p.walk(method, (child) => {
				if (ts.isIdentifier(child) && child.text === "principal")
					reads = true;
			});
		return reads;
	}

	/** Whether no anonymous caller gets through these guards. */
	needsCaller(guards: ReadonlyArray<GuardUse>): boolean {
		return guards.some(
			(guard) => guard.kind !== "class" || this.readsCaller(guard.class!),
		);
	}
}

/** For v4's sort, which leaves equals in their order. */
const byPriority = (a: { priority: number }, b: { priority: number }): number =>
	a.priority - b.priority;

/** A priority as the code tells it. Without one it is v4's own. */
type Priority = number | undefined | typeof UNKNOWN;

function known(
	priority: Priority,
	by: Unclear,
): { priority: number; unclear?: Unclear } {
	return priority === UNKNOWN
		? { priority: V4_PRIORITY, unclear: by }
		: { priority: priority ?? V4_PRIORITY };
}

/** `this.priority = 5`, `+= 5`, `++`. */
function isWritten(ts: TypeScript, node: TS.Expression): boolean {
	const { parent } = node;
	const { SyntaxKind } = ts;
	return ts.isBinaryExpression(parent)
		? parent.left === node &&
				parent.operatorToken.kind >= SyntaxKind.FirstAssignment &&
				parent.operatorToken.kind <= SyntaxKind.LastAssignment
		: (ts.isPrefixUnaryExpression(parent) ||
				ts.isPostfixUnaryExpression(parent)) &&
				(parent.operator === SyntaxKind.PlusPlusToken ||
					parent.operator === SyntaxKind.MinusMinusToken);
}
