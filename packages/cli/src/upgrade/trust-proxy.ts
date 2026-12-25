/**
 * Which proxies v4 believes: `this.setTrustProxy(1)` becomes `trustProxy: 1`
 * in the options of `serve()`. A wrong value lets clients choose their own
 * address, so only what is certain without following the program moves: one
 * plain statement, with a value that reads the same in `main.ts`. All else is
 * one finding.
 */

import type TS from "typescript";
import type { Start } from "./app-rules";
import { type Report, short } from "./class-rules";
import type { Class } from "./classes";
import { LoadOrder } from "./load-order";
import type { Project } from "./project";

const SETTER = "setTrustProxy";
const HOOKS = ["globalConfiguration", "configureServices"];

const isWithin = (node: TS.Node, outer: TS.Node): boolean =>
	node.getSourceFile() === outer.getSourceFile() &&
	node.pos >= outer.pos &&
	node.end <= outer.end;

export class TrustProxy {
	private readonly files: ReadonlySet<TS.SourceFile>;
	/** Every place that names `setTrustProxy`, whatever it does with it. */
	private readonly uses: Array<TS.Node> = [];
	/** Those of Express's own `"trust proxy"`. */
	private readonly express: Array<TS.Node> = [];
	/** The `const` of a hook that holds the value. */
	private held?: TS.Node;
	private readsEnv = false;

	constructor(
		private readonly p: Project,
		private readonly app: Class,
	) {
		const { ts } = p;
		this.files = new Set([
			...p.files.filter((file) => p.isSource(file)),
			...new LoadOrder(p).files,
		]);
		for (const file of this.files)
			p.walk(file, (node) => {
				if (!ts.isIdentifier(node) && !ts.isStringLiteralLike(node))
					return;
				if (node.text === SETTER) this.uses.push(node);
				else if (/^trust proxy( fn)?$/.test(node.text))
					this.express.push(node);
			});
		const argument = this.call()?.arguments[0];
		const holder = argument && this.holder(argument);
		const list = holder?.parent as TS.VariableDeclarationList | undefined;
		if (list && isWithin(list, app) && list.declarations.length === 1)
			this.held = list.parent;
	}

	/** Whether the finding on proxies, or the value that moves, is all there is to say of a line. */
	covers(node: TS.Node): boolean {
		return (
			node === this.held ||
			[...this.uses, ...this.express].some((use) => isWithin(use, node))
		);
	}

	/** The value for `serve()`, as text. What does not move is reported. */
	read(start: Start | undefined, entry: string, report: Report) {
		const { p, app, uses, express } = this;
		const own = express.filter(
			(one) => one.getSourceFile() === app.getSourceFile(),
		);
		if (uses.length + own.length === 0) {
			for (const one of express)
				report(
					"changed",
					"trust-proxy",
					one,
					`${this.shown(one)} is Express's own setting. v5 has no Express, so it needs trustProxy of serve() instead.`,
					`If it is for this application's routes, write the statement this.setTrustProxy(<value>) in configureServices() of ${p.name(app)}, and upgrade moves it into serve(). ${EXPRESS}`,
				);
			return undefined;
		}
		const isOne = uses.length === 1 && express.length === 0;
		const value = isOne ? this.text(this.call()?.arguments[0]) : undefined;
		const doubts = isOne ? this.doubts(value, start) : [];
		if (value && doubts.length === 0) return value;
		const all = [...uses, ...express];
		const around = all.map((one) => this.around(one));
		const isOrdered =
			new Set(around).size > 1 ||
			around.some((one) =>
				(one as TS.MethodDeclaration | undefined)?.modifiers?.some(
					({ kind }) => kind === p.ts.SyntaxKind.AsyncKeyword,
				),
			);
		report(
			"blocked",
			"trust-proxy",
			all.find((one) => isWithin(one, app)) ?? all[0],
			[
				`upgrade moves setTrustProxy() into serve(app, { trustProxy: … }) in ${entry} only where it is certain which value v4 uses, and here it is not. The setting is named at ${all.map((one) => this.shown(one)).join(", ")}.`,
				...doubts,
				"v4 counts the last call that runs.",
				isOrdered &&
					"In more than one method, or in an async one, the order they run in decides: v4 does not wait for an async globalConfiguration(), so what follows an await there may run last.",
				"Without trustProxy v5 takes all clients behind a proxy for one; with a wrong one it believes an address the client made up.",
			]
				.filter(Boolean)
				.join(" "),
			[
				`Do this first, before the other steps. Leave one setTrustProxy in the whole project: the plain statement this.setTrustProxy(<value>), the first of globalConfiguration() or configureServices() of ${p.name(app)}.`,
				"<value> has to be right in every case: what v4 ends up with, and false where it ran no call.",
				"Write it as a number, false, a list of strings in place, a const that is such a number or false, or an expression of process.env.X, literals, Number(), parseInt(), ??, ||, === and ? :.",
				"With process.env, no file may write to it or hand it on, and one loadEnvSync() loads .env: in the entry point before bootstrap(), or in a file it imports first.",
				express.length > 0 &&
					`${EXPRESS} Where a setTrustProxy() runs, Express's setting does not count.`,
				uses.some((one) => !isWithin(one, app)) &&
					"Rename a setTrustProxy that is not v4's.",
				"upgrade then moves the statement.",
			]
				.filter(Boolean)
				.join(" "),
		);
		return undefined;
	}

