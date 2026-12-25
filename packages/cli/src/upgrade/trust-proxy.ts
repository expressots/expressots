/**
 * Which proxies v4 believes: `this.setTrustProxy(1)` becomes `trustProxy: 1`
 * in the options of `serve()`. A wrong value lets clients choose their own
 * address, so only what is certain without following the program moves: one
 * plain statement, with a value that is fixed in the source. All else, such as
 * a value of `process.env`, is one finding.
 */

import type TS from "typescript";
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
	read(entry: string, report: Report) {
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
		const doubts = isOne ? this.doubts(value) : [];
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
				'<value> has to be what v4 ends up with: where it ran no call, that is Express\'s own "trust proxy" if the application sets it, and else false.',
				"Write it as a number, false, a list of strings in place, or a const that is such a number or false.",
				"If it depends on process.env, write a value that is safe everywhere the application runs, and false if the places differ or in doubt. Once no module is left on v4, write the expression into trustProxy of serve() by hand, and make sure that the variable has its final value before serve() runs.",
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
	private doubts(value: string | undefined): Array<string> {
		const call = this.call();
		if (!call)
			return [
				`It is no plain statement directly in globalConfiguration() or configureServices() of ${this.p.name(this.app)}.`,
			];
		const { statements } = call.parent.parent as TS.Block;
		const before = statements
			.slice(0, statements.indexOf(call.parent as TS.Statement))
			.filter((one) => !this.isHarmless(one));
		return [
			before.length > 0 &&
				`What stands before it may keep it from running: ${before.map((one) => this.shown(one)).join(", ")}.`,
			!value &&
				`Its value is not fixed in the source: ${short(call.arguments[0].getText())}.`,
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

	/** The value as `main.ts` can say it, if it is fixed in the source. */
	text(node: TS.Expression | undefined): string | undefined {
		if (!node) return undefined;
		const { ts } = this.p;
		if (ts.isArrayLiteralExpression(node))
			return node.elements.every(ts.isStringLiteral)
				? `[${node.elements.map((one) => one.getText()).join(", ")}]`
				: undefined;
		return this.literal(this.holder(node)?.initializer ?? node);
	}

	/** The `const` a name stands for, if it is set to a number or `false`. */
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
			node.kind === ts.SyntaxKind.FalseKeyword
			? node.getText()
			: undefined;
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
	"For Express's \"trust proxy\" give the number of proxies in front, or all their addresses, and false where it is off. Its true lets a client choose its own address, so setTrustProxy() does not take it. The two differ where an entry of X-Forwarded-For has a port or is no address, and where it has fewer entries than there are proxies: compare req.ip before and after. Take Express's line out once setTrustProxy() has the value.";
