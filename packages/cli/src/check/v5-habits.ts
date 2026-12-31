/**
 * What a habit from NestJS, Express or v4 looks like in the source of a v5
 * application that does not start, and the v5 way of the same thing. The
 * JavaScript error names neither: `(0 , import_core.Injectable) is not a
 * function`, `entries.forEach is not a function`.
 *
 * Loaded only when an application does not start.
 */

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { globSync } from "glob";
import type TS from "typescript";
import { loadTypeScript, type TypeScript } from "../upgrade/typescript";
import { TEST_FILE } from "./unlisted";
import type { Frame } from "./v5-failure";
import { meantKey, type Mistake } from "./v5-mistakes";
import {
	ANSWERS,
	isOfV4,
	namesIn,
	PARTS,
	replacementOf,
	type Replacement,
} from "./v5-names";

const CORE = "@expressots/core";

const PARAMETER = /^(.+?):(\d+):(\d+): ERROR: Parameter decorators only work/m;
/** `(0 , import_core.X) is not a function`, `core.X is not a constructor`. */
const MISSING =
	/([\w$]+)\)? is not a (?:function|constructor)|(?:export named|Export named) '([^']+)'|([\w$]+)\(\) is ExpressoTS v4's/;
/** A missing name that was used, without the name. */
const OF_UNDEFINED =
	/Class extends value undefined|of undefined|undefined is not|decorators\[i\]\) is not/;
const NOT_A_LIST =
	/entries\.forEach|\(reading 'forEach'\)|entries is (?:undefined|null)/;
const NOT_A_PROVIDER = /record\.useClass|new record/;
const NO_HANDLE = /'handle'|target\.prototype\.handle|has no handle\(\)/;
const NOT_LOADED = "two files import each other";

/** Whether the project's source may say more than this error does. */
const isHabit = ({ message, ...error }: Error): boolean =>
	PARAMETER.test(message) ||
	MISSING.test(message) ||
	OF_UNDEFINED.test(message) ||
	NOT_A_LIST.test(message) ||
	NOT_A_PROVIDER.test(message) ||
	NO_HANDLE.test(message) ||
	/ cannot be created| cannot take /.test(message) ||
	String((error as { details?: { why?: string } }).details?.why).includes(
		NOT_LOADED,
	);

/** A use of a name that the project imports from core, and core lacks. */
interface Use {
	name: string;
	node: TS.Identifier;
	/** The use itself, or `core.X` of a namespace import. */
	expression: TS.Expression;
}

/** Exported by core as a type, so an import of it needs `type`. */
const CORE_TYPES = new Set(
	(
		"Input Guard GuardContext GuardInput Identity Principal Authenticator " +
		"Interceptor InterceptorContext InterceptorInput EventHandler Bootstrap " +
		"Shutdown RouteOptions Token TypedToken Class ModuleEntry ProviderInput"
	).split(" "),
);

const LISTS = { guards: "guard", interceptors: "interceptor" } as const;
type List = keyof typeof LISTS;