	/** The one `this.setTrustProxy(<value>);` directly in a hook of the application. */
	private call(): TS.CallExpression | undefined {
		const { ts } = this.p;
		const [name, ...others] = this.uses;
		const call = name?.parent.parent;
		const method = call?.parent.parent?.parent;
		return others.length === 0 &&
			call &&
			ts.isPropertyAccessExpression(name.parent) &&
			name.parent.expression.kind === ts.SyntaxKind.ThisKeyword &&
			ts.isCallExpression(call) &&
			call.expression === name.parent &&
			call.arguments.length === 1 &&
			!ts.isOptionalChain(call) &&
			ts.isExpressionStatement(call.parent) &&
			method !== undefined &&
			ts.isMethodDeclaration(method) &&
			method.body === call.parent.parent &&
			method.parent === this.app &&
			HOOKS.includes(method.name.getText()) &&
			!method.asteriskToken &&
			!method.modifiers?.some(
				({ kind }) => kind === ts.SyntaxKind.StaticKeyword,
			)
			? call
			: undefined;
	}

	/** Why the one use there is does not move. */
	private doubts(
		value: string | undefined,
		start: Start | undefined,
	): Array<string> {
		const call = this.call();
		if (!call)
			return [
				`It is no plain statement directly in globalConfiguration() or configureServices() of ${this.p.name(this.app)}.`,
			];
		const { statements } = call.parent.parent as TS.Block;
		const before = statements
			.slice(0, statements.indexOf(call.parent as TS.Statement))
			.filter((one) => !this.isHarmless(one));
		const env = this.readsEnv ? this.environment(start) : [];
		const list = (nodes: ReadonlyArray<TS.Node>): string =>
			nodes.map((one) => this.shown(one)).join(", ");
		return [
			before.length > 0 &&
				`What stands before it may keep it from running: ${list(before)}.`,
			!value &&
				`Its value is none that moves: ${short(call.arguments[0].getText())} What a file reads from process.env as it loads, v4 may read before .env is loaded.`,
			env.length > 0 &&
				`Its value reads process.env, which v5 may find changed by then: ${list(env)}.`,
		].flatMap((one) => one || []);
	}

	/** A statement after which the next one runs in any case, if v4 starts at all. */
	private isHarmless(statement: TS.Statement): boolean {
		const { p } = this;
		const { ts } = p;
		if (
			!ts.isVariableStatement(statement) &&
			!ts.isExpressionStatement(statement)
		)
			return false;
		const isOurs = (node: TS.Expression): boolean => {
			const declared = p.declarationOf(node);
			return (
				declared !== undefined &&
				p.files.includes(declared.getSourceFile())
			);
		};
		// `this.Middleware.add(audit())` is v4's, whatever it is given.
		const outer =
			ts.isExpressionStatement(statement) &&
			ts.isCallExpression(statement.expression) &&
			/^this\.\w+(\.\w+)?$/.test(
				statement.expression.expression.getText(),
			) &&
			!isOurs(statement.expression.expression);
		let isSafe = true;
		p.walk(statement, (node) => {
			if (ts.isFunctionLike(node)) return false;
			if (
				ts.isAwaitExpression(node) ||
				ts.isYieldExpression(node) ||
				(!outer &&
					(ts.isCallExpression(node) || ts.isNewExpression(node)) &&
					isOurs(node.expression))
			)
				isSafe = false;
			return;
		});
		return isSafe;
	}

