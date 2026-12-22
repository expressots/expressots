/**
 * v4's controllers as v5's: one decorator for each route, with its
 * schemas, status, guards and interceptors, and one object for the
 * handler. Method bodies are not touched: the object is taken apart under
 * the names the parameters had.
 */

import type TS from "typescript";
import { Chain, type GuardUse, type InterceptorUse } from "./chain";
import { type ClassRules, isDropped, PART, staysEmpty } from "./class-rules";
import type { Class, Classes } from "./classes";
import { ROUTE_DECORATORS } from "./names";
import type { Decorator, Project } from "./project";
import type { FilePlan, Rewrite } from "./rewrite";

const LINE_WIDTH = 80;
/** The decorators whose content goes into the route's or the controller's. */
const TAKEN_IN = [
	"Http",
	"RequireAuthentication",
	"RequireRoles",
	"UseGuards",
	"UseInterceptors",
];
/** What the handler's object has by any name, when no schema says more. */
const OPEN: Readonly<Record<string, string>> = {
	params: "Record<string, string>",
	query: "Record<string, string | Array<string>>",
	headers: "Record<string, string>",
	cookies: "Record<string, string>",
};

/** One entry of an object literal, a type or a pattern. */
type Entry = [key: string, value: string];

/** One part of the request, as the handler's parameters take it. */
interface Part {
	/** The parameter that takes all of it. */
	whole?: { binding: string; type: string };
	named: Array<{
		name: string;
		binding: string;
		type: string;
		isOptional: boolean;
		/** What checks it in v5. */
		schema: string;
	}>;
	/** A schema the code names. */
	schema?: string;
}

export class Routes {
	private readonly chain: Chain;

	constructor(
		private readonly p: Project,
		private readonly classes: Classes,
		private readonly rules: ClassRules,
		/** Whether the application knows its callers. */
		private readonly authenticates: boolean,
		private readonly rewrite: Rewrite,
	) {
		this.chain = new Chain(p, classes);
	}

	controller(node: Class, plan: FilePlan): void {
		const { p, chain, rewrite } = this;
		const [decorator] = p.v4(node, "controller");
		const guards = chain.guards(node);
		const options: Array<Entry> = [];
		// v5 makes one controller per application and freezes it.
		if (this.classes.dataFields(node).length > 0)
			options.push(["scope", this.quoted("request", plan)]);
		options.push(...this.uses(guards, chain.interceptors(node), plan));
		this.decorator(decorator, "controller", options, node, plan);
		for (const { node: at } of p.v4(node, ...TAKEN_IN))
			rewrite.removeDecorator(at, node, plan);
		for (const member of node.members)
			if (p.ts.isMethodDeclaration(member))
				this.route(member, guards, plan);
	}

	private route(
		member: TS.MethodDeclaration,
		outer: ReadonlyArray<GuardUse>,
		plan: FilePlan,
	): void {
		const { p, chain, rewrite } = this;
		const routes = p.v4(member, ...Object.keys(ROUTE_DECORATORS));
		if (routes.length === 0) return;
		const parts = this.parts(member, plan);
		const options: Array<Entry> = [];
		for (const part of ["params", "query", "headers", "body"]) {
			const schema = this.schema(parts.get(part), plan);
			if (schema) options.push([part, schema]);
		}
		const own = chain.guards(member);
		const used = this.uses(
			this.withCaller(own, outer, parts.has("principal")),
			chain.interceptors(member),
			plan,
			this.details(member, plan),
		);
		// The application's guards deny by default: what v4 left open says so.
		const isOpen =
			this.authenticates &&
			!parts.has("principal") &&
			!chain.needsCaller([...outer, ...own]);
		for (const route of routes) {
			const method = ROUTE_DECORATORS[route.origin.name];
			const status = this.status(member, method, plan);
			this.decorator(
				route,
				method,
				[
					...options,
					...(status ? [["status", status] as Entry] : []),
					...used,
					...(isOpen ? [["public", "true"] as Entry] : []),
				],
				member,
				plan,
			);
		}
		for (const { node: at } of p.v4(member, ...TAKEN_IN))
			rewrite.removeDecorator(at, member, plan);
		this.parameters(member, parts, plan);
	}

