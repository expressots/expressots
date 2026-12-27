/**
 * The proof: the project with its edits applied, in memory, type-checked as
 * the project's own `tsc` would. An error v4's code does not have means the
 * rewrite is not right there, and the module stays as it is.
 */

import type TS from "typescript";
import type { FileEdits } from "./edits";
import type { Project } from "./project";

/** Where files lie (`rootDir`, `include`), not whether the code is right. */
const LAYOUT = new Set([6059, 6307]);

export interface NewError {
	file: TS.SourceFile;
	/** In v4's text. */
	position: number;
	code: number;
	message: string;
	/** The line that does not compile, as rewritten. */
	line: string;
	/** What does not even parse. The code does not tell: TS1241 is a type error. */
	isSyntax: boolean;
}

/** The errors the edits bring, by file and position. */
export function newErrors(
	p: Project,
	edits: ReadonlyMap<TS.SourceFile, FileEdits>,
	/** Files that are not there yet, by name. */
	created: ReadonlyMap<string, string> = new Map(),
	/** The project's settings, where these change too. */
	options?: TS.CompilerOptions,
): Array<NewError> {
	const { ts } = p;
	const texts = new Map(created);
	for (const [file, edit] of edits) texts.set(file.fileName, edit.apply());
	const after = p.programWith(texts, options);
	const found: Array<NewError> = [];
	for (const file of p.files) {
		const now = after.getSourceFile(file.fileName);
		if (!now) continue;
		const errors = errorsOf(ts, after, now);
		if (errors.length === 0) continue;
		// Only now, and only for this file: most projects have no error.
		const before = new Set(
			errorsOf(ts, p.programAsConfigured(), file).map(
				({ code, start }) => `${code}@${start}`,
			),
		);
		const syntax = after.getSyntacticDiagnostics(now);
		for (const error of errors) {
			const { code, start = 0, messageText } = error;
			const position = edits.get(file)?.origin(start) ?? start;
			if (before.has(`${code}@${position}`)) continue;
			const { line } = now.getLineAndCharacterOfPosition(start);
			found.push({
				file,
				position,
				code,
				message: ts.flattenDiagnosticMessageText(messageText, " "),
				line: now.text.split("\n")[line].trim(),
				isSyntax: syntax.some((one) => one === error),
			});
		}
	}
	return found;
}

/** Whether a new file, or one with its edits, compiles where the project is. */
export function compiles(p: Project, name: string, text: string): boolean {
	const program = p.programWith(new Map([[name, text]]));
	const file = program.getSourceFile(name);
	return !file || errorsOf(p.ts, program, file).length === 0;
}

function errorsOf(
	ts: Project["ts"],
	program: TS.Program,
	file: TS.SourceFile,
): Array<TS.Diagnostic> {
	return [
		...program.getSyntacticDiagnostics(file),
		...program.getSemanticDiagnostics(file),
	].filter(
		({ category, code }) =>
			category === ts.DiagnosticCategory.Error && !LAYOUT.has(code),
	);
}