	/** The value as `main.ts` can say it, if it is one of the few that are certain. */
	text(node: TS.Expression | undefined): string | undefined {
		if (!node) return undefined;
		const holder = this.holder(node);
		return holder ? this.literal(holder.initializer!) : this.written(node);
	}

	/** The `const` a name stands for, if it is set to a number, `false` or a string. */
	private holder(node: TS.Expression): TS.VariableDeclaration | undefined {
		const { p } = this;
		const { ts } = p;
		const found = ts.isIdentifier(node) && p.declarationOf(node);
		return found &&
			ts.isVariableDeclaration(found) &&
			ts.getCombinedNodeFlags(found) & ts.NodeFlags.Const &&
			found.initializer &&
			this.literal(found.initializer)
			? found
			: undefined;
	}

	private literal(node: TS.Expression): string | undefined {
		const { ts } = this.p;
		return ts.isNumericLiteral(node) ||
			ts.isStringLiteral(node) ||
			node.kind === ts.SyntaxKind.FalseKeyword
			? node.getText()
			: undefined;
	}

	private written(node: TS.Expression): string | undefined {
		const { p } = this;
		const { ts } = p;
		const { SyntaxKind } = ts;
		/** All of them, or nothing. */
		const all = (
			nodes: ReadonlyArray<TS.Expression>,
			join: (texts: Array<string>) => string,
		): string | undefined => {
			const texts = nodes.flatMap((one) => this.written(one) ?? []);
			return texts.length === nodes.length ? join(texts) : undefined;
		};
		if (ts.isParenthesizedExpression(node))
			return all([node.expression], ([one]) => `(${one})`);
		if (ts.isNonNullExpression(node))
			return all([node.expression], ([one]) => `${one}!`);
		if (ts.isArrayLiteralExpression(node))
			return node.elements.every(ts.isStringLiteral)
				? all(node.elements, (texts) => `[${texts.join(", ")}]`)
				: undefined;
		if (ts.isConditionalExpression(node))
			return all(
				[node.condition, node.whenTrue, node.whenFalse],
				([test, one, other]) => `${test} ? ${one} : ${other}`,
			);
		if (ts.isBinaryExpression(node))
			return [
				SyntaxKind.QuestionQuestionToken,
				SyntaxKind.BarBarToken,
				SyntaxKind.EqualsEqualsEqualsToken,
			].includes(node.operatorToken.kind)
				? all([node.left, node.right], (texts) =>
						texts.join(` ${node.operatorToken.getText()} `),
					)
				: undefined;
		if (ts.isCallExpression(node))
			return /^(Number|parseInt)$/.test(node.expression.getText()) &&
				p.isBuiltin(node.expression) &&
				!ts.isOptionalChain(node)
				? all(
						node.arguments,
						(texts) =>
							`${node.expression.getText()}(${texts.join(", ")})`,
					)
				: undefined;
		if (/^process\.env(\.\w+|\["\w+"\])$/.test(node.getText())) {
			this.readsEnv = true;
			return node.getText();
		}
		return this.literal(node);
	}

