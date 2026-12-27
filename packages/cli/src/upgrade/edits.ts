/**
 * Text edits to one file, at the positions the compiler gives. What is
 * outside an edit cannot change, so formatting and comments stay. Nothing
 * here writes: the result is a string, and the hunks that show it.
 */

import type TS from "typescript";
import type { TypeScript } from "./typescript";
import { UpgradeError } from "./upgrade-error";

interface Edit {
	start: number;
	end: number;
	text: string;
	/** Where in v4's text it comes from, when not from its start. */
	from: number;
}

export interface Comment {
	pos: number;
	end: number;
	text: string;
}

/** Whole lines replaced by others. `old` is empty where lines are only added, before `line`. */
export interface Hunk {
	/** From 1, in v4's text. */
	line: number;
	old: Array<string>;
	new: Array<string>;
}

/** What helps where a file cannot be written as it is laid out. */
export const FORMAT_FIRST =
	"Run your formatter on it, so that each import, member and statement has a line of its own.";

/** Two changes want the same text, so none is made: which one is right is not known. */
export class OverlapError extends UpgradeError {
	constructor(
		readonly file: TS.SourceFile,
		/** Where they meet, in v4's text. */
		readonly position: number,
	) {
		const { line } = file.getLineAndCharacterOfPosition(position);
		super(
			`Two changes meet in ${file.fileName}:${line + 1}, so upgrade cannot write it.`,
			`${FORMAT_FIRST} Then run upgrade again.`,
		);
	}
}

export class FileEdits {
	/** The file's own line ending, quotes, and `;` or nothing. */
	readonly newline: string;
	readonly quote: string;
	readonly semicolon: string;
	/** One step of indentation. */
	readonly unit: string;
	private readonly edits: Array<Edit> = [];
	private readonly kept = new Set<number>();
	private found?: Array<Comment>;

	constructor(
		private readonly ts: TypeScript,
		readonly file: TS.SourceFile,
	) {
		this.newline = /\r?\n/.exec(file.text)?.[0] ?? "\n";
		this.unit = /\n([ \t]+)[^\s*]/.exec(file.text)?.[1] ?? "    ";
		const from = file.statements.find(ts.isImportDeclaration);
		this.quote = from?.moduleSpecifier.getText(file)[0] ?? '"';
		this.semicolon = !from || from.getText(file).endsWith(";") ? ";" : "";
	}

	get isEmpty(): boolean {
		return this.edits.length === 0;
	}

	/**
	 * Replace a range. A comment in it moves to its own line above the
	 * statement or member at `above`, unless {@link keep} says the new text
	 * has it. Where something else stands on that line it stays on it: a line
	 * end after `return` would end the statement.
	 */
	replace(
		start: number,
		end: number,
		text: string,
		{ above = start, from = start } = {},
	): void {
		this.edits.push({ start, end, text, from });
		for (const comment of this.comments(start, end)) {
			if (this.kept.has(comment.pos)) continue;
			this.kept.add(comment.pos);
			const line = this.lineStart(above);
			const alone = this.isBlank(line, above);
			const at = alone ? line : above;
			const indent = this.indent(above);
			this.edits.push({
				start: at,
				end: at,
				text: alone
					? `${indent}${comment.text}${this.newline}`
					: `${onOneLine(comment.text)} `,
				from: comment.pos,
			});
		}
	}

	/** Add text at a place, after what is added there already unless `first`. */
	insert(at: number, text: string, from = at, first = false): void {
		const edit = { start: at, end: at, text, from };
		if (first) this.edits.unshift(edit);
		else this.edits.push(edit);
	}

	/** Take the edits of a range out, for new text that has their result. */
	take(start: number, end: number): string {
		const inside = this.sorted().filter(
			(edit) => edit.start >= start && edit.end <= end,
		);
		for (const edit of inside)
			this.edits.splice(this.edits.indexOf(edit), 1);
		for (const comment of this.comments(start, end)) this.keep(comment);
		return applied(this.file.text, inside, start, end);
	}

	/** The new text has this comment already. */
	keep(comment: Comment): void {
		this.kept.add(comment.pos);
	}

	/** Whether an edit replaces the text at a position. */
	covers(position: number): boolean {
		return this.edits.some(
			({ start, end }) => start <= position && position < end,
		);
	}

	/** The comments between two positions. */
	comments(start: number, end: number): Array<Comment> {
		this.found ??= this.readComments();
		return this.found.filter(
			(comment) => comment.pos >= start && comment.end <= end,
		);
	}

