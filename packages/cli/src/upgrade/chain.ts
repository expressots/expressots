/**
 * What runs before and around a route: v4's guards and interceptors, from
 * the decorators on a method or a class, in the order v4 runs them.
 */

import type TS from "typescript";
import type { Class, Classes } from "./classes";
import type { Project } from "./project";
import { type CallerReading, readGuard } from "./signed-in";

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
}

export interface InterceptorUse {
	named: TS.Expression;
	class: Class;
	priority: number;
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

	/**
	 * The guard v4 asks before it asks who the caller is: an anonymous one
	 * it refuses gets 403 there. v5 always answers 401.
	 */
	beforeCaller(owner: Class, member: TS.Node): GuardUse | undefined {
		const [first] = [...this.listed(owner), ...this.listed(member)].sort(
			byPriority,
		);
		return first?.kind === "auth" ? undefined : first;
	}

	private listed(target: TS.Node): Array<GuardUse> {
		const { p } = this;
		const found: Array<GuardUse> = [];
		const add = (
			arg: TS.Expression,
			at: TS.Decorator,
			priority?: number,
		): void => {
			const named = p.classOf(arg);
			if (named) {
				found.push({
					at,
					kind: "class",
					args: [],
					named: arg,
					class: named,
					priority: priority ?? this.guardPriority(named),
				});
				return;
			}
			const args = p.ts.isCallExpression(arg) ? arg.arguments : [];
			const call = p.v4Call(arg);
			// A combination runs its guards one after another, in one place.
			if (call === "combineGuards")
				for (const one of args) add(one, at, V4_PRIORITY);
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
		return this.applied(target, "UseInterceptors")
			.flatMap(({ args }) => [...args])
			.flatMap((named) => {
				const found = this.p.classOf(named);
				return found
					? [
							{
								named,
								class: found,
								priority: this.interceptorPriority(found),
							},
						]
					: [];
			})
			.sort(byPriority);
	}

	/** v4's decorators add to a list, and the lowest runs first. */
	private applied(target: TS.Node, ...names: Array<string>) {
		return this.p.v4(target, ...names).reverse();
	}

	/** `@Guard()` sets a priority over the field, also when it names none. */
	private guardPriority(node: Class): number {
		const [guard] = this.p.v4(node, "Guard");
		return guard
			? (priorityOf(this.p.literal(guard.args[0])) ?? V4_PRIORITY)
			: (this.fieldPriority(node) ?? V4_PRIORITY);
	}

	/** `@Interceptor()` sets one only where the class has no field. */
	private interceptorPriority(node: Class): number {
		const [interceptor] = this.p.v4(node, "Interceptor");
		return (
			this.fieldPriority(node) ??
			(interceptor && priorityOf(this.p.literal(interceptor.args[0]))) ??
			V4_PRIORITY
		);
	}

	private fieldPriority(node: Class): number | undefined {
		const value = this.p.literal(this.priorityField(node)?.initializer);
		return typeof value === "number" ? value : undefined;
	}

	priorityField(node: Class): TS.PropertyDeclaration | undefined {
		const { ts } = this.p;
		return node.members.find(
			(member): member is TS.PropertyDeclaration =>
				ts.isPropertyDeclaration(member) &&
				member.name.getText() === "priority",
		);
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

function priorityOf(options: unknown): number | undefined {
	const value = (options as { priority?: unknown } | undefined)?.priority;
	return typeof value === "number" ? value : undefined;
}
