/**
 * v4's `loadEnvSync()` written out with Node alone. v5 has no such function,
 * so the file that calls it would be all that keeps v4's packages.
 */

import type TS from "typescript";
import type { TypeScript } from "./typescript";

/** The import and the call of a file that takes `loadEnvSync` from v4, and nothing else. */
function loader(
	ts: TypeScript,
	file: TS.SourceFile,
):
	| {
			from: TS.ImportDeclaration;
			call: TS.ExpressionStatement;
			files?: string;
	  }
	| undefined {
	const [from, ...more] = file.statements.filter(
		(one): one is TS.ImportDeclaration =>
			ts.isImportDeclaration(one) &&
			ts.isStringLiteral(one.moduleSpecifier) &&
			one.moduleSpecifier.text === "@expressots/core",
	);
	if (!from || more.length > 0) return undefined;
	const names = from.importClause?.namedBindings;
	if (
		from.importClause?.name ||
		!names ||
		!ts.isNamedImports(names) ||
		names.elements.length !== 1 ||
		names.elements[0].getText(file) !== "loadEnvSync"
	)
		return undefined;
	const calls = file.statements.filter(
		(one): one is TS.ExpressionStatement =>
			ts.isExpressionStatement(one) &&
			ts.isCallExpression(one.expression) &&
			one.expression.expression.getText(file) === "loadEnvSync",
	);
	if (calls.length !== 1) return undefined;
	// Any other use of it, as in a function, stays v4's.
	let uses = 0;
	const count = (node: TS.Node): void => {
		if (ts.isIdentifier(node) && node.text === "loadEnvSync") uses++;
		ts.forEachChild(node, count);
	};
	count(file);
	if (uses !== 2) return undefined;
	const args = (calls[0].expression as TS.CallExpression).arguments;
	if (args.length === 0) return { from, call: calls[0] };
	const [options] = args;
	if (!ts.isObjectLiteralExpression(options)) return undefined;
	const [files, ...others] = options.properties;
	if (!files) return { from, call: calls[0] };
	return others.length === 0 &&
		ts.isPropertyAssignment(files) &&
		files.name.getText(file) === "files" &&
		ts.isObjectLiteralExpression(files.initializer)
		? { from, call: calls[0], files: files.initializer.getText(file) }
		: undefined;
}

/** What {@link ownEnv} writes in place of the import and of the call. */
export function ownEnvEdits(
	ts: TypeScript,
	file: TS.SourceFile,
): Array<{ start: number; end: number; text: string }> {
	if (!file.text.includes("loadEnvSync")) return [];
	const found = loader(ts, file);
	if (!found) return [];
	const { from, call, files } = found;
	const newline = /\r?\n/.exec(file.text)?.[0] ?? "\n";
	const quote = from.moduleSpecifier.getText(file)[0];
	const end = from.getText(file).endsWith(";") ? ";" : "";
	const written = (lines: ReadonlyArray<string>): string =>
		lines
			.map((line) =>
				// The project's own object stays as it is written.
				line.startsWith("//") || line.startsWith("const names")
					? line
					: line.replace(/"/g, quote).replace(/;$/, end),
			)
			.join(newline);
	return [
		{
			start: from.getStart(file),
			end: from.end,
			text: written([
				'import { existsSync, readFileSync } from "node:fs";',
				'import { parseEnv } from "node:util";',
			]),
		},
		{
			start: call.getStart(file),
			end: call.end,
			text: written([
				"// What v4's loadEnvSync() did: the last file wins, and a file wins over the",
				"// shell, except for NODE_ENV.",
				"const shell = process.env.NODE_ENV;",
				...(files
					? [
							`const names: Record<string, string> = ${files}${end}`,
							'const own = names[shell ?? "development"] ?? `.env.${shell ?? "development"}`;',
						]
					: ['const own = `.env.${shell ?? "development"}`;']),
				'for (const file of [".env", ".env.local", `${own}.local`, own])',
				"    if (existsSync(file))",
				'        Object.assign(process.env, parseEnv(readFileSync(file, "utf8")));',
				"if (shell) process.env.NODE_ENV = shell;",
			]),
		},
	];
}

/** The text of such a file without v4: the same files, in the same order. */
export function ownEnv(ts: TypeScript, name: string, text: string): string {
	const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
	return ownEnvEdits(ts, file).reduceRight(
		(all, { start, end, text }) =>
			all.slice(0, start) + text + all.slice(end),
		text,
	);
}
