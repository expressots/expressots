/**
 * The application itself: the class that extends `AppExpress` becomes
 * `createApp()`, `main.ts` starts it with `serve()`, and every file that
 * names the class names the value instead. While v4 keeps some modules, the
 * class stays beside the value, and `serve()` gives v4 what no v5 route takes.
 */

import { existsSync } from "node:fs";
import type TS from "typescript";
import type { AppReading, Start, V5Half } from "./app-rules";
import { joinPath } from "./class-rules";
import type { Class } from "./classes";
import type { FileEdits } from "./edits";
import { MIDDLEWARE_ENTRY } from "./names";
import { type Listed, ModuleLists } from "./mixed";
import { dirname, join } from "./paths";
import type { Project } from "./project";
import type { FilePlan, Rewrite } from "./rewrite";
import type { Carried } from "./trust-proxy";

/** What the application becomes besides its modules. */
export interface Application {
	reading: AppReading;
	/** v5's `Authenticator`, which the user writes. */
	authenticator?: Class;
	/** Whether the application knows its callers, in v4 or in v5. */
	authenticates: boolean;
	/** v4 keeps some of the modules, so its class stays beside `createApp()`. */
	stays: boolean;
	/** The modules each entry of a list brings. */
	entries: ReadonlyMap<TS.Node, ReadonlyArray<Listed>>;
	/** The modules that move, by the call that makes each. */
	moving: ReadonlySet<TS.Node>;
}

const LINE_WIDTH = 80;
const MIB = 1024 * 1024;
const DEFAULT_PORT = "Number(process.env.PORT ?? 3000)";
const SERVE_ENTRY = "@expressots/micro/node";

export class ApplicationRewrite {
	/** Files the edits need that are not there yet, by name. */
	readonly created = new Map<string, string>();
	/** Edits of files that only name the application, as its tests do. */
	readonly renamed = new Map<TS.SourceFile, FileEdits>();

	constructor(
		private readonly p: Project,
		private readonly app: Class,
		private readonly application: Application,
		private readonly rewrite: Rewrite,
	) {}

	run(): void {
		const { reading, stays } = this.application;
		if (stays || reading.v5) this.beside();
		else this.class();
		const start = reading.start!;
		if (start.serving) {
			if (!stays) this.alone(start.file, start.serving, start.trustProxy);
			else if (start.trustProxy)
				this.toBoth(start.file, start.serving, start.trustProxy);
		} else this.main(start);
		if (stays) return;
		this.sweep();
		for (const file of this.p.files) this.rename(file);
	}

	// ── app.ts ─────────────────────────────────────────────────────────

	private class(): void {
		const { app, rewrite } = this;
		const { reading } = this.application;
		const plan = rewrite.plan(app);
		const { edits } = plan;
		if (this.isTaken(plan)) return;
		const node = reading.modules!;
		// What the list names stays in use; what a rewrite replaces does not.
		this.reuse(node, plan);
		const start = node.getStart();
		const modules = outdented(
			edits.take(start, node.end),
			edits.indent(start),
			edits.newline,
		);
		const end = edits.semicolon;
		const text = this.call(
			rewrite.v5(plan, "createApp"),
			modules,
			this.options(plan),
			edits,
		);
		plan.removed.push([app.getStart(), app.end]);
		edits.replace(
			app.getStart(),
			app.end,
			text +
				end +
				(this.isDefault
					? `${edits.newline}${edits.newline}export default app${end}`
					: ""),
		);
	}

