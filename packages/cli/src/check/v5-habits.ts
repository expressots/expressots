/**
 * What a habit from NestJS, Express or v4 looks like in the source of a v5
 * application that does not start, and the v5 way of the same thing. The
 * JavaScript error names neither: `(0 , import_core.Injectable) is not a
 * function`, `entries.forEach is not a function`.
 *
 * Loaded only when an application does not start.
 */

import { readFileSync } from "node:fs";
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

/** The options of a route, `kept` as the project has them. */
function withOptions(kept?: string, added?: string): string {
	const own = kept?.startsWith("{")
		? kept.slice(1, -1).trim().replace(/,$/, "")
		: kept && `...${kept}`;
	const all = [own, added].filter(Boolean).join(", ");
	return all && `, { ${all} }`;
}

class Habits {
	private readonly ts: TypeScript;
	private readonly sources: Array<TS.SourceFile>;
	private readonly core: ReadonlySet<string>;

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
		for (const { file } of frames)
			if (/\.[cm]?tsx?$/.test(file)) files.add(resolve(file));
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
		const names = Object.keys(
			createRequire(resolve(appFile))(CORE) as Record<string, unknown>,
		);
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
					node.getSourceFile().fileName === resolve(file) &&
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
		const row = replacementOf(name);
		if (row) {
			const { write, place } = this.inPlace(row, node);
			const imports = namesIn(write, this.core).join(", ");
			const types = [...CORE_TYPES]
				.filter((type) => write.includes(`: ${type} =`))
				.map((type) => `type ${type}`)
				.join(", ");
			const fromCore = [imports, types].filter(Boolean).join(", ");
			const others =
				row.from === "zod"
					? "z"
					: write
							.match(
								/\b(?:cors|secureHeaders|requestLog|rateLimit|serve)\b/g,
							)
							?.join(", ");
			const takes = [
				fromCore && `${fromCore} from "${CORE}"`,
				row.from && `${others} from "${row.from}"`,
			].filter(Boolean);
			return {
				...mistake,
				why: `${row.from?.startsWith("@expressots/micro") && !isOfV4(name) ? `It comes from ${row.from}.` : "It is a name of NestJS or of ExpressoTS v4."}${more}`,
				fix: `Write ${write} ${place}${takes.length ? `, with ${takes.join(" and ")}` : ""}.${row.note ? ` ${row.note}` : ""}${v4 ? " For a whole project of v4, run npx expressots upgrade." : ""}`,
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
				: `Remove ${name}, or import it from the package that has it. node_modules/${CORE}/llms.txt lists what core has.`,
		};
	}

	/** The replacement with the project's own path, method and classes. */
	private inPlace(
		{ write, place }: Replacement,
		node: TS.Identifier,
	): { write: string; place: string } {
		const { ts } = this;
		let up: TS.Node = node;
		while (up.parent && !ts.isDecorator(up) && !ts.isStatement(up))
			up = up.parent;
		if (!ts.isDecorator(up)) return { write, place };
		const own = this.decoration(up);
		const target = up.parent;
		const [, decorator, options] =
			/^@(\w+)\("[^"]*"(?:, \{ (.+) \})?\)$/.exec(write) ?? [];
		if (ts.isClassLike(target)) {
			const call = up.expression;
			if (/= createModule\(/.test(write) && ts.isCallExpression(call)) {
				const { list } = this.listOf(call.arguments[0]);
				return {
					write: `export const ${target.name?.text ?? "UserModule"} = createModule([${list || "UserController, UserService"}]);`,
					place: "in place of the class",
				};
			}
			if (!decorator) return { write, place };
			const beside = this.decoratorsOf(target)
				.map((one) => this.decoration(one))
				.find((one) => /^controller$/i.test(one.name));
			const isRoute = decorator !== "controller";
			if (isRoute && !/^(?:guards|interceptors)/.test(options ?? ""))
				return { write, place };
			const [path = '"/"', kept] = beside?.args ?? own.args;
			return {
				write: `@controller(${rooted(path)}${withOptions(kept, options)})`,
				place: `above the class, in place of ${[own, beside].flatMap((one) => (one ? `@${one.name}` : [])).join(" and ")}`,
			};
		}
		if (!decorator || decorator === "controller") return { write, place };
		const routes = this.decoratorsOf(target).map((one) =>
			this.decoration(one),
		);
		const route = routes.find((one) =>
			/^(?:GET|POST|PUT|PATCH|DELETE)$/i.test(one.name),
		);
		if (!route) return { write, place };
		const [path = '"/"', kept] = route.args;
		return {
			write: `@${route.name.toUpperCase()}(${rooted(path)}${withOptions(kept, options)})`,
			place: `above the method, in place of ${[...new Set([own.name, route.name])].map((one) => `@${one}`).join(" and ")}`,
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
				one.getSourceFile().fileName === resolve(this.root, file) &&
				this.decoratorsOf(one).length > 0,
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
			const [decorator] = this.decoratorsOf(each);
			const local = oneLine(each.name.getText());
			const { name, args } = decorator
				? this.decoration(decorator)
				: { name: "Req", args: [] };
			if (ANSWERS.has(name)) {
				answer = local;
				continue;
			}
			const part = PARTS[name] ?? "request";
			parts.add(part);
			const [arg] = args;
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

	/** The function that a name in a file stands for. */
	private functionOf(
		node: TS.Expression,
	): TS.FunctionLikeDeclaration | undefined {
		const { ts } = this;
		const value = this.bare(node);
		if (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
			return value;
		if (!ts.isIdentifier(value)) return undefined;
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
					return one;
				if (ts.isVariableStatement(one))
					for (const each of one.declarationList.declarations)
						if (
							each.name.getText() === value.text &&
							each.initializer
						) {
							const made = this.bare(each.initializer);
							if (
								ts.isArrowFunction(made) ||
								ts.isFunctionExpression(made)
							)
								return made;
						}
			}
		return undefined;
	}

	/** Whether a call gives a function, as `hasRole("admin")` often does. */
	private givesFunction(node: TS.CallExpression): boolean {
		const { ts } = this;
		const body = this.functionOf(node.expression)?.body;
		if (!body) return false;
		const given = ts.isBlock(body)
			? body.statements.find(ts.isReturnStatement)?.expression
			: body;
		if (!given) return false;
		const value = this.bare(given as TS.Expression);
		return ts.isArrowFunction(value) || ts.isFunctionExpression(value);
	}

	/** A function where a guard or an interceptor is listed. */
	listed(name?: string): Mistake | undefined {
		const { ts } = this;
		for (const property of this.find(ts.isPropertyAssignment)) {
			const list = property.name.getText() as List;
			const value = this.bare(property.initializer);
			if (
				(list !== "guards" && list !== "interceptors") ||
				!ts.isArrayLiteralExpression(value)
			)
				continue;
			for (const element of value.elements) {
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