	/** Write a decorator of v5 in the place of v4's, with its path. */
	private decorator(
		{ node, args }: Decorator,
		name: string,
		options: ReadonlyArray<Entry>,
		owner: TS.Node,
		plan: FilePlan,
	): void {
		const { edits } = plan;
		const head = `@${this.rewrite.v5(plan, name)}(${this.rewrite.written(args[0], plan)}`;
		const line = `${head}${options.length > 0 ? `, ${object(options)}` : ""})`;
		const indent = edits.indent(node.getStart());
		edits.replace(
			node.getStart(),
			node.end,
			options.length === 0 || fits(line, indent)
				? line
				: `${head}, ${this.block(options, ",", indent, plan)})`,
			{ above: owner.getStart() },
		);
	}

	// ── Status ─────────────────────────────────────────────────────────

	/** The status to write out, where v5's own would be another. */
	private status(
		member: TS.MethodDeclaration,
		method: string,
		plan: FilePlan,
	): string | undefined {
		const { p, rules } = this;
		const [http] = p.v4(member, "Http");
		const status = http && rules.status(http.args[0]);
		const signature = p.checker.getSignatureFromDeclaration(member);
		const gives = signature && rules.returned(signature.getReturnType());
		if (isDropped(method, status)) {
			// With nothing returned, v5 answers 204 by itself.
			const canGive = gives?.value || gives?.null || gives?.unknown;
			if (!staysEmpty(status) || !canGive) return undefined;
		} else if (status === 200) {
			// v5 answers 200 too, but 204 when nothing is returned. A GET
			// that returns nothing was a 404 in v4.
			if (method === "GET" || !(gives?.undefined || gives?.unknown))
				return undefined;
		}
		if (http) return this.rewrite.written(http.args[0], plan);
		if (method !== "POST") return undefined;
		return `${this.statusCode(plan)}.Created`;
	}

	/** `StatusCode`, by the import the file has: v4's works in v5. */
	private statusCode(plan: FilePlan): string {
		const known = this.rewrite.importedAs(
			plan.edits.file,
			"@expressots/core",
			"StatusCode",
		);
		if (!known) return this.rewrite.v5(plan, "StatusCode");
		plan.reused.add(known.text);
		return known.text;
	}

	// ── Guards and interceptors ────────────────────────────────────────

	private uses(
		guards: ReadonlyArray<GuardUse>,
		interceptors: ReadonlyArray<InterceptorUse>,
		plan: FilePlan,
		details = "",
	): Array<Entry> {
		const { rewrite } = this;
		// The first that asks for a caller types the handler's principal.
		const typed = guards.find(({ kind }) => kind !== "class");
		const listed = guards.map((guard) =>
			guard.kind === "class"
				? rewrite.written(guard.named!, plan)
				: `${rewrite.v5(plan, guard.kind === "auth" ? "requireAuth" : "requireRoles")}${guard === typed ? details : ""}(${guard.args.map((arg) => rewrite.written(arg, plan)).join(", ")})`,
		);
		const around = interceptors.map(({ named }) =>
			rewrite.written(named, plan),
		);
		return [
			...(listed.length > 0
				? [["guards", `[${listed.join(", ")}]`] as Entry]
				: []),
			...(around.length > 0
				? [["interceptors", `[${around.join(", ")}]`] as Entry]
				: []),
		];
	}

	/**
	 * A route's guards, with one that asks for a caller where the handler
	 * reads it: v5 types the principal by the route's own guards, and runs
	 * the controller's once all the same.
	 */
	private withCaller(
		own: ReadonlyArray<GuardUse>,
		outer: ReadonlyArray<GuardUse>,
		readsCaller: boolean,
	): ReadonlyArray<GuardUse> {
		const asks = ({ kind }: GuardUse): boolean => kind !== "class";
		if (!readsCaller || own.some(asks)) return own;
		return [
			outer.find(asks) ?? { kind: "auth", args: [], priority: 0 },
			...own,
		];
	}

