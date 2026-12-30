/**
 * What a v5 application creates and cannot use: an abstract class, a function
 * that `new` takes, a promise. Plain Node only, as `v5-mistakes.ts`.
 */

import type { Mistake } from "./v5-mistakes";
import {
	chainOf,
	nameOf,
	sourceOf,
	type AnyClass,
	type Provider,
} from "./v5-parts";
import type { ProjectSource } from "./v5-source";

type Source = () => ProjectSource | undefined;

const ABSTRACT = /\babstract\s+class\b/;
const and = (names: ReadonlyArray<string>): string =>
	names.length > 1
		? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
		: names[0];

/**
 * EXP1016 for an abstract class that is created itself: what it leaves to its
 * subclasses is not there at a request. One that leaves nothing works.
 */
export function abstractMistake(
	{ token, useClass: cls, scope }: Provider,
	isController: boolean,
	source: Source,
): Mistake | undefined {
	if (!cls?.name) return undefined;
	const files = source();
	// Most projects have none, and no file is parsed.
	if (!files?.search(ABSTRACT)) return undefined;
	const found = sourceOf(files, cls, (one) => one.open, ABSTRACT);
	if (!found?.open) return undefined;
	const has = new Set<string>();
	const missing = new Set<string>();
	for (const each of chainOf(cls)) {
		const one =
			each === cls
				? found
				: sourceOf(files, each, (parent) => parent.open?.join());
		if (!one) break;
		for (const name of one.open ?? [])
			if (!has.has(name) && !(name in cls.prototype)) missing.add(name);
		one.own.forEach((name) => has.add(name));
	}
	if (missing.size === 0) return undefined;
	const { name } = found;
	const given = (token as unknown) === cls ? name : nameOf(token);
	const lacks = and([...missing]);
	const other =
		given === name &&
		files.search(
			new RegExp(
				`(?<!\\babstract\\s+)\\bclass\\s+([\\w$]+)\\s+extends\\s+${name.replace(/\$/g, "\\$&")}(?![\\w$])`,
			),
		)?.match[1];
	return {
		level: "error",
		code: "EXP1016",
		summary: `${name} is abstract, and is created without ${lacks}.`,
		file: found.at,
		why: `TypeScript alone knows "abstract": the class is created like any other, and a request that needs ${missing.size > 1 ? "one of them" : "it"} answers 500.`,
		fix: isController
			? `Write ${lacks} in ${name}, and remove "abstract".`
			: `Write { provide: ${given}, useClass: ${other || "..."}${scope === "application" && given === name ? ', scope: "application"' : ""} } in a createModule([...])${other ? "" : `, with a class that extends ${name}`}.`,
	};
}

/**
 * EXP4006 for `guards: [owner]` where `function owner(id) {}` makes the guard:
 * `new` takes it, so the application starts with a guard of `undefined`.
 */
export function uncalledMistake(
	cls: AnyClass,
	source: Source,
): Mistake | undefined {
	if (cls.length === 0 || !/^function\b/.test(String(cls))) return undefined;
	const name = cls.name.replace(/^_/, "");
	const found =
		name &&
		source()?.search(
			new RegExp(`\\bfunction\\s+${name.replace(/\$/g, "\\$&")}\\s*[(<]`),
		);
	if (!found) return undefined;
	return {
		level: "error",
		code: "EXP4006",
		summary: `${name} is a function that is not called, and gets undefined for what it asks for.`,
		file: found.at,
		why: "createApp() creates what it is given with new and no arguments, which a function takes as well.",
		fix: `Write ${name}(...) in place of ${name} where it is listed.`,
	};
}

/** What a factory of one expression returns, as it was compiled. */
const RETURNED =
	/^(?:(?:function\b\s*)?[\w$]*\s*\(\s*\)\s*(?:=>\s*)?\{\s*return\b|\(\s*\)\s*=>)\s*([^{].*?);?\s*\}?$/s;

/** Whether a text is one call, to its last parenthesis. */
function isOneCall(text: string, open: number): boolean {
	let depth = 0;
	for (let i = open; i < text.length; i++) {
		if (text[i] === "(") depth++;
		if (text[i] === ")" && --depth === 0) return i === text.length - 1;
	}
	return false;
}

/**
 * Whether a factory that has not run, or has run for a request, gives a
 * promise: it is async, or returns a call of something that is.
 */
export function givesPromise(
	factory: { toString(): string },
	source: Source,
): boolean {
	if (factory.constructor.name === "AsyncFunction") return true;
	const [, given = ""] = RETURNED.exec(String(factory)) ?? [];
	// `import_db.connect` is an import, as it is compiled to CommonJS.
	const [start, made, called] =
		/^(?:(new Promise|Promise\.\w+|import)|(?:\(0,\s*)?(?:import_[\w$]+\.)?([\w$]+)\)?)(?=\()/.exec(
			given,
		) ?? [];
	if (!start || !isOneCall(given, start.length)) return false;
	if (made) return true;
	const name = called.replace(/\$/g, "\\$&");
	const isAsync = new RegExp(
		`\\basync\\s+function\\s+${name}\\s*[(<]|\\bfunction\\s+${name}\\s*\\([^()]*\\)\\s*:\\s*Promise<|\\b(?:const|let)\\s+${name}\\s*=\\s*async\\b`,
	);
	// Of two functions with one name, nothing says which it is.
	const isPlain = new RegExp(
		`(?<!\\basync\\s+)\\bfunction\\s+${name}\\s*\\([^()]*\\)(?!\\s*:\\s*Promise<)|\\b(?:const|let)\\s+${name}\\s*=\\s*(?!async\\b)\\S`,
	);
	const files = source();
	return Boolean(files?.search(isAsync) && !files.search(isPlain));
}
