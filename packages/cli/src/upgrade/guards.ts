/**
 * v4's guard and interceptor classes as v5's: `check()` that answers true
 * or false, and `intercept()` whose `next` is a function. The rules let
 * through only those that read the caller, the path and `next.handle()`.
 */

import type TS from "typescript";
import { Chain } from "./chain";
import type { Class, Classes } from "./classes";
import type { Project } from "./project";
import type { FilePlan, Rewrite } from "./rewrite";

/** What v4 sorts and caches by: the order is written out, and v5 has no cache. */
const V4_FIELDS = new Set(["priority", "cacheable", "cacheKey"]);

export class AroundRoutes {
	private readonly chain: Chain;

	constructor(
		private readonly p: Project,
		private readonly classes: Classes,
		private readonly rewrite: Rewrite,
	) {
		this.chain = new Chain(p, classes);
	}

	guard(node: Class, plan: FilePlan): void {
		const { p, rewrite } = this;
		const { ts } = p;
		const { edits } = plan;
		this.common(node, "Guard", plan);
		const method = this.classes.method(node, "canActivate")!;
		edits.replace(method.name.getStart(), method.name.end, "check");

		const isNamed = [
			...node.members,
			...(this.classes.constructorOf(node)?.parameters ?? []),
		].some((member) => member.name?.getText() === "name");
		const first = node.members.find(
			(member) =>
				!ts.isConstructorDeclaration(member) &&
				!V4_FIELDS.has(member.name?.getText() ?? ""),
		)!;
		if (!isNamed)
			rewrite.before(
				first,
				`readonly name = ${edits.quote}${p.name(node)}${edits.quote}${edits.semicolon}${ts.isMethodDeclaration(first) ? edits.newline : ""}`,
				plan,
			);

		// In v5 an anonymous caller is `undefined`.
		const [context] = method.parameters;
		const asks = this.chain.asksCaller(node);
		for (const { node: question, v5 } of asks?.questions ?? [])
			edits.replace(question.getStart(), question.end, v5);
		if (context && !asks && this.chain.readsCaller(node)) {
			const caller = this.caller(context);
			rewrite.before(
				method.body!.statements[0],
				`if (!${caller}) return false${edits.semicolon}`,
				plan,
			);
		}

		if (context) this.path(context, method, plan);
		const answers = (type: TS.Node): boolean =>
			type.kind === ts.SyntaxKind.BooleanKeyword ||
			(ts.isTypeReferenceNode(type) &&
				p.origin(type.typeName)?.name === "GuardResult");
		p.walk(node, (child) => {
			if (
				ts.isCallExpression(child) &&
				ts.isPropertyAccessExpression(child.expression) &&
				p.origin(child.expression.expression)?.name === "GuardResult"
			) {
				edits.replace(
					child.getStart(),
					child.end,
					String(child.expression.name.text === "allow"),
				);
				return false;
			}
			if (
				(ts.isUnionTypeNode(child) && child.types.every(answers)) ||
				(ts.isTypeReferenceNode(child) && answers(child))
			) {
				edits.replace(child.getStart(), child.end, "boolean");
				return false;
			}
			return true;
		});
		// What it awaited in v4 is there at once in v5.
		const isAsync = method.modifiers?.some(
			({ kind }) => kind === ts.SyntaxKind.AsyncKeyword,
		);
		if (
			!isAsync &&
			method.type &&
			ts.isTypeReferenceNode(method.type) &&
			method.type.typeName.getText() === "Promise"
		)
			edits.insert(method.type.getStart(), "boolean | ");
	}

	/** `context.principal`, or `principal` where the parameter is a pattern. */
	private caller(context: TS.ParameterDeclaration): string {
		const { ts } = this.p;
		if (ts.isObjectBindingPattern(context.name)) {
			const element = context.name.elements.find(
				(one) =>
					(one.propertyName ?? one.name).getText() === "principal",
			);
			if (element) return element.name.getText();
		}
		return `${context.name.getText()}.principal`;
	}

	/** `context.route.params` is `context.params`. */
	private path(
		context: TS.ParameterDeclaration,
		method: TS.MethodDeclaration,
		{ edits }: FilePlan,
	): void {
		const { p } = this;
		const { ts, checker } = p;
		const route = ts.isObjectBindingPattern(context.name)
			? context.name.elements.find(
					(one) =>
						(one.propertyName ?? one.name).getText() === "route",
				)
			: undefined;
		if (route) edits.replace(route.getStart(), route.end, "params");
		const symbol = checker.getSymbolAtLocation(
			route ? route.name : context.name,
		);
		if (!symbol) return;
		p.walk(method.body!, (child) => {
			if (
				!ts.isPropertyAccessExpression(child) ||
				child.name.text !== "params"
			)
				return;
			const from = child.expression;
			if (route && checker.getSymbolAtLocation(from) === symbol)
				edits.replace(from.getStart(), child.end, "params");
			else if (
				ts.isPropertyAccessExpression(from) &&
				from.name.text === "route" &&
				checker.getSymbolAtLocation(from.expression) === symbol
			)
				edits.replace(from.name.getStart(), child.end, "params");
		});
	}

	interceptor(node: Class, plan: FilePlan): void {
		const { p, rewrite } = this;
		const { ts, checker } = p;
		const { edits } = plan;
		this.common(node, "Interceptor", plan);
		const method = this.classes.method(node, "intercept")!;
		const next = method.parameters[1];
		const symbol = next && checker.getSymbolAtLocation(next.name);
		p.walk(node, (child) => {
			if (
				ts.isPropertyAccessExpression(child) &&
				child.name.text === "handle" &&
				symbol !== undefined &&
				checker.getSymbolAtLocation(child.expression) === symbol
			) {
				edits.replace(child.expression.end, child.end, "");
				return false;
			}
			if (
				ts.isTypeReferenceNode(child) &&
				p.origin(child.typeName)?.name === "CallHandler"
			) {
				const gives = child.typeArguments
					? rewrite.written(child.typeArguments[0], plan)
					: "unknown";
				edits.replace(
					child.getStart(),
					child.end,
					`() => Promise<${gives}>`,
				);
				return false;
			}
			return true;
		});
	}

	/** The decorator, v4's fields, and v5's interface, which takes no type. */
	private common(node: Class, decorator: string, plan: FilePlan): void {
		const { p, rewrite } = this;
		const { ts } = p;
		for (const { node: at } of p.v4(node, decorator))
			rewrite.removeDecorator(at, node, plan);
		// What the class's own code names stays.
		const used = new Set<string>();
		p.walk(node, (child) => {
			if (
				ts.isPropertyAccessExpression(child) &&
				child.expression.kind === ts.SyntaxKind.ThisKeyword
			)
				used.add(child.name.text);
		});
		for (const member of node.members)
			if (
				!ts.isConstructorDeclaration(member) &&
				V4_FIELDS.has(member.name?.getText() ?? "") &&
				!used.has(member.name!.getText())
			)
				rewrite.removeMember(member, node, plan);
		for (const { types } of node.heritageClauses ?? [])
			for (const type of types)
				if (
					type.typeArguments &&
					p.origin(type.expression)?.name === "IInterceptor"
				)
					plan.edits.replace(type.expression.end, type.end, "");
	}
}
