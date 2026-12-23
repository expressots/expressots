/**
 * Wiring for v5 preview projects: add a module to `createApp([...])` and a
 * class to `createModule([...])`.
 *
 * Both edits use the string- and comment-aware scanners v4's container
 * patch uses. An edit is made only when the code has the shape this file
 * knows; anything else is reported as "unreadable" and the caller prints
 * the lines to add by hand. The file is never rewritten on a guess.
 */

import * as nodePath from "node:path";
import {
	findArrayRange,
	findCallRange,
	insertImport,
	insertIntoArray,
	skipComment,
	skipString,
} from "./add-module-to-container";

/**
 * - `added`: the file was changed.
 * - `present`: the name is listed and imported from the same file already.
 * - `conflict`: the name is listed, but imported from another file: two
 *   different classes share it, and one must be renamed by hand.
 * - `unreadable`: the code does not have a shape this file edits.
 */
export type WiringResult = "added" | "present" | "conflict" | "unreadable";

export interface WiringEdit {
	source: string;
	result: WiringResult;
}

const IDENTIFIER_CHAR = /[\w$]/;

/**
 * Find a call to `name(` in code: not inside a string or a comment, not
 * part of a longer identifier, and not a property access (`x.createApp(`).
 */
function findStandaloneCall(
	source: string,
	name: string,
): { open: number; close: number } | null {
	const needle = `${name}(`;
	let i = 0;
	while (i < source.length) {
		const ch = source[i];
		if (ch === '"' || ch === "'" || ch === "`") {
			i = skipString(source, i);
			continue;
		}
		const afterComment = skipComment(source, i);
		if (afterComment !== i) {
			i = afterComment;
			continue;
		}
		if (source.startsWith(needle, i)) {
			const before = i > 0 ? source[i - 1] : "";
			if (!IDENTIFIER_CHAR.test(before) && before !== ".") {
				return findCallRange(source, name, i);
			}
			i += needle.length;
			continue;
		}
		i++;
	}
	return null;
}

/** Whether code calls a method: `.name(` or `?.name(`, not in a string or a comment. */
export function callsMethod(source: string, name: string): boolean {
	let i = 0;
	while (i < source.length) {
		const ch = source[i];
		const after =
			ch === '"' || ch === "'" || ch === "`"
				? skipString(source, i)
				: skipComment(source, i);
		if (after !== i) {
			i = after;
			continue;
		}
		if (ch === ".") {
			const start = skipTrivia(source, i + 1);
			const end = start + name.length;
			if (
				source.startsWith(name, start) &&
				source[skipTrivia(source, end)] === "("
			)
				return true;
		}
		i++;
	}
	return false;
}

/** Index of the first character after whitespace and comments. */
function skipTrivia(source: string, i: number): number {
	for (;;) {
		while (i < source.length && /\s/.test(source[i])) i++;
		const next = skipComment(source, i);
		if (next === i) return i;
		i = next;
	}
}

/**
 * Add `name` to the array that is the first argument of `call(`, or turn a
 * lone identifier argument into `[identifier, name]`.
 */
function addToFirstArgument(
	source: string,
	call: string,
	name: string,
	arrayOnly: boolean,
): WiringEdit {
	const range = findStandaloneCall(source, call);
	if (!range) return { source, result: "unreadable" };

	const start = skipTrivia(source, range.open + 1);
	if (source[start] === "[") {
		const array = findArrayRange(source, start);
		if (!array || array.close > range.close) {
			return { source, result: "unreadable" };
		}
		const next = insertIntoArray(source, array.open, array.close, name);
		return next === source
			? { source, result: "present" }
			: { source: next, result: "added" };
	}

	const identifier = /^[A-Za-z_$][\w$]*/.exec(source.slice(start));
	if (arrayOnly || !identifier) return { source, result: "unreadable" };
	const end = start + identifier[0].length;
	const after = skipTrivia(source, end);
	if (source[after] !== "," && source[after] !== ")") {
		return { source, result: "unreadable" };
	}
	if (identifier[0] === name) return { source, result: "present" };
	return {
		source: `${source.slice(0, start)}[${identifier[0]}, ${name}]${source.slice(end)}`,
		result: "added",
	};
}

function withImport(edit: WiringEdit, importLine: string): WiringEdit {
	if (edit.result === "present" && !edit.source.includes(importLine)) {
		return { source: edit.source, result: "conflict" };
	}
	if (edit.result !== "added") return edit;
	return { source: insertImport(edit.source, importLine), result: "added" };
}

/**
 * Add a module to `createApp(...)`: `createApp([A], ...)` becomes
 * `createApp([A, B], ...)`, and `createApp(A, ...)` becomes
 * `createApp([A, B], ...)`.
 */
export function addModuleToCreateApp(
	source: string,
	moduleName: string,
	importLine: string,
): WiringEdit {
	return withImport(
		addToFirstArgument(source, "createApp", moduleName, false),
		importLine,
	);
}

/** Add a controller or handler class to `createModule([...])`. */
export function addEntryToCreateModule(
	source: string,
	entryName: string,
	importLine: string,
): WiringEdit {
	return withImport(
		addToFirstArgument(source, "createModule", entryName, true),
		importLine,
	);
}

/**
 * A relative import specifier from one file to another, without `.ts`,
 * always starting with `./` or `../`.
 */
export function relativeImport(fromFile: string, toFile: string): string {
	const rel = nodePath.posix
		.relative(
			nodePath.posix.dirname(fromFile.replace(/\\/g, "/")),
			toFile.replace(/\\/g, "/"),
		)
		.replace(/\.ts$/, "");
	return rel.startsWith(".") ? rel : `./${rel}`;
}
