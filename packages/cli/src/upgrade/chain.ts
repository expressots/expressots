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
	/** How the code calls v4's own: `@RequireRoles()`, `RequireRole()`. */
	called?: string;
	/** The roles. */
	args: ReadonlyArray<TS.Expression>;
	/** The guard, as the code names it. */
	named?: TS.Expression;
	class?: Class;
	priority: number;
	unclear?: Unclear;
}

/** What gives a class a priority the code does not tell. */
interface Unclear {
	/** The options of its decorator, or see `Setting`. */
	by: "decorator" | Setting["by"];
	at?: TS.Node;
}

/** What sets a class's `priority`, or may. */
interface Setting {
	owner: Class;
	/** While the object is made, after that, or by a freeze, which keeps `@Guard()` from writing it. */
	by: "made" | "later" | "frozen";
	/** Where the code cannot be followed. */
	at?: TS.Node;
}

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
	/** What `setting()` found, for each class. */
	private readonly settings = new Map<Class, Array<Setting>>();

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
					called: `${call}()`,
					args,
					named: arg,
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
					called: `@${origin.name}()`,
					args,
					named: at.expression,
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
		if (!guard) return this.priorityField(node) ?? known(undefined);
		const later = this.setting(node).find(({ by }) => by !== "made");
		return later
			? { priority: V4_PRIORITY, unclear: later }
			: known(this.optionsPriority(guard.args[0]));
	}

	/** What v4 sorts an interceptor as: its field, or what the decorator says where that counts. */
	private sortedAs(
		node: Class,
	): Pick<InterceptorUse, "priority" | "depends" | "unclear"> {
		const field = this.priorityField(node);
		if (field) return field;
		const [interceptor] = this.p.v4(node, "Interceptor");
		const sorted = known(
			interceptor && this.optionsPriority(interceptor.args[0]),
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

	/** The `priority` a guard or an interceptor has as an object, its own or a base's. */
	private priorityField(
		node: Class,
	): { priority: number; unclear?: Unclear } | undefined {
		const { ts } = this.p;
		const setting = this.setting(node);
		const unclear = (by: Unclear) => ({
			priority: V4_PRIORITY,
			unclear: by,
		});
		const later = setting.find(({ by }) => by === "later");
		if (later) return unclear(later);
		let isDeclared = false;
		for (const owner of [node, ...this.classes.bases(node)]) {
			const made = setting.find(
				(one) => one.owner === owner && one.by === "made",
			);
			if (made) return unclear(made);
			const field = owner.members.find(
				(member): member is TS.PropertyDeclaration =>
					ts.isPropertyDeclaration(member) &&
					this.isPriorityName(member.name) !== false &&
					!isStatic(ts, member) &&
					// `declare` and `abstract` are only for the types.
					!isOnlyType(ts, member),
			);
			if (!field) continue;
			// v4 sorts `undefined` as 100, but declared again it may hide a base's.
			if (!field.initializer) {
				isDeclared = true;
				continue;
			}
			const value = this.p.literal(field.initializer);
			return typeof value === "number" &&
				!isDeclared &&
				this.isPriorityName(field.name)
				? { priority: value }
				: unclear({ by: "made" });
		}
		return undefined;
	}

	/** Whether a member or a property has the name `priority`; `undefined` where the code does not tell. */
	private isPriorityName(name: TS.MemberName | TS.PropertyName) {
		return this.p.ts.isComputedPropertyName(name)
			? this.isPriorityKey(name.expression)
			: name.text === "priority";
	}

	/** The same of a key in brackets or an argument, where a name is a variable. */
	private isPriorityKey(key: TS.Expression | undefined): boolean | undefined {
		const texts = key && this.keys(key);
		if (!texts) return undefined;
		return texts.includes("priority")
			? texts.length === 1 || undefined
			: false;
	}

	/** The same of what an access reads or writes. */
	private isPriorityAccess(
		at: TS.PropertyAccessExpression | TS.ElementAccessExpression,
	): boolean | undefined {
		return this.p.ts.isPropertyAccessExpression(at)
			? this.isPriorityName(at.name)
			: this.isPriorityKey(at.argumentExpression);
	}

	/** The texts a key can be, by its type: none for a number or a symbol, `undefined` for any. */
	private keys(key: TS.Expression): Array<string> | undefined {
		const { ts, checker } = this.p;
		if (ts.isStringLiteralLike(key)) return [key.text];
		const type = checker.getTypeAtLocation(key);
		const found: Array<string> = [];
		for (const one of type.isUnion() ? type.types : [type]) {
			if (one.isStringLiteral()) found.push(one.value);
			else if (
				!(
					one.flags &
					(ts.TypeFlags.NumberLike | ts.TypeFlags.ESSymbolLike)
				)
			)
				return undefined;
		}
		return found;
	}

	/**
	 * Which of a class and its bases give `priority` in code, or may: they
	 * write a key the code does not tell, or hand out `this` while the object
	 * is made. What a method hands out later is not followed, or every guard
	 * that passes itself to a helper would wait.
	 */
	private setting(node: Class): Array<Setting> {
		const known = this.settings.get(node);
		if (known) return known;
		const found: Array<Setting> = [];
		this.settings.set(node, found);
		const chain = [node, ...this.classes.bases(node)];
		const isMade = this.madeBy(chain);
		for (const owner of chain)
			for (const member of owner.members)
				if (!isStatic(this.p.ts, member))
					this.readMember(member, isMade(member), (by, at) =>
						found.push({ owner, by, at }),
					);
		return found;
	}

	/** Tells the members of these classes that run while the object is made. */
	private madeBy(chain: ReadonlyArray<Class>): (member: TS.Node) => boolean {
		const { ts } = this.p;
		const all = chain.flatMap(({ members }) => [...members]);
		const made = new Set<TS.Node>(
			all.filter(
				(member) =>
					isMaking(ts, member) ||
					// `@postConstruct()`: the container calls it.
					(ts.isMethodDeclaration(member) &&
						ts.getDecorators(member)?.length),
			),
		);
		// A `Set` also gives what is added on the way.
		for (const member of made)
			this.p.walk(member, (child) => {
				if (!isSelf(ts, child)) return;
				const at = around(ts, child).parent;
				if (!isAccess(ts, at)) return;
				// `this.check.bind(this)` does not run it.
				const { parent } = at;
				if (
					ts.isPropertyAccessExpression(parent) &&
					parent.name.text === "bind"
				)
					return;
				const texts = ts.isPropertyAccessExpression(at)
					? [at.name.text]
					: this.keys(at.argumentExpression);
				for (const { name } of all)
					if (
						name &&
						(!texts ||
							ts.isComputedPropertyName(name) ||
							texts.includes(name.text))
					)
						made.add(name.parent);
			});
		return (member) => made.has(member);
	}

	private readMember(
		member: TS.ClassElement,
		isMade: boolean,
		set: (by: Setting["by"], at?: TS.Node) => void,
	): void {
		const { p } = this;
		const { ts } = p;
		if (ts.isAccessor(member) && this.isPriorityName(member.name) !== false)
			set("later");
		if (
			ts.isPropertyDeclaration(member) &&
			this.isPriorityName(member.name) !== false
		) {
			// `@inject()` gives it a value before `@Guard()` counts. Another
			// decorator may put an accessor there, and none of v4's is for it.
			const injected = p.v4(member, "inject").map(({ node }) => node);
			for (const at of p.allDecorators(member))
				set(injected.includes(at) ? "made" : "later", at);
		}
		p.walk(member, (child) => {
			if (
				ts.isParameterPropertyDeclaration(child, child.parent) &&
				child.name.getText() === "priority"
			)
				set("made");
			if (!isSelf(ts, child)) return;
			const self = around(ts, child);
			const { parent } = self;
			// A method can run again after `@Guard()` counted.
			const isOnce =
				isMaking(ts, member) &&
				!isInside(ts, child, member, (at) => !isForEach(ts, at));
			const time = isOnce ? "made" : "later";
			if (isAccess(ts, parent) && parent.expression === self) {
				const isKey = this.isPriorityAccess(parent);
				if (isKey !== false && isWritten(ts, parent))
					set(time, isKey ? undefined : parent);
				return;
			}
			if (
				child.kind !== ts.SyntaxKind.ThisKeyword ||
				// The `this` of a function or a class inside is another one.
				isInside(ts, child, member, (at) => !ts.isArrowFunction(at))
			)
				return;
			const how = this.onObject(self);
			if (how === "assign") set(time, parent);
			else if (how) set(how, parent);
			else if (how === undefined && isMade && isHandedOut(ts, self))
				set("made", parent);
		});
	}

	/** What `Object.assign(this, …)` and its like do to `priority`; `false` for nothing. */
	private onObject(
		self: TS.Expression,
	): "assign" | "later" | "frozen" | false | undefined {
		const { ts } = this.p;
		const call = self.parent;
		if (
			!ts.isCallExpression(call) ||
			!ts.isPropertyAccessExpression(call.expression)
		)
			return undefined;
		const { expression: on, name } = call.expression;
		if (
			!ts.isIdentifier(on) ||
			!/^(Object|Reflect)$/.test(on.text) ||
			!this.p.isBuiltin(on)
		)
			return undefined;
		const [target, key] = call.arguments;
		if (target !== self) return false;
		const hasPriority = (from: TS.Expression | undefined): boolean =>
			!from ||
			!ts.isObjectLiteralExpression(from) ||
			from.properties.some(
				(one) => !one.name || this.isPriorityName(one.name) !== false,
			);
		switch (name.text) {
			case "assign":
				return call.arguments.slice(1).some(hasPriority) && "assign";
			case "set":
				return this.isPriorityKey(key) !== false && "assign";
			// These hold against what `@Guard()` writes.
			case "defineProperty":
				return this.isPriorityKey(key) !== false && "later";
			case "defineProperties":
				return hasPriority(key) && "later";
			case "setPrototypeOf":
				return "later";
			case "freeze":
			case "seal":
			case "preventExtensions":
				return "frozen";
			default:
				return false;
		}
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

function known(priority: Priority): { priority: number; unclear?: Unclear } {
	return priority === UNKNOWN
		? { priority: V4_PRIORITY, unclear: { by: "decorator" } }
		: { priority: priority ?? V4_PRIORITY };
}

const isStatic = (ts: TypeScript, member: TS.ClassElement): boolean =>
	ts.isClassStaticBlockDeclaration(member) ||
	(ts.canHaveModifiers(member) &&
		ts
			.getModifiers(member)
			?.some(({ kind }) => kind === ts.SyntaxKind.StaticKeyword)) ===
		true;

const isOnlyType = (ts: TypeScript, field: TS.PropertyDeclaration): boolean =>
	ts
		.getModifiers(field)
		?.some(
			({ kind }) =>
				kind === ts.SyntaxKind.DeclareKeyword ||
				kind === ts.SyntaxKind.AbstractKeyword,
		) === true;

/** The constructor, or a field that holds no function. */
const isMaking = (ts: TypeScript, member: TS.Node): boolean =>
	ts.isConstructorDeclaration(member) ||
	(ts.isPropertyDeclaration(member) &&
		!(
			member.initializer &&
			(ts.isArrowFunction(member.initializer) ||
				ts.isFunctionExpression(member.initializer))
		));

/** `this`, or `super`, which writes to the same object. */
const isSelf = (ts: TypeScript, node: TS.Node): node is TS.Expression =>
	node.kind === ts.SyntaxKind.ThisKeyword ||
	node.kind === ts.SyntaxKind.SuperKeyword;

/** Whether a function or a class in the member, of the kind asked for, holds a node. */
function isInside(
	ts: TypeScript,
	node: TS.Node,
	member: TS.Node,
	isKind: (at: TS.Node) => boolean,
): boolean {
	for (let at = node.parent; at !== member; at = at.parent)
		if ((ts.isFunctionLike(at) || ts.isClassLike(at)) && isKind(at))
			return true;
	return false;
}

/** `all.forEach((one) => …)`: it is over when the call is. */
const isForEach = (ts: TypeScript, node: TS.Node): boolean =>
	ts.isCallExpression(node.parent) &&
	ts.isPropertyAccessExpression(node.parent.expression) &&
	node.parent.expression.name.text === "forEach";

const isAccess = (
	ts: TypeScript,
	node: TS.Node,
): node is TS.PropertyAccessExpression | TS.ElementAccessExpression =>
	ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);

/** An expression with its `(…)`, `as T` and `!`. */
function around(ts: TypeScript, node: TS.Expression): TS.Expression {
	for (;;) {
		const { parent } = node;
		if (
			ts.isParenthesizedExpression(parent) ||
			ts.isAsExpression(parent) ||
			ts.isTypeAssertionExpression(parent) ||
			ts.isNonNullExpression(parent) ||
			ts.isSatisfiesExpression?.(parent)
		)
			node = parent;
		else return node;
	}
}

/** `this.x = 5`, `+= 5`, `++`, `delete`, `[this.x] = […]`, `for (this.x of …)`. */
function isWritten(ts: TypeScript, node: TS.Expression): boolean {
	const { SyntaxKind } = ts;
	const self = around(ts, node);
	const { parent } = self;
	if (ts.isBinaryExpression(parent)) {
		const { kind } = parent.operatorToken;
		if (
			parent.left === self &&
			kind >= SyntaxKind.FirstAssignment &&
			kind <= SyntaxKind.LastAssignment
		)
			return true;
		return false;
	}
	if (
		ts.isPrefixUnaryExpression(parent) ||
		ts.isPostfixUnaryExpression(parent)
	)
		return (
			parent.operator === SyntaxKind.PlusPlusToken ||
			parent.operator === SyntaxKind.MinusMinusToken
		);
	if (ts.isDeleteExpression(parent)) return true;
	if (ts.isForOfStatement(parent) || ts.isForInStatement(parent))
		return parent.initializer === self;
	if (ts.isSpreadElement(parent)) return isWritten(ts, parent);
	if (ts.isArrayLiteralExpression(parent)) return isWritten(ts, parent);
	if (ts.isPropertyAssignment(parent) || ts.isSpreadAssignment(parent))
		return parent.name !== self && isWritten(ts, parent.parent);
	return false;
}

/** Whether `this` goes somewhere, and is not only compared, copied, read or bound to its own method. */
function isHandedOut(ts: TypeScript, self: TS.Expression): boolean {
	const { SyntaxKind } = ts;
	const { parent } = self;
	if (ts.isCallExpression(parent)) {
		const { expression } = parent;
		return !(
			parent.arguments[0] === self &&
			ts.isPropertyAccessExpression(expression) &&
			/^(bind|call|apply)$/.test(expression.name.text) &&
			isAccess(ts, expression.expression) &&
			isSelf(ts, expression.expression.expression)
		);
	}
	// `const { logger } = this`, `({ logger } = this)`
	if (ts.isVariableDeclaration(parent))
		return !ts.isObjectBindingPattern(parent.name);
	if (ts.isBinaryExpression(parent)) {
		const { kind } = parent.operatorToken;
		if (kind === SyntaxKind.EqualsToken)
			return !ts.isObjectLiteralExpression(parent.left);
		return (
			kind === SyntaxKind.AmpersandAmpersandToken ||
			kind === SyntaxKind.BarBarToken ||
			kind === SyntaxKind.QuestionQuestionToken ||
			kind === SyntaxKind.CommaToken
		);
	}
	return !(
		ts.isSpreadAssignment(parent) ||
		ts.isTypeOfExpression(parent) ||
		ts.isPrefixUnaryExpression(parent) ||
		ts.isIfStatement(parent) ||
		ts.isExpressionStatement(parent)
	);
}