	/** What app.ts declares and only v4's class used, as the options of a rate limit. */
	private sweep(): void {
		const { p, app, rewrite } = this;
		const { ts } = p;
		const file = app.getSourceFile();
		const plan = rewrite.plan(app);
		const { edits, removed, reused } = plan;
		const isGone = (node: TS.Node): boolean =>
			removed.some(
				([start, end]) => start <= node.getStart() && node.end <= end,
			);
		// What one of them needs may have no other use, so again until none goes.
		for (let found = true; found;) {
			found = false;
			for (const statement of file.statements) {
				if (isGone(statement)) continue;
				const names = ts.isFunctionDeclaration(statement)
					? [statement.name]
					: ts.isVariableStatement(statement)
						? statement.declarationList.declarations.map(
								({ name }) => name,
							)
						: [];
				if (
					names.length === 0 ||
					(statement as TS.VariableStatement).modifiers?.length ||
					!names.every((name) => {
						if (!name || !ts.isIdentifier(name)) return false;
						const uses = this.uses(file, name);
						return (
							uses.length > 0 &&
							!reused.has(name.text) &&
							uses.every(isGone)
						);
					})
				)
					continue;
				const [start, end] = this.lines(statement, edits);
				// A comment right above is about it. One apart from it stays.
				let from = start;
				for (const comment of (
					ts.getLeadingCommentRanges(file.text, statement.pos) ?? []
				).reverse()) {
					const between = file.text.slice(comment.end, from);
					if ((between.match(/\n/g) ?? []).length > 1) break;
					from = edits.lineStart(comment.pos);
				}
				for (const comment of edits.comments(from, end))
					edits.keep(comment);
				removed.push([from, end]);
				edits.replace(from, end, "");
				found = true;
			}
		}
	}

	private get isDefault(): boolean {
		return Boolean(
			this.app.modifiers?.some(
				({ kind }) => kind === this.p.ts.SyntaxKind.DefaultKeyword,
			),
		);
	}

	/** Whether the file has a name `app` already, which is reported. */
	private isTaken(plan: FilePlan): boolean {
		const { p, app } = this;
		const file = app.getSourceFile();
		if (!this.declares(file, "app")) return false;
		plan.report(
			"blocked",
			"unknown-code",
			app,
			`${p.path(file)} has a name \`app\` of its own, and the application takes it in v5.`,
			"Give the other one another name.",
		);
		return true;
	}

	/**
	 * Both halves in one file. The modules that move leave v4's class for
	 * the application beside it, which an earlier run may have made. Once
	 * none is left, the class goes.
	 */
	private beside(): void {
		const { p, app, application, rewrite } = this;
		const { reading, stays, entries, moving } = application;
		const plan = rewrite.plan(app);
		const { edits } = plan;
		if (!reading.v5 && this.isTaken(plan)) return;
		const lists = new ModuleLists(
			p,
			rewrite,
			app,
			entries,
			moving,
			(node, to) => this.reuse(node, to),
		);
		const modules = lists.take(reading.modules!, stays);
		if (stays) lists.forget((node) => rewrite.moves(node));
		if (reading.v5) this.join(reading.v5, modules, plan);
		else {
			const { newline } = edits;
			const list = [
				"[",
				...modules.map(
					(one) => `${indented(one, edits.unit, newline)},`,
				),
				"]",
			].join(newline);
			edits.insert(
				app.end,
				`${newline}${newline}${this.call(
					rewrite.v5(plan, "createApp"),
					list,
					this.options(plan),
					edits,
				)}${edits.semicolon}`,
			);
		}
		if (stays) return;
		// The class goes with its lines, and one empty line by it.
		const start = app.getStart();
		const from = edits.lineStart(start);
		const to = edits.lineEnd(app.end);
		const after = edits.lineEnd(to);
		const range: [number, number] =
			edits.isBlank(from, start) && edits.isBlank(app.end, to)
				? [from, edits.isBlank(to, after) ? after : to]
				: [start, app.end];
		plan.removed.push(range);
		edits.replace(...range, "", { above: start });
		if (this.isDefault) {
			const statement = reading.v5!.call.parent.parent.parent;
			edits.insert(
				statement.end,
				`${edits.newline}${edits.newline}export default app${edits.semicolon}`,
			);
		}
	}