	/** `<User>` for `@principal() user: Principal<User>`. */
	private details(member: TS.MethodDeclaration, plan: FilePlan): string {
		const { p, rewrite } = this;
		const { ts } = p;
		const type = member.parameters.find(
			(one) => p.v4(one, "principal").length > 0,
		)?.type;
		if (!type || !ts.isTypeReferenceNode(type)) return "";
		if (p.origin(type.typeName)?.name === "Principal")
			return type.typeArguments
				? `<${rewrite.written(type.typeArguments[0], plan)}>`
				: "";
		// A type of the project: `interface Caller extends Principal<User>`.
		return `<${rewrite.written(type, plan)}["details"]>`;
	}

	// ── Parameters ─────────────────────────────────────────────────────

	private parts(
		member: TS.MethodDeclaration,
		plan: FilePlan,
	): Map<string, Part> {
		const { p, rewrite } = this;
		const parts = new Map<string, Part>();
		for (const parameter of member.parameters) {
			const [{ origin, args }] = p.v4(parameter, ...Object.keys(PART));
			const key = PART[origin.name];
			const part: Part = parts.get(key) ?? { named: [] };
			parts.set(key, part);
			const binding =
				rewrite.written(parameter.name, plan) +
				(parameter.initializer
					? ` = ${rewrite.written(parameter.initializer, plan)}`
					: "");
			const name = p.literal(args[0]);
			if (typeof name === "string") {
				part.named.push({
					name: key === "headers" ? name.toLowerCase() : name,
					binding,
					...this.value(parameter, key, plan),
				});
				continue;
			}
			if (args[0]) part.schema = rewrite.written(args[0], plan);
			part.whole = {
				binding,
				type: parameter.type
					? rewrite.written(parameter.type, plan)
					: key === "principal"
						? rewrite.v5(plan, "Principal", true)
						: part.schema
							? `${this.zod(plan, true)}.infer<typeof ${part.schema}>`
							: OPEN[key],
			};
		}
		return parts;
	}

	/** A value taken by name: its type, and what checks it. */
	private value(
		parameter: TS.ParameterDeclaration,
		key: string,
		plan: FilePlan,
	): { type: string; isOptional: boolean; schema: string } {
		const { p, rewrite } = this;
		const { ts } = p;
		const { type } = parameter;
		const kinds = type ? p.checker.getTypeAtLocation(parameter) : undefined;
		const all = kinds ? (kinds.isUnion() ? kinds.types : [kinds]) : [];
		const is = (flags: TS.TypeFlags): boolean =>
			all.some((one) => (one.flags & flags) !== 0);
		// `string | undefined` is said with a `?`.
		const said =
			type && ts.isUnionTypeNode(type)
				? type.types.filter(
						({ kind }) => kind !== ts.SyntaxKind.UndefinedKeyword,
					)
				: type
					? [type]
					: [];
		const text = said.map((one) => rewrite.written(one, plan)).join(" | ");
		const isMissing =
			parameter.questionToken !== undefined ||
			parameter.initializer !== undefined ||
			is(ts.TypeFlags.Undefined);
		// A path has each of its parameters. The query may lack any, and says
		// so; what headers and cookies have is not checked, as in v4.
		const isOptional = key === "query" || (key !== "params" && isMissing);
		if (key === "headers" || key === "cookies")
			return { type: text || "string", isOptional, schema: "" };
		const z = p.hasZod ? this.zod(plan) : "";
		const base = is(ts.TypeFlags.NumberLike)
			? `${z}.coerce.number()`
			: is(ts.TypeFlags.BooleanLike)
				? `${z}.string().transform((value) => value === "true" || value === "1")`
				: `${z}.string()`;
		return {
			type: text || "string",
			isOptional,
			schema: z && base + (isOptional ? ".optional()" : ""),
		};
	}

	/** The schema of a part: the one the code names, or one for the values it takes. */
	private schema(part: Part | undefined, plan: FilePlan): string | undefined {
		if (!part) return undefined;
		if (part.schema) return part.schema;
		const checked = unique(part.named).filter(({ schema }) => schema);
		return checked.length > 0
			? `${this.zod(plan)}.object(${object(checked.map(({ name, schema }) => [this.key(name, plan), schema]))})`
			: undefined;
	}

