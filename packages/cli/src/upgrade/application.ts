/**
 * The application itself: the class that extends `AppExpress` becomes
 * `createApp()`, `main.ts` starts it with `serve()`, and every file that
 * names the class names the value instead. Only when every module moves.
 */

import { existsSync } from "node:fs";
import type TS from "typescript";
import type { AppReading, Start } from "./app-rules";
import { joinPath } from "./class-rules";
import type { Class } from "./classes";
import type { FileEdits } from "./edits";
import { MIDDLEWARE_ENTRY } from "./names";
import { dirname, join } from "./paths";
import type { Project } from "./project";
import type { FilePlan, Rewrite } from "./rewrite";

/** What the application becomes besides its modules. */
export interface Application {
	reading: AppReading;
	/** v5's `Authenticator`, which the user writes. */
	authenticator?: Class;
	/** Whether the application knows its callers, in v4 or in v5. */
	authenticates: boolean;
}

const LINE_WIDTH = 80;
const MIB = 1024 * 1024;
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
		this.class();
		this.main(this.application.reading.start!);
		for (const file of this.p.files) this.rename(file);
	}

	// ── app.ts ─────────────────────────────────────────────────────────

	private class(): void {
		const { p, app, rewrite } = this;
		const { ts } = p;
		const { reading, authenticator, authenticates } = this.application;
		const plan = rewrite.plan(app);
		const { edits } = plan;
		const file = app.getSourceFile();
		if (this.declares(file, "app"))
			return plan.report(
				"blocked",
				"unknown-code",
				app,
				`${p.path(file)} has a name \`app\` of its own, and the application takes it in v5.`,
				"Give the other one another name.",
			);

		const node = reading.modules!;
		// What the list names stays in use; what a rewrite replaces does not.
		this.reuse(node, plan);
		const start = node.getStart();
		const modules = outdented(
			edits.take(start, node.end),
			edits.indent(start),
			edits.newline,
		);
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
			const name = rewrite.imported(authenticator, file, plan);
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

		const isDefault = app.modifiers?.some(
			({ kind }) => kind === ts.SyntaxKind.DefaultKeyword,
		);
		const end = edits.semicolon;
		plan.removed.push([app.getStart(), app.end]);
		edits.replace(
			app.getStart(),
			app.end,
			this.call(rewrite.v5(plan, "createApp"), modules, options, edits) +
				end +
				(isDefault
					? `${edits.newline}${edits.newline}export default app${end}`
					: ""),
		);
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

	private main({ file, call, port, env }: Start): void {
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
		if (port) {
			// The port keeps its place, so an error in it is still found there.
			this.reuse(port, plan);
			edits.replace(call.getStart(), port.getStart(), head, {
				above,
				from: call.getStart(),
			});
			edits.replace(port.end, call.end, " })", {
				above,
			});
		} else
			edits.replace(
				call.getStart(),
				call.end,
				`${head}Number(process.env.PORT ?? 3000) })`,
				{ above, from: call.getStart() },
			);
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
		edits.insert(
			file.statements[0].getStart(),
			`import ${quote}./${name}${rewrite.suffix(file)}${quote}${semicolon} // loads .env before app.ts builds the application${newline}`,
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

	// ── Names ──────────────────────────────────────────────────────────

	/** What a file calls the application: `app`, or `application` where `app` is taken. */
	private nameIn(file: TS.SourceFile): string {
		if (file === this.app.getSourceFile()) return "app";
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
		return ["app", "application", "v5App"].find((one) => !names.has(one))!;
	}

	/** `App` becomes `app`, where a file imports the class by its name. */
	private rename(file: TS.SourceFile): void {
		const { p, app, rewrite } = this;
		const { ts, checker } = p;
		if (!app.name || !file.text.includes(app.name.text)) return;
		const symbol = checker.getSymbolAtLocation(app.name);
		const known = rewrite.planned(file);
		const edits = known?.edits ?? p.edit(file);
		let local: string | undefined;
		p.walk(file, (node) => {
			if (!ts.isIdentifier(node) || edits.covers(node.getStart())) return;
			const { parent } = node;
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
		if (!known && !edits.isEmpty) this.renamed.set(file, edits);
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

function bytes(count: number): string {
	if (count >= MIB && count % MIB === 0)
		return `${count / MIB} * 1024 * 1024`;
	return count % 1024 === 0 && count > 0
		? `${count / 1024} * 1024`
		: String(count);
}