	/** More modules for the application that is there, and what their guards need. */
	private join(
		{ call, modules: list, options }: V5Half,
		modules: ReadonlyArray<string>,
		plan: FilePlan,
	): void {
		const { authenticator } = this.application;
		const { rewrite, app } = this;
		const { edits } = plan;
		const { newline, unit } = edits;
		const { elements } = list;
		const last = elements[elements.length - 1];
		const isOneLine = !list.getText().includes("\n");
		const all = [...elements.map((one) => one.getText()), ...modules];
		const line = `[${all.join(", ")}]`;
		const start = list.getStart();
		const width = start - edits.lineStart(start) + line.length + 3;
		if (modules.length === 0) {
			// Only the last of v4's own goes.
		} else if (isOneLine && !/\n/.test(line) && width <= LINE_WIDTH)
			edits.insert(
				last?.end ?? start + 1,
				modules.map((one) => (last ? ", " : "") + one).join(""),
			);
		else if (isOneLine) {
			const indent = edits.indent(start);
			edits.replace(
				start,
				list.end,
				[
					"[",
					...all.map(
						(one) => `${indented(one, indent + unit, newline)},`,
					),
					`${indent}]`,
				].join(newline),
			);
		} else {
			const indent = edits.indent(last.getStart());
			edits.insert(
				last.end,
				modules
					.map(
						(one) => `,${newline}${indented(one, indent, newline)}`,
					)
					.join(""),
			);
		}
		if (
			!authenticator ||
			options?.properties.some(
				(one) => one.name?.getText() === "authenticate",
			)
		)
			return;
		const name = rewrite.imported(authenticator, app.getSourceFile(), plan);
		plan.reused.add(name);
		const entry = name === "authenticate" ? name : `authenticate: ${name}`;
		const [first] = options?.properties ?? [];
		if (!options) edits.insert(call.arguments[0].end, `, { ${entry} }`);
		else if (!first)
			edits.replace(options.getStart(), options.end, `{ ${entry} }`);
		else {
			const at = first.getStart();
			const isAlone = edits.isBlank(edits.lineStart(at), at);
			edits.insert(
				at,
				`${entry},${isAlone ? newline + edits.indent(at) : " "}`,
			);
		}
	}

	/** What `createApp()` takes besides the modules. */
	private options(plan: FilePlan): Array<[string, string]> {
		const { app, rewrite } = this;
		const { reading, authenticator, authenticates } = this.application;
		const { edits } = plan;
		const options: Array<[string, string]> = [];
		const prefix = joinPath(reading.prefix);
		if (prefix !== "/") {
			const written = reading.prefixNode!;
			if (prefix === reading.prefix) this.reuse(written, plan);
			options.push([
				"prefix",
				prefix === reading.prefix
					? written.getText()
					: this.quoted(`"${prefix}"`, edits),
			]);
		}
		if (authenticator) {
			const name = rewrite.imported(
				authenticator,
				app.getSourceFile(),
				plan,
			);
			plan.reused.add(name);
			options.push(["authenticate", name]);
		}
		// Every route v4 left open says `public: true`, so this changes no
		// answer. A route added later needs a caller.
		if (authenticates)
			options.push(["guards", `[${rewrite.v5(plan, "requireAuth")}()]`]);
		if (reading.middleware.size > 0) {
			const uses = [...reading.middleware.values()].map((text) => {
				rewrite.fromPackage(
					plan,
					MIDDLEWARE_ENTRY,
					/^\w+/.exec(text)![0],
				);
				for (const name of text.match(/[\w$]+/g)!)
					plan.reused.add(name);
				return this.quoted(text, edits);
			});
			options.push(["middleware", `[${uses.join(", ")}]`]);
		}
		// v5 reads bodies without being told, up to 1 MiB.
		if (reading.bodyLimit !== undefined && reading.bodyLimit !== MIB)
			options.push(["maxBodySize", bytes(reading.bodyLimit)]);
		return options;
	}

