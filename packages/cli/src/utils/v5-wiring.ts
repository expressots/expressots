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
	from = 0,
): { open: number; close: number } | null {
	const needle = `${name}(`;
	let i = from;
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

/** The words of a piece of code, and where each starts: no strings, no comments. */
function* wordsIn(
	source: string,
	from: number,
	to: number,
): Generator<{ word: string; at: number }> {
	let i = from;
	while (i < to) {
		const ch = source[i];
		const after =
			ch === '"' || ch === "'" || ch === "`"
				? skipString(source, i)
				: skipComment(source, i);
		if (after !== i) {
			i = after;
			continue;
		}
		const word = /^[A-Za-z_$][\w$]*/.exec(source.slice(i, to))?.[0];
		if (word) yield { word, at: i };
		i += word?.length ?? 1;
	}
}

/** The names in a call's first argument, in their order. */
function namesInFirstArgument(source: string, open: number): Array<string> {
	const start = skipTrivia(source, open + 1);
	const array = source[start] === "[" && findArrayRange(source, start);
	const words = array
		? [...wordsIn(source, array.open + 1, array.close)]
		: [...wordsIn(source, start, source.length)].slice(0, 1);
	return words.map(({ word }) => word);
}

/** The modules `createApp()` lists, in their order. */
export function namesInCreateApp(source: string): Array<string> {
	const range = findStandaloneCall(source, "createApp");
	return range ? namesInFirstArgument(source, range.open) : [];
}

/** Each `const X = createModule([...])` of a file, and what it lists. */
export function listedModules(
	source: string,
): Array<{ name: string; entries: Array<string> }> {
	const found: Array<{ name: string; entries: Array<string> }> = [];
	for (let from = 0; ;) {
		const range = findStandaloneCall(source, "createModule", from);
		if (!range) return found;
		const name = /([\w$]+)\s*=\s*createModule\s*$/.exec(
			source.slice(0, range.open),
		)?.[1];
		if (name)
			found.push({
				name,
				entries: namesInFirstArgument(source, range.open),
			});
		from = range.close;
	}
}

/** Put `name` in front of `before`, on a line of its own where that has one. */
function insertBefore(source: string, name: string, at: number): string {
	const indent = /\n([ \t]*)$/.exec(source.slice(0, at))?.[1];
	const gap = indent === undefined ? " " : `\n${indent}`;
	return `${source.slice(0, at)}${name},${gap}${source.slice(at)}`;
}

/**
 * Add `name` to the array that is the first argument of `call(`, or turn a
 * lone identifier argument into `[identifier, name]`. With `before`, it goes
 * in front of that name.
 */
function addToFirstArgument(
	source: string,
	call: string,
	name: string,
	arrayOnly: boolean,
	before?: string,
): WiringEdit {
	const range = findStandaloneCall(source, call);
	if (!range) return { source, result: "unreadable" };

	const start = skipTrivia(source, range.open + 1);
	if (source[start] === "[") {
		const array = findArrayRange(source, start);
		if (!array || array.close > range.close) {
			return { source, result: "unreadable" };
		}
		const words = [...wordsIn(source, array.open + 1, array.close)];
		const at = words.find(({ word }) => word === before)?.at;
		const next =
			at === undefined || words.some(({ word }) => word === name)
				? insertIntoArray(source, array.open, array.close, name)
				: insertBefore(source, name, at);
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
		source: `${source.slice(0, start)}[${(identifier[0] === before ? [name, before] : [identifier[0], name]).join(", ")}]${source.slice(end)}`,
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
	before?: string,
): WiringEdit {
	return withImport(
		addToFirstArgument(source, "createApp", moduleName, false, before),
		importLine,
	);
}

/** Add a controller or handler class to `createModule([...])`. */
export function addEntryToCreateModule(
	source: string,
	entryName: string,
	importLine: string,
	before?: string,
): WiringEdit {
	return withImport(
		addToFirstArgument(source, "createModule", entryName, true, before),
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