	/**
	 * What may give a variable another value for `serve()` than for v4's hook:
	 * code that writes to `process.env` or hands it on, and `.env` loaded
	 * other than before both.
	 */
	private environment(start: Start | undefined): Array<TS.Node> {
		const { p } = this;
		const { ts } = p;
		const found: Array<TS.Node> = [];
		const isLoadedFirst = (node: TS.Node): boolean =>
			!start
				? true // It has a finding of its own.
				: start.env
					? isWithin(node, start.env) &&
						start.env.pos < start.call.pos
					: // `import "./env"` of `main.ts` runs before the application in both.
						start.file.statements.some(
							(one) =>
								ts.isImportDeclaration(one) &&
								!one.importClause &&
								p.checker
									.getSymbolAtLocation(one.moduleSpecifier)
									?.declarations?.includes(
										node.getSourceFile(),
									),
						);
		for (const file of this.files)
			p.walk(file, (node) => {
				const { parent } = node;
				if (
					ts.isTypeNode(node) &&
					!ts.isExpressionWithTypeArguments(node)
				)
					return false;
				if (ts.isStringLiteralLike(node)) {
					// `import process from "node:process"` is the global one.
					const isAlias =
						/^(node:)?process$/.test(node.text) &&
						!/^import (\* as )?process from/.test(parent.getText());
					const isLoader = /^(@[\w-]+\/)?dotenv/.test(node.text);
					if (isAlias || (isLoader && !isLoadedFirst(node)))
						found.push(node);
				} else if (!ts.isIdentifier(node)) return;
				else if (/^loadEnv(Sync|File)?$/.test(node.text)) {
					const isImport =
						ts.isImportSpecifier(parent) && !parent.propertyName;
					if (!isImport && !isLoadedFirst(node)) found.push(node);
				} else if (node.text === "process" && !this.isRead(node))
					found.push(node);
				return;
			});
		return found;
	}

	/** Whether code only reads variables of `process.env`, or something else of `process`. */
	private isRead(name: TS.Identifier): boolean {
		const { p } = this;
		const { ts } = p;
		/** What uses a node, out of `(process.env as Settings)`. */
		const user = (node: TS.Node): TS.Node => {
			const { parent } = node;
			return p.unwrap(parent as TS.Expression) === parent
				? parent
				: user(parent);
		};
		const isGlobal = /^(globalThis|global)\.process$/.test(
			name.parent.getText(),
		);
		// `queue.process()`, or a name of the project's own.
		if ((name.parent as TS.NamedDeclaration).name === name && !isGlobal)
			return true;
		const env = user(isGlobal ? name.parent : name);
		if (!ts.isPropertyAccessExpression(env))
			return ts.isTypeOfExpression(env);
		if (env.name.text !== "env") return true;
		const read = user(env);
		if (ts.isVariableDeclaration(read))
			return (
				ts.isObjectBindingPattern(read.name) &&
				!read.name.elements.some((one) => one.dotDotDotToken)
			);
		if (
			!ts.isPropertyAccessExpression(read) &&
			!(
				ts.isElementAccessExpression(read) &&
				p.unwrap(read.expression) === env
			)
		)
			return ts.isSpreadAssignment(read);
		// Not where it is set, also as in `[process.env.A] = list`.
		for (let at: TS.Node = read; !ts.isStatement(at); at = at.parent) {
			const { parent } = at;
			if (ts.isFunctionLike(at)) break;
			if (
				ts.isDeleteExpression(parent) ||
				/^(\+\+|--)|(\+\+|--)$/.test(parent.getText()) ||
				(ts.isForOfStatement(parent) && parent.initializer === at) ||
				(ts.isBinaryExpression(parent) &&
					parent.left === at &&
					parent.operatorToken.kind >=
						ts.SyntaxKind.FirstAssignment &&
					parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment)
			)
				return false;
		}
		return true;
	}

	/** The function a use is in. */
	private around(node: TS.Node): TS.Node | undefined {
		return this.p.ts.findAncestor(node.parent, this.p.ts.isFunctionLike);
	}

	/** ``src/app.ts:12 `this.setTrustProxy(1);` ``, with the statement it is in. */
	private shown(node: TS.Node): string {
		const { p } = this;
		const { ts } = p;
		const { file, line } = p.place(node);
		let shown = node;
		while (
			!ts.isStatement(shown) &&
			!ts.isFunctionLike(shown.parent) &&
			!ts.isClassLike(shown.parent) &&
			!ts.isBlock(shown.parent)
		)
			shown = shown.parent;
		return `${file}:${line} \`${short(shown.getText(), 80)}\``;
	}
}

/** How `setTrustProxy()` says what Express's `trust proxy` does, which is not quite the same. */
const EXPRESS =
	'For Express\'s "trust proxy" give the number of proxies in front, or all their addresses, and false where it is off. Its true lets a client choose its own address, so setTrustProxy() does not take it. The two differ where an entry of X-Forwarded-For has a port or is no address, and where it has fewer entries than there are proxies: compare req.ip before and after.';