	/** `export const app = createApp([…], { … })`, on as many lines as it needs. */
	private call(
		createApp: string,
		modules: string,
		options: ReadonlyArray<[string, string]>,
		{ newline, unit }: FileEdits,
	): string {
		const head = `export const app = ${createApp}(`;
		const isPlain = !/["'`]|\/[/*]/.test(modules);
		const line = isPlain
			? modules
					.replace(/\s+/g, " ")
					.replace(/([[(]) /g, "$1")
					.replace(/,? ([\])])/g, "$1")
			: modules;
		const fits = (text: string): boolean =>
			!text.includes("\n") && text.length <= LINE_WIDTH;
		if (options.length === 0)
			return `${head}${fits(`${head}${line});`) ? line : modules})`;
		const entries = options.map(
			([key, value]) =>
				`${unit}${key === value ? key : `${key}: ${value}`},${newline}`,
		);
		if (fits(`${head}${line}, {`))
			return `${head}${line}, {${newline}${entries.join("")}})`;
		const list = fits(`${unit}${line},`)
			? line
			: modules.split(newline).join(newline + unit);
		return [
			head,
			`${unit}${list},`,
			`${unit}{`,
			...entries.map((entry) => unit + entry.slice(0, -newline.length)),
			`${unit}},`,
			")",
		].join(newline);
	}

	/** Names a kept text needs, so that their imports stay. */
	private reuse(node: TS.Node, plan: FilePlan): void {
		const { ts } = this.p;
		const visit = (one: TS.Node): void => {
			if (
				ts.isIdentifier(one) &&
				!plan.edits.covers(one.getStart()) &&
				!plan.moved.has(one)
			)
				plan.reused.add(one.text);
		};
		visit(node);
		this.p.walk(node, visit);
	}