/** The parts a route's options have a schema for. */
const CHECKED = new Set(["body", "params", "query", "headers"]);

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);
const isString = (text: string): boolean => /^["'`]/.test(text);

/** Whether the project has v4's adapter too. */
function onBoth(root: string): boolean {
	try {
		const { dependencies, devDependencies } = JSON.parse(
			readFileSync(join(root, "package.json"), "utf8"),
		) as Record<string, Record<string, string> | undefined>;
		return (
			"@expressots/adapter-express" in
			{ ...dependencies, ...devDependencies }
		);
	} catch {
		return false;
	}
}

/** NestJS takes `"users"` for a path. */
const rooted = (path: string): string =>
	path.replace(/^(["'`])(?!\/)/, "$1/").replace(/^'(.*)'$/, '"$1"');

/** `A`, `A and B`, `A, B and C`. */
const listing = (all: ReadonlyArray<string>): string =>
	all.length < 2
		? all.join("")
		: `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;

/**
 * Whether two absolute paths are one file. TypeScript writes its file names
 * with forward slashes, and Node.js does not on Windows.
 */
export const isSameFile = (one: string, other: string): boolean => {
	const [first, second] = [one, other].map((file) =>
		file
			.replace(/\\/g, "/")
			.replace(/^[a-z]:/, (drive) => drive.toUpperCase()),
	);
	return first === second;
};

const ROUTE = /^(?:GET|POST|PUT|PATCH|DELETE)$/i;

/** Decorators whose meaning is an option of the route or of the controller. */
const AS_OPTIONS = new Set(
	(
		"UseGuards RequireAuthentication RequireAuth RequireRoles RequireRole Roles " +
		"RequirePermissions RequirePermission RequireOwnership RequireResourceOwner " +
		"Public UseInterceptors HttpCode Validate ValidateDTO UsePipes FileUpload"
	).split(" "),
);
/** Of those, what a controller has too. */
const OF_CLASS =
	/^(?:UseGuards|UseInterceptors|Roles$|Require(?:Auth|Role|Perm|Owner|Resource))/;
/** What makes a guard where a value stands. */
const GUARD_MAKER =
	/^(?:AuthGuard|AuthenticatedGuard|RequireAuth|RoleGuard|RequireRole|RequirePermission)$/;

const GUARD_SHAPE =
	"an object or a class with a name, and check() that gives true to let the request in";
const INTERCEPTOR_SHAPE =
	"an object or a class with intercept(context, next) that returns what next() gives";

/** `OwnerGuard must be a v5 guard: …`, of all that are carried over. */
const mustBe = (
	names: ReadonlyArray<string>,
	kind: string,
	shape: string,
): string => {
	const all = [...new Set(names)];
	return all.length > 1
		? `${listing(all)} must be v5 ${kind}s: each ${shape}.`
		: `${all[0]} must be a v5 ${kind}: ${shape}.`;
};

/** A decorator or a call, by its name. */
interface Call {
	name: string;
	args: ReadonlyArray<TS.Expression>;
}

/** What several decorators and the options beside them come to in v5. */
interface Combined {
	options: string;
	/** What the project still has to do for it to be the same. */
	notes: Array<string>;
}

class Habits {
	private readonly ts: TypeScript;
	private readonly sources: Array<TS.SourceFile>;
	private readonly core: ReadonlySet<string>;
	private readonly statuses: ReadonlyArray<string>;

	constructor(
		appFile: string,
		private readonly frames: ReadonlyArray<Frame>,
		private readonly root: string,
	) {
		const folder = dirname(resolve(appFile));
		this.ts = loadTypeScript(folder);
		const files = new Set(
			globSync("**/*.{ts,tsx,mts,cts}", {
				cwd: folder,
				ignore: "**/node_modules/**",
			})
				.sort()
				.map((file) => join(folder, file)),
		);
		// A source map can name a file that is not there.
		for (const { file } of frames)
			if (/\.[cm]?tsx?$/.test(file) && existsSync(file))
				files.add(resolve(file));
		this.sources = [...files]
			.filter((file) => !TEST_FILE.test(file))
			.map((file) =>
				this.ts.createSourceFile(
					file,
					readFileSync(file, "utf8"),
					this.ts.ScriptTarget.Latest,
					true,
				),
			);
		const core = createRequire(resolve(appFile))(CORE) as Record<
			string,
			object | undefined
		>;
		const names = Object.keys(core);
		this.statuses = Object.keys(core.StatusCode ?? {});
		// Core keeps four names of v4 that only throw EXP1012. A project on
		// both versions is told by core itself how to stay on v4.
		this.core = new Set(
			names.filter((name) => onBoth(root) || !replacementOf(name)),
		);
	}

	private line(node: TS.Node): number {
		const source = node.getSourceFile();
		return (
			source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
		);
	}

	private at(node: TS.Node): string {
		return `${relative(this.root, node.getSourceFile().fileName).replace(/\\/g, "/")}:${this.line(node)}`;
	}

	private each(node: TS.Node, visit: (node: TS.Node) => void): void {
		visit(node);
		this.ts.forEachChild(node, (child) => this.each(child, visit));
	}

	private find<T extends TS.Node>(
		is: (node: TS.Node) => node is T,
	): Array<T> {
		const found: Array<T> = [];
		for (const source of this.sources)
			this.each(source, (node) => {
				if (is(node)) found.push(node);
			});
		return found;
	}

	/** The node a frame of the stack stands on, the innermost frame first. */
	private onFrame<T>(
		all: ReadonlyArray<T>,
		nodeOf: (one: T) => TS.Node,
	): T | undefined {
		for (const { file, line } of this.frames) {
			const found = all.find((one) => {
				const node = nodeOf(one);
				return (
					isSameFile(node.getSourceFile().fileName, resolve(file)) &&
					this.line(node) === line
				);
			});
			if (found) return found;
		}
		return undefined;
	}

	private decoratorsOf(node: TS.Node): ReadonlyArray<TS.Decorator> {
		return this.ts.canHaveModifiers(node) || this.ts.isParameter(node)
			? ((
					node as { modifiers?: TS.NodeArray<TS.ModifierLike> }
				).modifiers?.filter(this.ts.isDecorator) ?? [])
			: [];
	}

	/** `Body` and the arguments of `@Body("id")` or of `@core.Body`. */
	private decoration({ expression }: TS.Decorator): {
		name: string;
		args: ReadonlyArray<string>;
	} {
		const called = this.ts.isCallExpression(expression);
		return {
			name: (called ? expression.expression : expression)
				.getText()
				.replace(/^.*\./s, ""),
			args: called
				? expression.arguments.map((arg) => oneLine(arg.getText()))
				: [],
		};
	}

	/** The decorator or the call as {@link Call}: its arguments are nodes. */
	private callOf(node: TS.Expression): Call {
		const { ts } = this;
		const isCalled = ts.isCallExpression(node) || ts.isNewExpression(node);
		return {
			name: (isCalled ? node.expression : node)
				.getText()
				.replace(/^.*\./s, ""),
			args: (isCalled && node.arguments) || [],
		};
	}

	/** Whether a parameter or a variable around the node has this name. */
	private isShadowed(node: TS.Node, name: string): boolean {
		const { ts } = this;
		const binds = (binding: TS.BindingName): boolean =>
			ts.isIdentifier(binding)
				? binding.text === name
				: binding.elements.some(
						(one) => ts.isBindingElement(one) && binds(one.name),
					);
		for (let up = node.parent; up && !ts.isSourceFile(up); up = up.parent) {
			if (
				ts.isFunctionLike(up) &&
				up.parameters.some((each) => binds(each.name))
			)
				return true;
			if (
				ts.isBlock(up) &&
				up.statements.some(
					(each) =>
						ts.isVariableStatement(each) &&
						each.declarationList.declarations.some((one) =>
							binds(one.name),
						),
				)
			)
				return true;
		}
		return false;
	}

	/** Every use, as a value, of a name that core lacks; and names only imported. */
	private lacking(): { uses: Array<Use>; idle: Array<Use> } {
		const { ts, core } = this;
		const uses: Array<Use> = [];
		const idle: Array<Use> = [];
		for (const source of this.sources) {
			const names = new Map<string, TS.ImportSpecifier>();
			const spaces = new Set<string>();
			for (const statement of source.statements) {
				if (
					!ts.isImportDeclaration(statement) ||
					!ts.isStringLiteral(statement.moduleSpecifier) ||
					statement.moduleSpecifier.text !== CORE ||
					statement.importClause?.isTypeOnly
				)
					continue;
				const bindings = statement.importClause?.namedBindings;
				if (!bindings) continue;
				if (ts.isNamespaceImport(bindings))
					spaces.add(bindings.name.text);
				else
					for (const one of bindings.elements)
						if (
							!one.isTypeOnly &&
							!core.has((one.propertyName ?? one.name).text)
						)
							names.set(one.name.text, one);
			}
			if (!names.size && !spaces.size) continue;
			const used = new Set<string>();
			const visit = (node: TS.Node): void => {
				if (
					ts.isImportDeclaration(node) ||
					ts.isInterfaceDeclaration(node) ||
					ts.isTypeAliasDeclaration(node) ||
					(ts.isHeritageClause(node) &&
						node.token === ts.SyntaxKind.ImplementsKeyword) ||
					(ts.isTypeNode(node) &&
						!ts.isExpressionWithTypeArguments(node))
				)
					return;
				if (ts.isIdentifier(node)) {
					const { parent } = node;
					const isName =
						(parent as { name?: TS.Node }).name === node &&
						!ts.isShorthandPropertyAssignment(parent);
					const one = names.get(node.text);
					if (one && !isName && !this.isShadowed(node, node.text)) {
						used.add(node.text);
						uses.push({
							name: (one.propertyName ?? one.name).getText(),
							node,
							expression: node,
						});
					} else if (
						isName &&
						ts.isPropertyAccessExpression(parent) &&
						spaces.has(
							parent.expression
								.getText()
								.replace(/^\(?([\w$]+).*$/s, "$1"),
						) &&
						!core.has(node.text)
					)
						uses.push({
							name: node.text,
							node,
							expression: parent,
						});
				}
				ts.forEachChild(node, visit);
			};
			visit(source);
			for (const [local, one] of names)
				if (!used.has(local))
					idle.push({
						name: (one.propertyName ?? one.name).getText(),
						node: one.name as TS.Identifier,
						expression: one.name as TS.Identifier,
					});
		}
		return { uses, idle };
	}

	/** The name core lacks that threw the error. */
	missing(error: Error): Mistake | undefined {
		const { ts } = this;
		const { uses, idle } = this.lacking();
		if (!uses.length && !idle.length) return undefined;
		const [, called, exported, v4] = MISSING.exec(error.message) ?? [];
		const said = called ?? exported ?? v4;
		const named = (all: ReadonlyArray<Use>): Array<Use> =>
			all.filter(({ name, node }) => name === said || node.text === said);
		const isListed = ({ expression }: Use): boolean =>
			ts.isArrayLiteralExpression(expression.parent);
		const isBare = ({ expression }: Use): boolean =>
			ts.isDecorator(expression.parent);
		const why = (error as { details?: { why?: string } }).details?.why;

		let use: Use | undefined;
		if (why?.includes(NOT_LOADED)) use = uses.find(isListed);
		else if (said && named([...uses, ...idle]).length) {
			const all = named(uses);
			use =
				this.onFrame(all, ({ node }) => node) ??
				all[0] ??
				named(idle)[0];
		} else if (/decorators\[i\]/.test(error.message))
			use = uses.find(isBare);
		else if (OF_UNDEFINED.test(error.message))
			use = this.onFrame(uses, ({ node }) => node);
		if (!use) return undefined;

		const parameter = use.node.parent && this.parameterAround(use.node);
		if (parameter) return this.parameter(parameter);
		const { name, node } = use;
		const others = new Map(
			uses
				.filter((one) => one.name !== name)
				.map((one) => [one.name, one] as const)
				.reverse(),
		);
		const also = [...others.values()]
			.reverse()
			.slice(0, 5)
			.map((one) => `${one.name} (${this.at(one.node)})`);
		const mistake = {
			level: "error" as const,
			...(isOfV4(name) ? { code: "EXP1012" } : {}),
			summary: `${CORE} has no ${name}.`,
			file: this.at(node),
		};
		const more = also.length
			? ` Core has no ${also.join(", ")} either.`
			: "";
		if (CORE_TYPES.has(name) && idle.includes(use))
			return {
				...mistake,
				code: undefined,
				summary: `${name} of ${CORE} is a type, and is imported as a value.`,
				why: "A type is gone when the code runs, so the import finds nothing.",
				fix: `Write import { type ${name} } from "${CORE}".`,
			};
		const carried = this.carried(use);
		if (carried)
			return {
				...mistake,
				why: `It is a name of NestJS or of ExpressoTS v4.${more}`,
				fix: carried,
			};
		const row = replacementOf(name);
		if (row) {
			const { write, place, note = row.note } = this.inPlace(row, use);
			const imports = namesIn(write, this.core).join(", ");
			const types = [...CORE_TYPES]
				.filter((type) => write.includes(`: ${type} =`))
				.map((type) => `type ${type}`)
				.join(", ");
			const fromCore = [imports, types].filter(Boolean).join(", ");
			const from =
				row.from ?? (/\bz\.\w+\(/.test(write) ? "zod" : undefined);
			const others =
				from === "zod"
					? "z"
					: write
							.match(
								/\b(?:cors|secureHeaders|requestLog|rateLimit|serve)\b/g,
							)
							?.join(", ");
			const takes = [
				fromCore && `${fromCore} from "${CORE}"`,
				from && `${others} from "${from}"`,
			].filter(Boolean);
			return {
				...mistake,
				why: `${row.from?.startsWith("@expressots/micro") && !isOfV4(name) ? `It comes from ${row.from}.` : "It is a name of NestJS or of ExpressoTS v4."}${more}`,
				fix: `Write ${write} ${place}${takes.length ? `, with ${takes.join(" and ")}` : ""}.${note ? ` ${note}` : ""}${v4 ? " For a whole project of v4, run npx expressots upgrade." : ""}`,
			};
		}
		if (name in PARTS || ANSWERS.has(name))
			return {
				...mistake,
				why: `A v5 handler gets one object, with body, params, query, headers, cookies, principal and request.${more}`,
				fix: ANSWERS.has(name)
					? "Return the answer from the handler: a value, or a Response, as in return Response.json({ ok: true }, { headers })."
					: `Take ${PARTS[name]} from that object: one({ ${PARTS[name]} }: Input), with type Input from "${CORE}".`,
			};
		const near =
			name.length > 4
				? meantKey(
						name,
						[...this.core].filter(
							(one) => !isOfV4(one) && one !== "ENVIRONMENT",
						),
					)
				: undefined;
		return {
			...mistake,
			why: `The import gives undefined.${more}`,
			fix: near
				? `Write ${near} in place of ${name}.`
				: `Remove ${name}, or import it from the package that has it. node_modules/${CORE}/llms.txt lists what core has.${this.mayDecide(use) ? ` If ${name} decides who gets in, carry that over to guards: ${GUARD_SHAPE}.` : ""}`,
		};
	}

	/** Whether the name may be a check: a decorator, or used by another one. */
	private mayDecide({ node }: Use): boolean {
		const { ts } = this;
		let up: TS.Node = node;
		while (up.parent && !ts.isDecorator(up) && !ts.isStatement(up))
			up = up.parent;
		return (
			ts.isDecorator(up) || /Guard|^Require|^SetMetadata$/.test(node.text)
		);
	}

	/** Whether the project itself declares the name, so what it does is not known. */
	private isOwn(name: string): boolean {
		const { ts } = this;
		return (
			this.find(
				(node): node is TS.Declaration =>
					(ts.isClassDeclaration(node) ||
						ts.isFunctionDeclaration(node) ||
						ts.isVariableDeclaration(node)) &&
					node.name?.getText() === name,
			).length > 0
		);
	}

	/** Roles as `requireRoles()` takes them: v4 and v5 let in who has any one. */
	private roles(args: ReadonlyArray<TS.Expression>): string {
		const { ts } = this;
		return args
			.flatMap((arg) => {
				const one = this.bare(arg);
				return ts.isArrayLiteralExpression(one)
					? [...one.elements]
					: [one];
			})
			.map((one) => oneLine(one.getText()))
			.join(", ");
	}

	/**
	 * An entry of `guards` for a guard of the project. `requireAuth()` stands
	 * for what is certainly the same; every other guard keeps its name, and
	 * `kept` has what the project has to look at.
	 */
	private guard(
		entry: TS.Expression,
		kept: Array<string>,
		notes: Array<string>,
	): string {
		const { ts } = this;
		const one = this.bare(entry);
		const { name, args } = this.callOf(one);
		const text = oneLine(entry.getText());
		if (!this.isOwn(name)) {
			if (
				/^(?:requireAuth|RequireAuth|AuthenticatedGuard)$/.test(name) ||
				// Passport's "local" is the sign-in itself, with a password.
				(name === "AuthGuard" && !/\blocal\b/.test(text))
			)
				return "requireAuth()";
			if (name === "RequireRole" && args.length)
				return `requireRoles(${this.roles(args)})`;
			if (name === "RoleGuard" && args.length === 1)
				return ts.isArrayLiteralExpression(this.bare(args[0]))
					? `requireRoles(${this.roles(args)})`
					: `requireRoles(...${oneLine(args[0].getText())})`;
			if (name === "RequirePermission" && args.length)
				return this.permission(args[0], notes);
			if (name === "RequireResourceOwner")
				return this.owner(name, args, notes);
			if (/^(?:combine|sequence|any)Guards$/.test(name))
				return `${name === "anyGuards" ? name : "combineGuards"}(${args.map((arg) => this.guard(arg, kept, notes)).join(", ")})`;
			if (name === "requireRoles") return text;
		}
		kept.push(
			ts.isIdentifier(one) ||
				ts.isCallExpression(one) ||
				ts.isNewExpression(one)
				? name
				: text,
		);
		return text;
	}

	/** v5 has no permissions beside the roles. */
	private permission(arg: TS.Expression, notes: Array<string>): string {
		const text = oneLine(arg.getText());
		notes.push(
			`v5 has no permissions beside roles: your Authenticator has to return ${text} in roles.`,
		);
		return `requireRoles(${text})`;
	}

	/** Who owns it is known to the project's `isResourceOwner()` alone. */
	private owner(
		name: string,
		args: ReadonlyArray<TS.Expression>,
		notes: Array<string>,
	): string {
		const param = args.length ? oneLine(args[0].getText()) : '"id"';
		notes.push(
			`isOwner carries over ${name}(${args.length ? param : ""}): write export const isOwner: Guard = { name: "isOwner", check: () => false }; with type Guard from "${CORE}". It refuses everybody until check({ principal, params }) compares the caller with params[${param}], as your isResourceOwner() did.`,
		);
		return "isOwner";
	}

	/** Whether options kept in a const have the list. */
	private hasList(value: TS.Expression, list: List): boolean | undefined {
		const { ts } = this;
		const one = this.bare(value);
		if (ts.isObjectLiteralExpression(one)) {
			if (one.properties.some((each) => each.name?.getText() === list))
				return true;
			const spreads = one.properties.filter(ts.isSpreadAssignment);
			return spreads.length ? undefined : false;
		}
		if (!ts.isIdentifier(one)) return undefined;
		const made = this.find(ts.isVariableDeclaration).filter(
			(each) => each.name.getText() === one.text && each.initializer,
		);
		return made.length === 1 && !ts.isIdentifier(made[0].initializer!)
			? this.hasList(made[0].initializer!, list)
			: undefined;
	}

	/**
	 * The options that decorators on one target come to, with those that the
	 * route has already: one list of guards and one of interceptors, since the
	 * last of two keys would win.
	 */
	private combined(
		calls: ReadonlyArray<Call>,
		given: ReadonlyArray<TS.Expression>,
		verb: string,
	): Combined {
		const { ts } = this;
		const options = new Map<string, string>();
		const lists: Record<List, Array<string>> = {
			guards: [],
			interceptors: [],
		};
		const kept: Record<List, Array<string>> = {
			guards: [],
			interceptors: [],
		};
		const spreads: Array<{ text: string; value: TS.Expression }> = [];
		const notes: Array<string> = [];
		const add = (
			list: List,
			value: TS.Expression,
			isNew: boolean,
		): void => {
			const one = this.bare(value);
			if (ts.isArrayLiteralExpression(one)) {
				for (const each of one.elements) add(list, each, isNew);
				return;
			}
			const entry =
				list === "guards" && !ts.isSpreadElement(one)
					? this.guard(value, isNew ? kept.guards : [], notes)
					: oneLine(value.getText());
			if (isNew && list === "interceptors") {
				const { name, args } = this.callOf(one);
				if (name === "FileInterceptor" && args[0]) {
					const field = oneLine(args[0].getText());
					options.set(
						"body",
						`body: z.object({ ${isString(field) ? JSON.stringify(field.slice(1, -1)) : `[${field}]`}: z.file() })`,
					);
					return;
				}
				kept.interceptors.push(name);
			}
			if (isNew && ts.isSpreadElement(one)) kept[list].push(entry);
			lists[list].push(entry);
		};

		const spread = (value: TS.Expression): void => {
			const text = oneLine(value.getText());
			options.set(`...${text}`, `...${text}`);
			spreads.push({ text, value });
			for (const list of ["guards", "interceptors"] as const)
				if (this.hasList(value, list))
					lists[list].push(`...${text}.${list}`);
		};
		for (const each of given) {
			const one = this.bare(each);
			if (ts.isObjectLiteralExpression(one))
				for (const property of one.properties) {
					const key = property.name?.getText();
					if (ts.isSpreadAssignment(property)) {
						spread(property.expression);
					} else if (key === "guards" || key === "interceptors") {
						const value = ts.isPropertyAssignment(property)
							? this.bare(property.initializer)
							: undefined;
						if (value && ts.isArrayLiteralExpression(value))
							add(key, value, false);
						else
							lists[key].push(
								`...${value ? `(${oneLine(value.getText())})`.replace(/^\(([\w$.]+)\)$/, "$1") : key}`,
							);
					} else options.set(key ?? "", oneLine(property.getText()));
				}
			else if (AS_OPTIONS.has(this.callOf(one).name))
				calls = [...calls, this.callOf(one)];
			else if (ts.isIdentifier(one) && given.length === 1) {
				spread(one);
			} else
				notes.push(
					`The route was given ${oneLine(one.getText())} too: carry over what it does, a check to guards and the rest to middleware.`,
				);
		}
		for (const { name, args } of calls) {
			const schema = (value?: TS.Expression): void => {
				const part = verb === "GET" ? "query" : "body";
				const made = value && this.bare(value);
				const inner =
					made && ts.isNewExpression(made)
						? made.arguments?.find((arg) => ts.isIdentifier(arg))
						: made;
				if (inner && !/^(?:\w*Pipe|\{.*)$/s.test(inner.getText())) {
					const text = oneLine(inner.getText());
					options.set(part, `${part}: ${text}`);
					const isClass = this.find(ts.isClassLike).some(
						(one) => one.name?.text === text,
					);
					if (isClass || name === "ValidateDTO")
						notes.push(
							`${text} must be a schema, as z.object({ ... }), not a class.`,
						);
				} else if (!options.has(part)) {
					options.set(part, `${part}: CreateUserSchema`);
					notes.push(
						`CreateUserSchema stands for your schema of the ${part}, which @${name} does not name.`,
					);
				}
			};
			if (name === "UseGuards")
				for (const arg of args) add("guards", arg, true);
			else if (name === "UseInterceptors")
				for (const arg of args) add("interceptors", arg, true);
			else if (/^RequireAuth/.test(name))
				lists.guards.push("requireAuth()");
			else if (/^(?:RequireRoles?|Roles)$/.test(name)) {
				lists.guards.push(`requireRoles(${this.roles(args)})`);
				if (!args.length)
					notes.push(
						`Name the roles in requireRoles(): @${name} has none.`,
					);
			} else if (/^RequirePermissions?$/.test(name))
				lists.guards.push(
					...args.map((arg) => this.permission(arg, notes)),
				);
			else if (/^Require(?:Ownership|ResourceOwner)$/.test(name))
				lists.guards.push(this.owner(`@${name}`, args, notes));
			else if (name === "Public") options.set("public", "public: true");
			else if (name === "HttpCode")
				options.set("status", `status: ${this.status(args[0])}`);
			else if (name === "FileUpload") {
				options.set("maxBodySize", "maxBodySize: 5 * 1024 * 1024");
				options.set("body", "body: z.object({ avatar: z.file() })");
				notes.push(
					"avatar and the size are examples: write your own field and limit.",
				);
			} else schema(args[0]);
		}
		for (const list of ["guards", "interceptors"] as const) {
			const all = [...new Set(lists[list])];
			if (!all.length) continue;
			options.set(list, `${list}: [${all.join(", ")}]`);
			for (const { text, value } of spreads)
				if (this.hasList(value, list) === undefined)
					notes.push(
						`If ${text} has ${list}, write ...${text}.${list} in this list too: the list replaces it.`,
					);
		}
		if (kept.guards.length)
			notes.unshift(mustBe(kept.guards, "guard", GUARD_SHAPE));
		if (
			kept.guards.includes("RolesGuard") &&
			calls.some(({ name }) => name === "Roles")
		)
			notes.push(
				"If RolesGuard only compares the roles of @Roles, requireRoles() does that, and RolesGuard can go.",
			);
		if (kept.interceptors.length)
			notes.push(
				mustBe(kept.interceptors, "interceptor", INTERCEPTOR_SHAPE),
			);
		return {
			options: [...options.values()].join(", "),
			notes: [...new Set(notes)],
		};
	}

	/** `204` as it is, and `HttpStatus.NO_CONTENT` as `StatusCode.NoContent`. */
	private status(arg: TS.Expression | undefined): string {
		if (!arg) return "StatusCode.OK";
		const text = oneLine(arg.getText());
		const [, name] = /^HttpStatus\.(\w+)$/.exec(text) ?? [];
		const same = this.statuses.find(
			(one) =>
				one.toLowerCase() === name?.replace(/_/g, "").toLowerCase(),
		);
		return same ? `StatusCode.${same}` : text;
	}

	/**
	 * What to do about a guard that core lacks, where it stands as a value.
	 * `undefined` for every other name.
	 */
	private carried({ name, node, expression }: Use): string | undefined {
		const { ts } = this;
		let entry: TS.Expression = expression;
		if (
			(ts.isCallExpression(entry.parent) ||
				ts.isNewExpression(entry.parent)) &&
			entry.parent.expression === entry
		)
			entry = entry.parent;
		const { parent } = entry;
		if (ts.isDecorator(parent)) return undefined;
		if (ts.isExpressionWithTypeArguments(parent)) {
			const owner = parent.parent.parent;
			return /Guard$/.test(name) && ts.isClassLike(owner)
				? `Write ${owner.name?.text ?? "the class"} without extends, as a v5 guard: ${GUARD_SHAPE}. ${/^Auth/.test(name) ? `What ${name} did is check({ principal }) { return principal !== undefined; }` : `Carry over what ${name} checked`}, together with what the class itself checks.`
				: undefined;
		}
		let list: TS.Node = parent;
		let up: TS.Node = node;
		while (up.parent && !ts.isDecorator(up) && !ts.isStatement(up)) {
			up = up.parent;
			if (ts.isPropertyAssignment(up) && up.name.getText() === "guards")
				list = up;
		}
		// The whole decorator is written anew: see inPlace().
		if (
			ts.isDecorator(up) &&
			AS_OPTIONS.has(this.callOf(up.expression).name)
		)
			return undefined;
		if (
			/^(?:UseGuards|applyDecorators)$/.test(
				this.outer(entry)?.name ?? "",
			)
		)
			return undefined;
		const isListed = ts.isPropertyAssignment(list);
		if (!isListed && !GUARD_MAKER.test(name)) return undefined;
		const kept: Array<string> = [];
		const notes: Array<string> = [];
		const write = this.guard(entry, kept, notes);
		const text = oneLine(entry.getText());
		if (kept.length)
			return isListed
				? `Write ${name} yourself, and keep it in guards: ${GUARD_SHAPE}. Core has no such guard, so carry over what it checked.`
				: undefined;
		const imports = namesIn(write, this.core).join(", ");
		return [
			`Write ${write} ${text === name ? "in its place" : `in place of ${text}`}${imports ? `, with ${imports} from "${CORE}"` : ""}.`,
			...notes,
		].join(" ");
	}

	/** The call that has the expression as an argument. */
	private outer(node: TS.Node): Call | undefined {
		const { parent } = node;
		return this.ts.isCallExpression(parent) && parent.expression !== node
			? this.callOf(parent)
			: undefined;
	}

	/** The replacement with the project's own path, method, classes and options. */
	private inPlace(
		{ write, place }: Replacement,
		{ node, expression }: Use,
	): { write: string; place: string; note?: string } {
		const { ts } = this;
		let up: TS.Node = node;
		while (up.parent && !ts.isDecorator(up) && !ts.isStatement(up))
			up = up.parent;
		const said = (path: string, verb: string, all: Combined): string =>
			`@${verb}(${path}${all.options && `, { ${all.options} }`})`;
		const noteOf = ({ notes }: Combined): { note?: string } =>
			notes.length ? { note: notes.join(" ") } : {};
		/** Without a route, the example of the table with what was written. */
		const example = (calls: ReadonlyArray<Call>) => {
			const [, verb = "GET"] = /^@(\w+)/.exec(write) ?? [];
			const all = this.combined(calls, [], verb);
			return { write: said('"/"', verb, all), place, ...noteOf(all) };
		};
		if (!ts.isDecorator(up)) {
			let call: TS.Node = expression;
			while (
				ts.isCallExpression(call.parent) &&
				!AS_OPTIONS.has(
					ts.isCallExpression(call) ? this.callOf(call).name : "",
				)
			)
				call = call.parent;
			if (
				!ts.isCallExpression(call) ||
				!AS_OPTIONS.has(this.callOf(call).name)
			)
				return { write, place };
			// `applyDecorators(UseGuards(A), Roles("editor"))` is one decorator.
			const calls = ts.isCallExpression(call.parent)
				? call.parent.arguments
				: [call];
			return example(
				calls
					.map((one) => this.callOf(one))
					.filter((one) => AS_OPTIONS.has(one.name)),
			);
		}
		const target = up.parent;
		const own = this.callOf(up.expression);
		const isClass = ts.isClassLike(target);
		if (isClass && /= createModule\(/.test(write)) {
			const { list } = this.listOf(own.args[0]);
			return ts.isCallExpression(up.expression)
				? {
						write: `export const ${target.name?.text ?? "UserModule"} = createModule([${list || "UserController, UserService"}]);`,
						place: "in place of the class",
					}
				: { write, place };
		}
		const [, decorator, options] =
			/^@(\w+)\("[^"]*"(?:, \{ (.+) \})?\)$/.exec(write) ?? [];
		const isOption = AS_OPTIONS.has(own.name);
		if (!isOption && !decorator) return { write, place };
		const all = this.decoratorsOf(target).map((one) =>
			this.callOf(one.expression),
		);
		const beside = all.find((one) =>
			isClass ? /^controller$/i.test(one.name) : ROUTE.test(one.name),
		);
		const calls = all.filter((one) =>
			isClass ? OF_CLASS.test(one.name) : AS_OPTIONS.has(one.name),
		);
		if (
			!beside ||
			(isClass
				? isOption && !OF_CLASS.test(own.name)
				: decorator === "controller")
		)
			return isOption ? example([own]) : { write, place };
		const [path, ...given] = beside.args;
		const verb = isClass ? "controller" : beside.name.toUpperCase();
		const combined = this.combined(calls, given, verb);
		// `{ scope: "request" }` of the table.
		if (isClass && !isOption && options)
			combined.options = [combined.options, options]
				.filter(Boolean)
				.join(", ");
		const replaced = new Set([
			...calls.map((one) => one.name),
			own.name,
			beside.name,
		]);
		return {
			write: said(
				path ? rooted(oneLine(path.getText())) : '"/"',
				verb,
				combined,
			),
			place: `above the ${isClass ? "class" : "method"}, in place of ${listing([...replaced].map((one) => `@${one}`))}`,
			...noteOf(combined),
		};
	}

	private parameterAround(
		node: TS.Node,
	): TS.ParameterDeclaration | undefined {
		for (let up = node.parent; up; up = up.parent) {
			if (this.ts.isDecorator(up))
				return this.ts.isParameter(up.parent) ? up.parent : undefined;
			if (this.ts.isStatement(up)) return undefined;
		}
		return undefined;
	}

	/** A decorator on a parameter, which esbuild refuses by its place. */
	parameterAt(message: string): Mistake | undefined {
		const [, file, line] = PARAMETER.exec(message) ?? [];
		const decorated = this.find(this.ts.isParameter).filter(
			(one) =>
				isSameFile(
					one.getSourceFile().fileName,
					resolve(this.root, file),
				) && this.decoratorsOf(one).length > 0,
		);
		const found =
			decorated.find((one) => this.line(one) === Number(line)) ??
			decorated[0];
		return found && this.parameter(found);
	}

	private parameter(parameter: TS.ParameterDeclaration): Mistake | undefined {
		const { ts } = this;
		const method = parameter.parent;
		const owner = method.parent;
		if (!ts.isClassLike(owner)) return undefined;
		const className = owner.name?.text ?? "the class";
		const [first] = this.decoratorsOf(parameter);
		const { name } = this.decoration(first);
		const file = this.at(parameter);
		if (ts.isConstructorDeclaration(method))
			return this.injected(method, className, name, file);
		const methodName = method.name?.getText() ?? "handler";
		const mistake = {
			level: "error" as const,
			...(isOfV4(name) ? { code: "EXP1012" } : {}),
			summary: `${className}.${methodName}() has @${name} on a parameter.`,
			file,
			why: "v5 has no parameter decorators: a handler gets one object, checked by the schemas in its route's options.",
		};
		const route = this.decoratorsOf(method)
			.map((one) => this.decoration(one))
			.find((one) => /^(?:GET|POST|PUT|PATCH|DELETE)$/i.test(one.name));
		if (!route)
			return {
				...mistake,
				fix: `Remove @${name} from ${methodName}(), and pass it the value as a plain argument.`,
			};
		return {
			...mistake,
			fix: this.handler(method, methodName, route),
		};
	}

	/** The handler as v5 has it: its schemas, its route and its parameter. */
	private handler(
		method: TS.SignatureDeclaration,
		methodName: string,
		route: { name: string; args: ReadonlyArray<string> },
	): string {
		const { ts } = this;
		const fields = new Map<string, Array<string>>();
		const whole = new Map<string, string>();
		const parts = new Set<string>();
		const renamed: Array<string> = [];
		let answer: string | undefined;
		for (const each of method.parameters) {
			const all = this.decoratorsOf(each).map((one) =>
				this.decoration(one),
			);
			const local = oneLine(each.name.getText());
			// `@Validate(Schema)` stands beside what it checks, or for the body.
			const checked = all.find((one) => one.name === "Validate");
			const { name, args } = all.find((one) => one !== checked) ??
				(checked && { name: "Body", args: [] }) ?? {
					name: "Req",
					args: [],
				};
			if (ANSWERS.has(name)) {
				answer = local;
				continue;
			}
			const part = PARTS[name] ?? "request";
			parts.add(part);
			const arg = checked?.args[0] ?? args[0];
			if (arg && isString(arg)) {
				const said = arg.slice(1, -1);
				const key = part === "headers" ? said.toLowerCase() : said;
				const plain = /^[A-Za-z_$][\w$]*$/.test(key);
				const type = each.type?.getText();
				const schema =
					type === "number"
						? part === "body"
							? "z.number()"
							: "z.coerce.number()"
						: type === "boolean"
							? part === "body"
								? "z.boolean()"
								: "z.stringbool()"
							: "z.string()";
				fields.set(part, [
					...(fields.get(part) ?? []),
					`${plain ? key : JSON.stringify(key)}: ${schema}`,
				]);
				renamed.push(
					`${part}${plain ? `.${key}` : `[${JSON.stringify(key)}]`} in place of ${local}`,
				);
				continue;
			}
			if (arg && /^[A-Za-z_$][\w$]*$/.test(arg) && !/Pipe$/.test(arg))
				whole.set(part, arg);
			if (local !== part) renamed.push(`${part} in place of ${local}`);
		}
		const [given = '"/"', options] = route.args;
		const path = rooted(given);
		const kept = options?.startsWith("{")
			? options.slice(1, -1).trim().replace(/,$/, "")
			: options && `...${options}`;
		const schemas = [...parts]
			.filter(
				(part) =>
					CHECKED.has(part) &&
					!new RegExp(`\\b${part}\\b`).test(kept ?? ""),
			)
			.map((part) => {
				const schema = whole.get(part);
				if (schema)
					return schema === part ? part : `${part}: ${schema}`;
				const own = fields.get(part) ?? [
					part === "params" ? "id: z.string()" : "title: z.string()",
				];
				return `${part}: z.object({ ${own.join(", ")} })`;
			});
		const verb = route.name.toUpperCase();
		const names = `{ ${[...parts].join(", ")} }`;
		const text = method.getSourceFile().text;
		let constant = capital(methodName.replace(/\W/g, "")) || "Route";
		if (new RegExp(`\\b${constant}\\b`).test(text)) constant += "Route";
		const steps: Array<string> = [];
		const inOptions = [kept, ...schemas].filter(Boolean).join(", ");
		if (schemas.length)
			steps.push(
				`Write const ${constant} = { ${inOptions} }; above the class`,
				`@${verb}(${path}, ${constant}) on the method`,
				`${methodName}(${names}: Input<typeof ${constant}>)`,
			);
		else
			steps.push(
				`Write @${verb}(${path}${options ? `, ${options}` : ""}) on the method`,
				`${methodName}(${parts.size ? `${names}: Input` : ""})`,
			);
		const beside = this.decoratorsOf(method)
			.map((one) => this.decoration(one).name)
			.filter((name) => AS_OPTIONS.has(name))
			.map((name) => `@${name}`);
		const imports = [
			parts.size && `type Input from "${CORE}"`,
			schemas.some((one) => one.includes("z.")) && 'z from "zod"',
		].filter(Boolean);
		return [
			`${steps.slice(0, -1).join(", ")} and ${steps.at(-1)}${imports.length ? `, with ${imports.join(" and ")}` : ""}.`,
			renamed.length ? `In it, use ${renamed.join(", ")}.` : "",
			answer
				? `Return the answer in place of ${answer}: a value, or a Response.`
				: "",
			schemas.some((one) =>
				/\{ (?:title|id): z\.string\(\) \}/.test(one),
			) && !fields.size
				? "The object lists the fields you take."
				: "",
			beside.length
				? `Leave ${listing(beside)} where ${beside.length > 1 ? "they are" : "it is"}, and run check again: it says what to write for ${beside.length > 1 ? "them" : "it"}.`
				: "",
		]
			.filter(Boolean)
			.join(" ");
	}

	private injected(
		method: TS.ConstructorDeclaration,
		className: string,
		decorator: string,
		file: string,
	): Mistake {
		const { ts } = this;
		const tokens: Array<string> = [];
		const lines = method.parameters.map((each) => {
			const [found] = this.decoratorsOf(each);
			const arg = found && this.decoration(found).args[0];
			const type = each.type?.getText();
			const name = ts.isIdentifier(each.name) ? each.name.text : "it";
			let token = arg ?? type ?? "TOKEN";
			if (isString(token)) {
				const key = token.slice(1, -1);
				token =
					key.replace(/\W+/g, "_").replace(/^(?=\d)|^$/, "_") === type
						? `${key}_TOKEN`
						: key.replace(/\W+/g, "_").replace(/^(?=\d)|^$/, "_");
				tokens.push(
					`export const ${token} = token<${type ?? "unknown"}>(${JSON.stringify(key)});`,
				);
			}
			return `private readonly ${name} = inject(${token});`;
		});
		return {
			level: "error",
			code: "EXP1002",
			summary: `The constructor of ${className} has @${decorator} on a parameter.`,
			file,
			why: "v5 has no parameter decorators, and creates a class with no arguments: dependencies come from inject().",
			fix: `Remove the constructor's parameters, and write in the class: ${lines.join(" ")}${tokens.length ? ` Above it: ${tokens.join(" ")} A module provides it: { provide: ${/const (\S+)/.exec(tokens[0])?.[1]}, useValue: ... }.` : ""} Take ${tokens.length ? "inject and token" : "inject"} from "${CORE}".`,
		};
	}

	/** `createModule({ controllers: [X] })`, `createModule(X)`, `createModule()`. */
	module(): Mistake | undefined {
		const { ts } = this;
		const calls = this.find(ts.isCallExpression).filter(
			(call) =>
				/(?:^|\W)createModule\)?$/.test(
					call.expression.getText().replace(/ as \w+\)$/, ")"),
				) &&
				!(
					call.arguments[0] &&
					ts.isArrayLiteralExpression(this.bare(call.arguments[0]))
				),
		);
		const call =
			this.onFrame(calls, (one) => one) ??
			(calls.length === 1 ? calls[0] : undefined);
		if (!call) return undefined;
		const given = call.arguments[0] && this.bare(call.arguments[0]);
		const { list, imports } = this.listOf(call.arguments[0]);
		const what = !given
			? "nothing"
			: ts.isObjectLiteralExpression(given)
				? "an object"
				: `${oneLine(given.getText())}, not in a list`;
		return {
			level: "error",
			code: "EXP4006",
			summary: `createModule() was given ${what}.`,
			file: this.at(call),
			why: "It takes one list, of controllers and providers alike.",
			fix: `Write createModule([${list || "UserController, UserService"}]).${imports ? ` The modules it imports go in the list of createApp(): ${imports}.` : ""}`,
		};
	}

	/** What an object of NestJS or a class lists, as createModule() takes it. */
	private listOf(argument: TS.Expression | undefined): {
		list: string;
		imports?: string;
	} {
		const { ts } = this;
		const given = argument && this.bare(argument);
		const listed = new Set<string>();
		let imports: string | undefined;
		if (given && ts.isObjectLiteralExpression(given)) {
			for (const each of given.properties) {
				const key = each.name?.getText();
				const value = ts.isPropertyAssignment(each)
					? this.bare(each.initializer)
					: undefined;
				if (key === "imports" || key === "modules") {
					if (
						value &&
						!(
							ts.isArrayLiteralExpression(value) &&
							!value.elements.length
						)
					)
						imports = ts.isArrayLiteralExpression(value)
							? value.elements
									.map((one) => oneLine(one.getText()))
									.join(", ")
							: `...${oneLine(value.getText())}`;
				} else if (
					key &&
					!["exports", "name", "global"].includes(key)
				) {
					if (value && ts.isArrayLiteralExpression(value))
						for (const one of value.elements)
							listed.add(oneLine(one.getText()));
					else if (value)
						listed.add(`...${oneLine(value.getText())}`);
					else if (ts.isShorthandPropertyAssignment(each))
						listed.add(`...${key}`);
				}
			}
		} else if (given && ts.isIdentifier(given)) {
			const isClass = this.find(ts.isClassLike).some(
				(one) => one.name?.text === given.text,
			);
			listed.add(isClass ? given.text : `...${given.text}`);
		}
		return { list: [...listed].join(", "), imports };
	}

	/** An expression without its `as X` and parentheses. */
	private bare(node: TS.Expression): TS.Expression {
		const { ts } = this;
		while (
			ts.isAsExpression(node) ||
			ts.isParenthesizedExpression(node) ||
			ts.isSatisfiesExpression(node) ||
			ts.isNonNullExpression(node)
		)
			node = node.expression;
		return node;
	}

	/** What a name in a file stands for: its functions and its values. */
	private declared(
		value: TS.Identifier,
	): Array<TS.FunctionDeclaration | TS.Expression> {
		const { ts } = this;
		const found: Array<TS.FunctionDeclaration | TS.Expression> = [];
		const own = value.getSourceFile();
		const imported = own.statements.some(
			(one) =>
				ts.isImportDeclaration(one) &&
				one.importClause?.namedBindings &&
				ts.isNamedImports(one.importClause.namedBindings) &&
				one.importClause.namedBindings.elements.some(
					({ name }) => name.text === value.text,
				) &&
				ts.isStringLiteral(one.moduleSpecifier) &&
				/^[.#@~]/.test(one.moduleSpecifier.text) &&
				!one.moduleSpecifier.text.startsWith("@expressots/"),
		);
		for (const source of imported ? this.sources : [own])
			for (const one of source.statements) {
				if (
					ts.isFunctionDeclaration(one) &&
					one.name?.text === value.text
				)
					found.push(one);
				if (ts.isVariableStatement(one))
					for (const each of one.declarationList.declarations)
						if (
							each.name.getText() === value.text &&
							each.initializer
						)
							found.push(this.bare(each.initializer));
			}
		return found;
	}

	/** The function that an expression stands for. */
	private functionOf(
		node: TS.Expression,
	): TS.FunctionLikeDeclaration | undefined {
		const { ts } = this;
		const value = this.bare(node);
		return (ts.isIdentifier(value) ? this.declared(value) : [value]).find(
			(one) =>
				ts.isArrowFunction(one) ||
				ts.isFunctionExpression(one) ||
				ts.isFunctionDeclaration(one),
		) as TS.FunctionLikeDeclaration | undefined;
	}

	/** The entries of a list, also of one that has a name or is spread. */
	private entriesOf(node: TS.Expression, depth = 0): Array<TS.Expression> {
		const { ts } = this;
		const value = this.bare(node);
		// Two lists can spread each other.
		if (depth > 5) return [];
		if (ts.isArrayLiteralExpression(value))
			return value.elements.flatMap((one) =>
				ts.isSpreadElement(one)
					? this.entriesOf(one.expression, depth + 1)
					: [one],
			);
		if (!ts.isIdentifier(value)) return [];
		return this.declared(value).flatMap((one) =>
			ts.isFunctionDeclaration(one) ? [] : this.entriesOf(one, depth + 1),
		);
	}

	/** What a function returns, without its `as X`. */
	private returned(
		body: TS.ConciseBody | undefined,
	): TS.Expression | undefined {
		const { ts } = this;
		const given =
			body && ts.isBlock(body)
				? body.statements.find(ts.isReturnStatement)?.expression
				: body;
		return given && this.bare(given as TS.Expression);
	}

	/** Whether a call gives a function, as `hasRole("admin")` often does. */
	private givesFunction(node: TS.CallExpression): boolean {
		const { ts } = this;
		const value = this.returned(this.functionOf(node.expression)?.body);
		return Boolean(
			value &&
			(ts.isArrowFunction(value) || ts.isFunctionExpression(value)),
		);
	}

	/** A function where a guard or an interceptor is listed. */
	listed(name?: string): Mistake | undefined {
		const { ts } = this;
		for (const property of this.find(
			(
				node,
			): node is TS.PropertyAssignment | TS.ShorthandPropertyAssignment =>
				ts.isPropertyAssignment(node) ||
				ts.isShorthandPropertyAssignment(node),
		)) {
			const list = property.name.getText() as List;
			if (list !== "guards" && list !== "interceptors") continue;
			for (const element of this.entriesOf(
				ts.isPropertyAssignment(property)
					? property.initializer
					: property.name,
			)) {
				const one = this.bare(element);
				const isCall = ts.isCallExpression(one);
				if (isCall ? !this.givesFunction(one) : !this.functionOf(one))
					continue;
				const text = oneLine(one.getText());
				const called = isCall
					? one.expression.getText().replace(/^.*\./s, "")
					: ts.isIdentifier(one)
						? text
						: undefined;
				if (name && called !== name) continue;
				const kind = LISTS[list];
				const own =
					called ?? (kind === "guard" ? "isAllowed" : "timing");
				const key = kind === "guard" ? "check" : "intercept";
				const made = isCall ? undefined : this.functionOf(one);
				const object = this.returned(made?.body);
				// `owner` in place of `owner(id)`, which gives the guard.
				if (
					called &&
					object &&
					ts.isObjectLiteralExpression(object) &&
					object.properties.some(
						(each) => each.name?.getText() === key,
					)
				)
					return {
						level: "error",
						code: "EXP4006",
						summary: `${text} in ${list} is a function.`,
						file: this.at(element),
						why: `It gives the ${kind} when it is called.`,
						fix: `Write ${text}(${made!.parameters.map((each) => each.name.getText()).join(", ")}) in place of ${text} in ${list}.`,
					};
				const given =
					called || text.length <= 80 ? text : "(context) => ...";
				return {
					level: "error",
					code: "EXP4006",
					summary: `${called ? text : "An entry"} in ${list} is a function.`,
					file: this.at(element),
					why:
						kind === "guard"
							? "A guard is an object with a name and check(), or a class with check(). check() gets one object with principal, params, query, request and env, and only true lets the request through."
							: "An interceptor is an object with intercept(), or a class with it. intercept(context, next) returns what next() gives, or something in its place.",
					fix: `Write { name: "${own}", ${key}: ${given} } in place of ${called ? text : "the function"} in ${list}.`,
				};
			}
		}
		return undefined;
	}

	/** `@onEvent(Paid)` on a member of a class. */
	event(): Mistake | undefined {
		const { ts } = this;
		for (const decorator of this.find(ts.isDecorator)) {
			const member = decorator.parent;
			const owner = member.parent;
			if (
				this.decoration(decorator).name !== "onEvent" ||
				!ts.isClassElement(member) ||
				!ts.isClassLike(owner)
			)
				continue;
			const [event = "UserCreated"] = this.decoration(decorator).args;
			const method = member.name?.getText() ?? "it";
			const className = owner.name?.text ?? "the class";
			const type = isString(event)
				? capital(
						event
							.slice(1, -1)
							.replace(/\W+(\w)?/g, (_, next: string = "") =>
								next.toUpperCase(),
							),
					)
				: event;
			const handler = `${type.replace(/^.*\./s, "")}Handler`;
			return {
				level: "error",
				code: "EXP4006",
				summary: `@onEvent(${event}) is on ${className}.${method}().`,
				file: this.at(decorator),
				why: "It goes above a class, whose handle(event) answers the event.",
				fix: `Remove it there, and write @onEvent(${type}) export class ${handler} { handle(event: ${type}): void { /* what ${method}() does */ } }, listed in a createModule([${handler}]).${type === event ? "" : ` The event is a class: export class ${type} {}.`}`,
			};
		}
		return undefined;
	}

	/** The habit behind the error, the surest sign first. */
	explain(error: Error): Mistake | undefined {
		const { message } = error;
		if (PARAMETER.test(message)) return this.parameterAt(message);
		if (
			NOT_A_LIST.test(message) &&
			this.frames.some(({ call }) => /createModule$/.test(call))
		)
			return this.module();
		if (NOT_A_PROVIDER.test(message)) return this.listed();
		if (NO_HANDLE.test(message)) {
			const event = this.event();
			if (event) return event;
		}
		const [, made] =
			/^([\w$]+) cannot be created/.exec(message) ??
			/ cannot take ([\w$]+)/.exec(message) ??
			[];
		const missing = this.missing(error);
		if (missing) return missing;
		// `function timing() {}` is one that `new` takes.
		const created = this.frames
			.map(({ call }) => /^new _?([\w$]+)$/.exec(call)?.[1])
			.find((call) => call && this.listed(call));
		return made || created ? this.listed(made ?? created) : undefined;
	}
}

/** The habit behind an error, or `undefined` where the source shows none. */
export const explainHabit = (
	error: Error,
	appFile: string,
	frames: ReadonlyArray<Frame>,
	root: string,
): Mistake | undefined => {
	if (!isHabit(error)) return undefined;
	try {
		return new Habits(appFile, frames, root).explain(error);
	} catch {
		// Without TypeScript, or with a file it cannot read.
		return undefined;
	}
};