	private readComments(): Array<Comment> {
		const { ts, file } = this;
		const found = new Map<number, Comment>();
		const visit = (node: TS.Node): void => {
			const children = node.getChildren(file);
			if (children.length > 0) return children.forEach(visit);
			for (const { pos, end } of [
				...(ts.getTrailingCommentRanges(file.text, node.pos) ?? []),
				...(ts.getLeadingCommentRanges(file.text, node.pos) ?? []),
			])
				found.set(pos, { pos, end, text: file.text.slice(pos, end) });
		};
		visit(file);
		return [...found.values()].sort((a, b) => a.pos - b.pos);
	}

	lineStart(position: number): number {
		return this.file.text.lastIndexOf("\n", position - 1) + 1;
	}

	/** After the line's end, so a range up to it takes the whole line. */
	lineEnd(position: number): number {
		const end = this.file.text.indexOf("\n", position);
		return end < 0 ? this.file.text.length : end + 1;
	}

	/**
	 * What goes with a statement: its lines, or only the space beside it where
	 * something else stands there.
	 */
	linesOf(start: number, end: number): [number, number] {
		const { text } = this.file;
		const from = this.lineStart(start);
		const to = this.lineEnd(end);
		const isLast = this.isBlank(end, to);
		if (isLast && this.isBlank(from, start)) return [from, to];
		return isLast
			? [from + text.slice(from, start).trimEnd().length, end]
			: [start, end + /^[ \t]*/.exec(text.slice(end))![0].length];
	}

	/** Add lines after a statement and the comments behind it. What follows them on their line gets its own. */
	insertBehind(end: number, text: string): void {
		const { file, newline } = this;
		let at = end;
		for (const comment of this.ts.getTrailingCommentRanges(
			file.text,
			end,
		) ?? [])
			at = comment.end;
		const isLast = this.isBlank(at, this.lineEnd(at));
		// A comment before other code is about that code.
		if (!isLast) at = end;
		this.insert(at, isLast ? text : `${text}${newline}`);
	}

	indent(position: number): string {
		return /^[ \t]*/.exec(
			this.file.text.slice(this.lineStart(position)),
		)![0];
	}

	isBlank(start: number, end: number): boolean {
		return this.file.text.slice(start, end).trim() === "";
	}

	/** By position, at one position in the order they came. Two that overlap are a mistake of ours: {@link OverlapError}. */
	private sorted(): Array<Edit> {
		const sorted = this.edits
			.map((edit, order) => ({ edit, order }))
			.sort(
				(a, b) =>
					a.edit.start - b.edit.start ||
					// What is added at a place goes before what replaces it.
					Number(a.edit.end > a.edit.start) -
						Number(b.edit.end > b.edit.start) ||
					a.order - b.order,
			)
			.map(({ edit }) => edit);
		for (const [index, { start }] of sorted.entries())
			if (index > 0 && start < sorted[index - 1].end)
				throw new OverlapError(this.file, start);
		return sorted;
	}

	/** Write another text for one, wherever it stands: in what is new, and in what stays. */
	rename(from: string, to: string): void {
		const places = new RegExp(`${from}(?![\\w/-])`, "g");
		for (const edit of this.edits)
			edit.text = edit.text.replace(places, to);
		for (const { index = 0 } of this.file.text.matchAll(places))
			if (!this.covers(index))
				this.edits.push({
					start: index,
					end: index + from.length,
					text: to,
					from: index,
				});
	}

	/** A copy, to add to without changing this one. */
	copy(): FileEdits {
		const copy = new FileEdits(this.ts, this.file);
		copy.edits.push(...this.edits.map((edit) => ({ ...edit })));
		return copy;
	}

	apply(): string {
		return applied(this.file.text, this.sorted(), 0, this.file.text.length);
	}

	/** Where in v4's text a position of the new text comes from. */
	origin(position: number): number {
		let shift = 0;
		for (const { start, end, text, from } of this.sorted()) {
			if (position < start + shift) break;
			if (position < start + shift + text.length) return from;
			shift += text.length - (end - start);
		}
		return position - shift;
	}