	private quoted(text: string, { quote }: FileEdits): string {
		return quote === '"' || text.includes(quote)
			? text
			: text.replace(/"/g, quote);
	}

	/** Whether a file gives a name a meaning at its top level. */
	private declares(file: TS.SourceFile, name: string): boolean {
		return this.p.checker
			.getSymbolsInScope(
				file.endOfFileToken,
				this.p.ts.SymbolFlags.Value | this.p.ts.SymbolFlags.Alias,
			)
			.some(
				(symbol) =>
					symbol.name === name &&
					symbol.declarations?.some(
						(one) => one.getSourceFile() === file,
					),
			);
	}

	// ── main.ts ────────────────────────────────────────────────────────

	private main({ file, call, port, env, trustProxy }: Start): void {
		const { rewrite } = this;
		const plan = rewrite.plan(call);
		const { edits } = plan;
		const { newline, quote, semicolon } = edits;
		const statement = file.statements.find(
			(one) => one.pos <= call.pos && call.end <= one.end,
		)!;
		const above = statement.getStart();
		const serve = rewrite.fromPackage(plan, SERVE_ENTRY, "serve");
		const head = `${serve}(${this.nameIn(file)}, { port: `;
		if (this.application.stays) {
			const text = port?.getText() ?? DEFAULT_PORT;
			for (const node of [call.arguments[0], port])
				if (node) this.reuse(node, plan);
			const app = this.importApp(file, plan);
			const main = this.unused(file, "main", "start", "startBoth");
			const v4 = this.unused(file, "v4", "v4App", "v4Half");
			const options = [
				`port: ${text}`,
				...(trustProxy
					? [this.trustProxy(trustProxy, file, plan)]
					: []),
				`fallback: await ${v4}.getRequestListener()`,
			];
			const { unit } = edits;
			const line = `${unit}await ${serve}(${app}, { ${options.join(", ")} })`;
			edits.insert(
				above,
				[
					`async function ${main}(): Promise<void> {`,
					`${unit}const ${v4} = new ${call.arguments[0].getText()}()${semicolon}`,
					...(line.length < LINE_WIDTH && !line.includes("\n")
						? [line + semicolon]
						: [
								`${unit}await ${serve}(${app}, {`,
								...options.map(
									(one) => `${unit}${unit}${one},`,
								),
								`${unit}})${semicolon}`,
							]),
					"}",
					"",
					"",
				].join(newline),
			);
			edits.replace(call.getStart(), call.end, `${main}()`, { above });
		} else if (port) {
			// The port keeps its place, so an error in it is still found there.
			this.reuse(port, plan);
			const [before, after] = this.around(
				head,
				port.getText(),
				trustProxy && this.trustProxy(trustProxy, file, plan),
				call.getStart() - above,
				edits,
			);
			edits.replace(call.getStart(), port.getStart(), before, {
				above,
				from: call.getStart(),
			});
			edits.replace(port.end, call.end, after, {
				above,
			});
		} else {
			const [before, after] = this.around(
				head,
				DEFAULT_PORT,
				trustProxy && this.trustProxy(trustProxy, file, plan),
				call.getStart() - above,
				edits,
			);
			edits.replace(
				call.getStart(),
				call.end,
				`${before}${DEFAULT_PORT}${after}`,
				{ above, from: call.getStart() },
			);
		}
		if (!env) return;
		const folder = dirname(file.fileName);
		const name = ["env", "load-env"].find(
			(one) => !existsSync(join(folder, `${one}.ts`)),
		);
		if (!name)
			return plan.report(
				"blocked",
				"unknown-code",
				env,
				"upgrade moves loadEnvSync() to a file that main.ts imports first, and both env.ts and load-env.ts are taken.",
				"Rename one of them.",
			);
		const loads = env.getText().replace(/;$/, "");
		this.created.set(
			join(folder, `${name}.ts`),
			[
				`import { loadEnvSync } from ${quote}@expressots/core${quote}${semicolon}`,
				"",
				`${loads.replace(/^[\w$.]+(?=\()/, "loadEnvSync")}${semicolon}`,
				"",
			].join(newline),
		);
		// The empty line keeps it first where an editor sorts the imports.
		edits.insert(
			file.statements[0].getStart(),
			`import ${quote}./${name}${rewrite.suffix(file)}${quote}${semicolon} // loads .env before app.ts builds the application${newline}${newline}`,
			env.getStart(),
			true,
		);
		// Its line goes, and one empty line by it. A comment stays.
		const start = env.getStart();
		const from = edits.lineStart(start);
		const to = edits.lineEnd(env.end);
		if (!edits.isBlank(from, start) || !edits.isBlank(env.end, to))
			return edits.replace(start, env.end, "");
		const after = edits.lineEnd(to);
		const isAlone = edits.isBlank(edits.lineStart(from - 1), from);
		edits.replace(
			from,
			isAlone && edits.isBlank(to, after) ? after : to,
			"",
		);
	}

	/** What stands before and after the port in `serve()`, on as many lines as `trustProxy` needs. */
	private around(
		head: string,
		port: string,
		trustProxy: string | undefined,
		/** What is before `serve(` on its line, as `void `. */
		before: number,
		{ newline, unit }: FileEdits,
	): [string, string] {
		if (!trustProxy) return [head, " })"];
		const line = `${head}${port}, ${trustProxy} })`;
		if (before + line.length < LINE_WIDTH && !line.includes("\n"))
			return [head, `, ${trustProxy} })`];
		return [
			head.replace(/ port: $/, `${newline}${unit}port: `),
			`,${newline}${indented(trustProxy, unit, newline)},${newline}})`,
		];
	}

	/** `trustProxy: …` for `serve()`, with the imports its names need. */
	private trustProxy(
		{ text, names }: Carried,
		file: TS.SourceFile,
		plan: FilePlan,
	): string {
		const { p, app } = this;
		const { ts } = p;
		for (const { local, from } of names) {
			plan.reused.add(local);
			if (!from) continue;
			const written =
				from.name === local ? local : `${from.name} as ${local}`;
			// Beside a name of that file that stays imported.
			const beside = file.statements
				.filter(ts.isImportDeclaration)
				.filter(({ moduleSpecifier }) =>
					p.checker
						.getSymbolAtLocation(moduleSpecifier)
						?.declarations?.includes(from.file),
				)
				.flatMap(({ importClause }) => {
					const named = importClause?.namedBindings;
					return named &&
						ts.isNamedImports(named) &&
						!importClause.isTypeOnly
						? [...named.elements]
						: [];
				})
				.filter(
					({ name }) =>
						plan.reused.has(name.text) || p.classOf(name) === app,
				)
				.pop();
			if (beside) plan.edits.insert(beside.end, `, ${written}`);
			else
				plan.classes.set(written, {
					from: from.file,
					isDefault: false,
				});
		}
		return `trustProxy: ${text}`;
	}

	/** An earlier run's `serve()` for both halves gets what v4 was told since, or before. */
	private toBoth(
		file: TS.SourceFile,
		{ call, fallback }: NonNullable<Start["serving"]>,
		value: Carried,
	): void {
		const plan = this.rewrite.plan(call);
		const { edits } = plan;
		const at = fallback.getStart();
		const isAlone = edits.isBlank(edits.lineStart(at), at);
		edits.insert(
			at,
			`${this.trustProxy(value, file, plan)},${isAlone ? edits.newline + edits.indent(at) : " "}`,
		);
	}

	/** `main.ts` of an earlier run, once v4 has no module left: `serve()` alone. */
	private alone(
		file: TS.SourceFile,
		{ call, fallback }: NonNullable<Start["serving"]>,
		value?: Carried,
	): void {
		const { p, rewrite } = this;
		const { ts } = p;
		const plan = rewrite.plan(call);
		const { edits } = plan;
		const drop = (start: number, end: number): void => {
			plan.removed.push([start, end]);
			edits.replace(start, end, "");
		};
		const options = call.arguments[1] as TS.ObjectLiteralExpression;
		const { properties } = options;
		const index = properties.indexOf(fallback);
		const next = properties[index + 1];
		const before = properties[index - 1];
		// What v4 was told about proxies takes the place of the fallback.
		const trustProxy = value && this.trustProxy(value, file, plan);
		const dropFallback = (): void => {
			if (!trustProxy)
				return drop(
					next || !before ? fallback.getStart() : before.end,
					next ? next.getStart() : fallback.end,
				);
			const [start, end] = [fallback.getStart(), fallback.end];
			plan.removed.push([start, end]);
			edits.replace(start, end, trustProxy);
		};
		dropFallback();
		// `const v4 = new App()`, if only the fallback used it.
		let v4: TS.VariableStatement | undefined;
		p.walk(file, (node) => {
			if (
				ts.isVariableStatement(node) &&
				node.declarationList.declarations.length === 1
			) {
				const [{ name, initializer }] =
					node.declarationList.declarations;
				if (
					initializer &&
					ts.isNewExpression(initializer) &&
					p.classOf(initializer.expression) === this.app &&
					this.uses(file, name).every(
						(use) =>
							fallback.pos <= use.pos && use.end <= fallback.end,
					)
				)
					v4 = node;
			}
		});
		if (!v4) return;
		// The function an earlier run wrote goes with it.
		const wrapper = v4.parent.parent;
		const calls =
			ts.isFunctionDeclaration(wrapper) && wrapper.name
				? this.uses(file, wrapper.name)
				: [];
		const [started] = calls;
		const statement =
			ts.isFunctionDeclaration(wrapper) &&
			wrapper.body?.statements.length === 2
				? wrapper.body.statements[1]
				: undefined;
		if (
			calls.length === 1 &&
			ts.isCallExpression(started.parent) &&
			statement &&
			ts.isExpressionStatement(statement) &&
			p.unwrap(statement.expression) === call
		) {
			this.reuse(call, plan);
			const text = `${call.expression.getText()}(${call.arguments[0].getText()}, ${edits
				.take(options.getStart(), options.end)
				.replace(/\s+/g, " ")
				.replace(/,? \}$/, " }")})`;
			const isPlain = !/\/[/*]/.test(options.getText());
			if (isPlain) {
				drop(...this.lines(wrapper, edits));
				edits.replace(
					started.parent.getStart(),
					started.parent.end,
					text,
				);
				return;
			}
			dropFallback();
		}
		drop(...this.lines(v4, edits));
	}

	/** A statement's range with its lines, and one empty line after it. */
	private lines(node: TS.Node, edits: FileEdits): [number, number] {
		const start = node.getStart();
		const from = edits.lineStart(start);
		const to = edits.lineEnd(node.end);
		if (!edits.isBlank(from, start) || !edits.isBlank(node.end, to))
			return [start, node.end];
		const after = edits.lineEnd(to);
		return [from, edits.isBlank(to, after) ? after : to];
	}

	/** Where else a file uses a name it declares. */
	private uses(file: TS.SourceFile, name: TS.Node): Array<TS.Identifier> {
		const { ts, checker } = this.p;
		const symbol = checker.getSymbolAtLocation(name);
		const found: Array<TS.Identifier> = [];
		this.p.walk(file, (node) => {
			if (
				ts.isIdentifier(node) &&
				node !== name &&
				(ts.isShorthandPropertyAssignment(node.parent)
					? checker.getShorthandAssignmentValueSymbol(node.parent)
					: checker.getSymbolAtLocation(node)) === symbol
			)
				found.push(node);
		});
		return found;
	}

	// ── Names ──────────────────────────────────────────────────────────

	/** What a file calls the application: `app`, or `application` where `app` is taken. */
	private nameIn(file: TS.SourceFile): string {
		if (file === this.app.getSourceFile()) return "app";
		return (
			this.importOf(file, (name) => this.isV5App(name))?.name.text ??
			this.unused(file, "app", "application", "v5App")
		);
	}

	/** Whether a name is `app` of an earlier run. */
	private isV5App(name: TS.Identifier): boolean {
		const { v5 } = this.application.reading;
		return (
			v5 !== undefined && this.p.declarationOf(name) === v5.call.parent
		);
	}

	/** The import of a file that `test` finds, by its local name. */
	private importOf(
		file: TS.SourceFile,
		test: (name: TS.Identifier) => boolean,
	): TS.ImportSpecifier | undefined {
		const { ts } = this.p;
		for (const statement of file.statements) {
			const named =
				ts.isImportDeclaration(statement) &&
				statement.importClause?.namedBindings;
			const found =
				named &&
				ts.isNamedImports(named) &&
				named.elements.find(({ name }) => test(name));
			if (found) return found;
		}
		return undefined;
	}

	/** Import `app` beside `App`. */
	private importApp(file: TS.SourceFile, plan: FilePlan): string {
		const { app, p } = this;
		if (file === app.getSourceFile()) return "app";
		const local = this.nameIn(file);
		if (this.importOf(file, (name) => this.isV5App(name))) return local;
		const text = local === "app" ? local : `app as ${local}`;
		const beside = this.importOf(file, (name) => p.classOf(name) === app);
		if (beside) plan.edits.insert(beside.end, `, ${text}`);
		else
			plan.classes.set(text, {
				from: app.getSourceFile(),
				isDefault: false,
			});
		return local;
	}

	/** The first of some names a file does not use. */
	private unused(file: TS.SourceFile, ...from: Array<string>): string {
		const { ts } = this.p;
		const names = new Set<string>();
		this.p.walk(file, (node) => {
			if (
				ts.isIdentifier(node) &&
				!(
					ts.isPropertyAccessExpression(node.parent) &&
					node.parent.name === node
				)
			)
				names.add(node.text);
		});
		return from.find((one) => !names.has(one)) ?? `${from[0]}2`;
	}

	/** `App` becomes `app`, where a file imports the class by its name. */
	private rename(file: TS.SourceFile): void {
		const { p, app, rewrite } = this;
		const { ts, checker } = p;
		if (!app.name || !file.text.includes(app.name.text)) return;
		const symbol = checker.getSymbolAtLocation(app.name);
		const plan = rewrite.planned(file);
		const edits = plan?.edits ?? p.edit(file);
		let local: string | undefined;
		const hasApp = this.importOf(file, (name) => this.isV5App(name));
		p.walk(file, (node) => {
			if (!ts.isIdentifier(node) || edits.covers(node.getStart())) return;
			const { parent } = node;
			// Imported by an earlier run, or by hand: once is enough.
			if (
				hasApp &&
				ts.isImportSpecifier(parent) &&
				p.classOf(parent.name) === app
			) {
				if (parent.name === node && !plan?.removed.length)
					this.withoutImport(parent, edits);
				return;
			}
			const isShorthand =
				ts.isShorthandPropertyAssignment(parent) &&
				parent.name === node;
			let found = isShorthand
				? checker.getShorthandAssignmentValueSymbol(parent)
				: ts.isExportSpecifier(parent) &&
					  !parent.parent.parent.moduleSpecifier
					? checker.getExportSpecifierLocalTargetSymbol(parent)
					: checker.getSymbolAtLocation(node);
			const through = found?.declarations?.[0];
			if (found && found.flags & ts.SymbolFlags.Alias)
				found = checker.getAliasedSymbol(found);
			if (found !== symbol) return;
			const isName =
				ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent);
			// In `{ App as Shop }`, and from there on, only `App` goes.
			if (isName && parent.propertyName && parent.propertyName !== node)
				return;
			if (
				!isName &&
				(!through ||
					(through !== app &&
						!(
							ts.isImportSpecifier(through) &&
							!through.propertyName
						)))
			)
				return;
			local ??= this.nameIn(file);
			edits.replace(
				node.getStart(),
				node.end,
				isShorthand
					? `${node.text}: ${local}`
					: !isName || (!parent.propertyName && local === "app")
						? local
						: parent.propertyName
							? "app"
							: ts.isImportSpecifier(parent)
								? `app as ${local}`
								: "app",
			);
		});
		if (!plan && !edits.isEmpty) this.renamed.set(file, edits);
	}

	private withoutImport(name: TS.ImportSpecifier, edits: FileEdits): void {
		const { elements } = name.parent;
		const index = elements.indexOf(name);
		const next = elements[index + 1];
		const before = elements[index - 1];
		if (next) edits.replace(name.getStart(), next.getStart(), "");
		else if (before) edits.replace(before.end, name.end, "");
		else {
			const declaration = name.parent.parent.parent;
			edits.replace(
				...edits.linesOf(declaration.getStart(), declaration.end),
				"",
			);
		}
	}
}

/** Lines of a class's body as lines of the file. */
function outdented(text: string, indent: string, newline: string): string {
	return text
		.split(newline)
		.map((line, index) =>
			index > 0 && line.startsWith(indent)
				? line.slice(indent.length)
				: line,
		)
		.join(newline);
}

/** Every line of a text at an indentation. */
function indented(text: string, indent: string, newline: string): string {
	return text
		.split(newline)
		.map((line) => (line ? indent + line : line))
		.join(newline);
}

function bytes(count: number): string {
	if (count >= MIB && count % MIB === 0)
		return `${count / MIB} * 1024 * 1024`;
	return count % 1024 === 0 && count > 0
		? `${count / 1024} * 1024`
		: String(count);
}
