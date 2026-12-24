import fs from "fs";
import path from "path";
import { globSync } from "glob";

/** A file of the project's source, without its comments. */
export interface SourceText {
	/** Its path in the project, with `/`. */
	file: string;
	text: string;
}

/**
 * Strings are matched first, so that a `//` in one is no comment. A `/` after
 * one of these signs starts a pattern, and is no division.
 */
const STRING_COMMENT_OR_PATTERN =
	/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\/|(\/(?<=[(,=:[!&|?{};>]\s*\/)(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/)/g;

/** A pattern becomes `/./`: its quotes and brackets are not those of code. */
export const withoutComments = (text: string): string =>
	text.replace(
		STRING_COMMENT_OR_PATTERN,
		(_, string?: string, pattern?: string) =>
			string ?? (pattern ? "/./" : ""),
	);

/**
 * What `expressots.config.ts` names, read as text: nothing of the project
 * runs, and its packages need not be installed.
 */
export function readProjectLayout(cwd: string): {
	sourceRoot: string;
	entryPoint: string;
} {
	const file = path.join(cwd, "expressots.config.ts");
	const text = fs.existsSync(file)
		? withoutComments(fs.readFileSync(file, "utf-8"))
		: "";
	const named = (option: string): string | undefined =>
		new RegExp(`\\b${option}\\s*:\\s*["'\`]([^"'\`]+)["'\`]`).exec(
			text,
		)?.[1];
	return {
		sourceRoot: named("sourceRoot") ?? "src",
		entryPoint: named("entryPoint") ?? "main",
	};
}

/** The source files of the project; no tests and no declarations. */
export function readSource(cwd: string): Array<SourceText> {
	const { sourceRoot } = readProjectLayout(cwd);
	return globSync("**/*.{ts,mts,cts,js,mjs,cjs}", {
		cwd: path.join(cwd, sourceRoot),
		ignore: [
			"**/node_modules/**",
			"**/*.{spec,test,d}.*",
			"**/{test,tests,__tests__}/**",
		],
		nodir: true,
		posix: true,
	})
		.sort()
		.map((name) => ({
			file: path.posix.join(sourceRoot, name),
			text: withoutComments(
				fs.readFileSync(path.join(cwd, sourceRoot, name), "utf-8"),
			),
		}));
}

/**
 * The parts between the bracket at `open` and the one that closes it, as the
 * commas on its own level divide them, and the index after that bracket.
 */
export function partsAt(
	text: string,
	open: number,
): { parts: Array<string>; end: number } {
	const parts: Array<string> = [];
	let depth = 0;
	let start = open + 1;
	for (let i = open; i < text.length; i++) {
		const char = text[i];
		if (`"'\``.includes(char)) {
			for (i++; i < text.length && text[i] !== char; i++)
				if (text[i] === "\\") i++;
		} else if ("([{".includes(char)) {
			depth++;
		} else if (")]}".includes(char) && --depth === 0) {
			parts.push(text.slice(start, i).trim());
			return { parts: parts.filter(Boolean), end: i + 1 };
		} else if (char === "," && depth === 1) {
			parts.push(text.slice(start, i).trim());
			start = i + 1;
		}
	}
	return { parts: [], end: text.length };
}

/** The value of an option in the text of an object, `undefined` without it. */
export function optionOf(object: string, name: string): string | undefined {
	if (!object.startsWith("{")) return undefined;
	for (const part of partsAt(object, 0).parts) {
		if (part === name) return name;
		const [, key, value] =
			/^["']?(\w+)["']?\s*:\s*([\s\S]+)$/.exec(part) ?? [];
		if (key === name) return value;
	}
	return undefined;
}

/**
 * The text that an expression is: a string as it is written, or the name of
 * one constant. `undefined` for all that is worked out when the project runs.
 */
export function textOf(
	expression: string,
	source: Array<SourceText>,
): string | undefined {
	const written = /^(["'`])([^"'`$\\]*)\1(?:\s+as\s+const)?$/.exec(
		expression.trim(),
	);
	if (written) return written[2];
	if (!/^\w+$/.test(expression)) return undefined;

	const constant = new RegExp(
		`\\bconst\\s+${expression}\\s*(?::[^=;]+)?=\\s*([^;\\n]+)`,
		"g",
	);
	const values = source.flatMap(({ text }) =>
		[...text.matchAll(constant)].map(([, value]) => value),
	);
	return values.length === 1 && !/^\w+$/.test(values[0].trim())
		? textOf(values[0], source)
		: undefined;
}