	/** The changed lines. Edits that touch or follow each other are one hunk. */
	hunks(): Array<Hunk> {
		const { file } = this;
		const groups: Array<{
			start: number;
			end: number;
			edits: Array<Edit>;
		}> = [];
		for (const edit of this.sorted()) {
			const start = this.lineStart(edit.start);
			// A range that ends where a line starts does not touch that line,
			// but a text added there does.
			const end =
				edit.end > edit.start && this.lineStart(edit.end) === edit.end
					? edit.end
					: this.lineEnd(edit.end);
			const last = groups[groups.length - 1];
			if (last && start <= last.end) {
				last.end = Math.max(last.end, end);
				last.edits.push(edit);
			} else groups.push({ start, end, edits: [edit] });
		}
		const hunks: Array<Hunk> = [];
		for (const { start, end, edits } of groups) {
			const old = lines(file.text.slice(start, end));
			const now = lines(applied(file.text, edits, start, end));
			const line = file.getLineAndCharacterOfPosition(start).line + 1;
			hunks.push(...changedLines(old, now, line));
		}
		return hunks;
	}
}

/** A comment that code can follow on its line. */
function onOneLine(comment: string): string {
	return comment.startsWith("//")
		? `/* ${comment.slice(2).trim().replace(/\*\//g, "* /")} */`
		: comment.replace(/\s*\n[\s*]*(?!\/)/g, " ");
}

function applied(
	text: string,
	edits: ReadonlyArray<Edit>,
	start: number,
	end: number,
): string {
	let result = "";
	let at = start;
	for (const edit of edits) {
		result += text.slice(at, edit.start) + edit.text;
		at = edit.end;
	}
	return result + text.slice(at, end);
}

/** The lines of a text, each with its line ending. */
function lines(text: string): Array<string> {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** What differs between a few lines and their new text, without the lines both have. */
function changedLines(
	old: ReadonlyArray<string>,
	now: ReadonlyArray<string>,
	line: number,
): Array<Hunk> {
	// How many lines the rest of both have in common, from each pair on.
	const common = Array.from({ length: old.length + 1 }, () =>
		new Array<number>(now.length + 1).fill(0),
	);
	for (let i = old.length - 1; i >= 0; i--)
		for (let j = now.length - 1; j >= 0; j--)
			common[i][j] =
				old[i] === now[j]
					? common[i + 1][j + 1] + 1
					: Math.max(common[i + 1][j], common[i][j + 1]);
	const hunks: Array<Hunk> = [];
	let open: Hunk | undefined;
	for (let i = 0, j = 0; i < old.length || j < now.length;) {
		if (i < old.length && j < now.length && old[i] === now[j]) {
			open = undefined;
			i++;
			j++;
			continue;
		}
		if (!open) hunks.push((open = { line: line + i, old: [], new: [] }));
		if (
			j === now.length ||
			(i < old.length && common[i + 1][j] >= common[i][j + 1])
		)
			open.old.push(old[i++]);
		else open.new.push(now[j++]);
	}
	return hunks;
}

/** One file's change in the form of `diff -u`, which `git apply` reads. */
export function unified(
	path: string,
	text: string,
	hunks: ReadonlyArray<Hunk>,
	context = 3,
): Array<string> {
	const all = lines(text);
	const out = [`--- a/${path}`, `+++ b/${path}`];
	const show = (mark: string, line: string): void => {
		out.push(mark + line.replace(/\n$/, ""));
		if (!line.endsWith("\n")) out.push("\\ No newline at end of file");
	};
	let shift = 0;
	for (let index = 0; index < hunks.length;) {
		// Hunks whose context would meet are printed as one.
		let last = index;
		const after = (one: Hunk): number => one.line - 1 + one.old.length;
		while (
			hunks[last + 1] &&
			hunks[last + 1].line - 1 - after(hunks[last]) <= context * 2
		)
			last++;
		const group = hunks.slice(index, last + 1);
		const start = Math.max(0, group[0].line - 1 - context);
		const end = Math.min(all.length, after(hunks[last]) + context);
		const grown = group.reduce(
			(sum, one) => sum + one.new.length - one.old.length,
			0,
		);
		const range = (from: number, count: number): string =>
			`${count === 0 ? from : from + 1},${count}`;
		out.push(
			`@@ -${range(start, end - start)} +${range(start + shift, end - start + grown)} @@`,
		);
		let at = start;
		for (const one of group) {
			for (; at < one.line - 1; at++) show(" ", all[at]);
			for (const line of one.old) show("-", line);
			for (const line of one.new) show("+", line);
			at += one.old.length;
		}
		for (; at < end; at++) show(" ", all[at]);
		shift += grown;
		index = last + 1;
	}
	return out;
}