	/** zod, by the name the file has for it. */
	private zod(plan: FilePlan, isType = false): string {
		return this.rewrite.fromPackage(plan, "zod", "z", isType);
	}

	private parameters(
		member: TS.MethodDeclaration,
		parts: ReadonlyMap<string, Part>,
		plan: FilePlan,
	): void {
		if (parts.size === 0) return;
		const { ts } = this.p;
		const { edits } = plan;
		const names: Array<Entry> = [];
		const types: Array<Entry> = [];
		for (const [key, part] of parts) {
			if (part.whole) {
				names.push([key, part.whole.binding]);
				types.push([key, part.whole.type]);
				continue;
			}
			names.push([
				key,
				object(
					part.named.map(({ name, binding }) => [
						this.key(name, plan),
						binding,
					]),
				),
			]);
			types.push([key, this.typeOf(key, part, plan)]);
		}
		const [first] = member.parameters;
		const closing = member
			.getChildren()
			.find(({ kind }) => kind === ts.SyntaxKind.CloseParenToken)!;
		const line = `${object(names)}: ${object(types, "; ")}`;
		const start = member.name.getStart();
		const indent = edits.indent(start);
		const before = edits.file.text.slice(
			edits.lineStart(start) + indent.length,
			first.pos,
		);
		const after = edits.file.text
			.slice(closing.getStart(), member.body!.getStart() + 1)
			.trimEnd();
		edits.replace(
			first.pos,
			closing.getStart(),
			fits(`${before}${line}${after}`, indent)
				? line
				: `${this.block(names, ",", indent, plan)}: ${this.block(types, ";", indent, plan)}`,
			{ above: member.getStart(), from: first.getStart() },
		);
	}

	/** The type of a part whose values are taken by name. */
	private typeOf(key: string, { named }: Part, plan: FilePlan): string {
		// With no schema v5 gives text by any name, and a required one of
		// its own does not fit that.
		if (named.some(({ schema, isOptional }) => !schema && !isOptional))
			return OPEN[key];
		if (key === "query" && named.some(({ schema }) => !schema))
			return OPEN[key];
		return object(
			unique(named).map(({ name, type, isOptional }) => [
				`${this.key(name, plan)}${isOptional ? "?" : ""}`,
				type,
			]),
			"; ",
		);
	}

	// ── Text ───────────────────────────────────────────────────────────

	private key(name: string, plan: FilePlan): string {
		return /^[A-Za-z_$][\w$]*$/.test(name) ? name : this.quoted(name, plan);
	}

	private quoted(text: string, { edits }: FilePlan): string {
		return `${edits.quote}${text}${edits.quote}`;
	}

	private block(
		entries: ReadonlyArray<Entry>,
		end: string,
		indent: string,
		{ edits }: FilePlan,
	): string {
		return [
			"{",
			...entries.map(
				(entry) => `${indent}${edits.unit}${written(entry)}${end}`,
			),
			`${indent}}`,
		].join(edits.newline);
	}
}

function written([key, value]: Entry): string {
	// `{ id }`, and `{ page = "1" }` for one with a value of its own.
	return value === key || value.startsWith(`${key} = `)
		? value
		: `${key}: ${value}`;
}

/** `{ a, b: c }`, or `{ a: string; b: number }`. */
function object(entries: ReadonlyArray<Entry>, between = ", "): string {
	return `{ ${entries.map(written).join(between)} }`;
}

/** One of each name: a value may be taken twice. */
function unique<T extends { name: string }>(named: ReadonlyArray<T>): Array<T> {
	return named.filter(
		({ name }, index) =>
			named.findIndex((one) => one.name === name) === index,
	);
}

/** Whether new text fits its line. Text of several lines keeps them. */
function fits(text: string, indent: string): boolean {
	return (
		text.includes("\n") ||
		indent.replace(/\t/g, "    ").length + text.length <= LINE_WIDTH
	);
}
