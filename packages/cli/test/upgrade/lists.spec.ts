/**
 * The modules that move leave v4's list with their comments, whatever the
 * layout of the list is. Generated: every layout of comments and commas here,
 * with every choice of modules that move.
 */

import * as ts from "typescript";
import { FileEdits } from "../../src/upgrade/edits";
import { ModuleLists } from "../../src/upgrade/mixed";

interface Layout {
	name: string;
	/** An entry with its comments and its comma; `last` has none after it. */
	entry(module: string, n: number, isLast: boolean): string;
	between?: string;
	end?: string;
}

const comma = (isLast: boolean): string => (isLast ? "" : ",");
const LAYOUTS: Array<Layout> = [
	{
		name: "one line",
		entry: (one, _n, last) => one + comma(last),
		between: " ",
	},
	{
		name: "one line, comments before",
		entry: (one, n, last) => `/* c${n} */ ${one}${comma(last)}`,
		between: " ",
	},
	{
		name: "one line, comments after",
		entry: (one, n, last) => `${one} /* c${n} */${comma(last)}`,
		between: " ",
	},
	{ name: "lines", entry: (one) => `\n    ${one},` },
	{
		name: "lines, no last comma",
		entry: (one, _n, last) => `\n    ${one}${comma(last)}`,
	},
	{
		name: "comments above",
		entry: (one, n) => `\n    // c${n}\n    ${one},`,
	},
	{
		name: "two comments above",
		entry: (one, n) => `\n    // c${n}\n    /* d${n} */\n    ${one},`,
	},
	{
		name: "a comment apart",
		entry: (one, n) => `\n\n    // c${n}\n\n    ${one},`,
	},
	{
		name: "comments after the comma",
		entry: (one, n) => `\n    ${one}, // c${n}`,
	},
	{
		name: "comments after the comma, none after the last",
		entry: (one, n, last) => `\n    ${one}${comma(last)} // c${n}`,
	},
	{
		name: "comments before the comma",
		entry: (one, n) => `\n    ${one} /* c${n} */,`,
	},
	{
		name: "the comma on the next line",
		entry: (one, n) => `\n    ${n > 0 ? ", " : ""}${one} // c${n}`,
	},
	{
		name: "above and after",
		entry: (one, n) => `\n    // c${n}\n    ${one}, // d${n}`,
	},
	{
		name: "above, inside, before and after the comma",
		entry: (one, n) =>
			`\n    // c${n}\n    /* e${n} */ ${one} /* f${n} */, // d${n}`,
	},
	{
		name: "as the trial had it",
		entry: (one, n) =>
			n === 0 ? `\n    // c${n}\n    ${one},` : `\n    ${one}, // c${n}`,
	},
	{
		name: "comments of several lines",
		entry: (one, n) =>
			`\n    /*\n     * c${n}\n     */\n    ${one}, /* d${n}\n    e${n} */`,
	},
];
const ENDS = ["\n", "\n    // z0\n", "\n    /* z0 */ "];
const NAMES = ["A", "B", "C", "D"];
const FORMS: Array<(name: string) => string> = [
	(name) => name,
	(name) => `CreateModule([${name}])`,
	(name) =>
		`CreateModule([\n        // in${name}\n        ${name}, // of${name}\n    ])`,
];

/** What is left of the list, and what moves, for one choice of modules. */
function take(text: string, moving: ReadonlyArray<number>) {
	const file = ts.createSourceFile(
		"app.ts",
		text,
		ts.ScriptTarget.ES2021,
		true,
	);
	const [statement] = file.statements;
	const list = (statement as ts.VariableStatement).declarationList
		.declarations[0].initializer as ts.ArrayLiteralExpression;
	const edits = new FileEdits(ts, file);
	const plan = { edits, removed: [], reused: new Set() };
	const same = <T>(node: T): T => node;
	const lists = new ModuleLists(
		{ ts, unwrap: same, valueOf: same } as never,
		{ plan: () => plan } as never,
		statement as never,
		new Map(
			list.elements.map((node) => [
				node,
				[{ node, report: () => undefined }],
			]),
		),
		new Set(moving.map((n) => list.elements[n])),
		() => undefined,
	);
	return { moved: lists.take(list, true), left: edits.apply() };
}

/** The modules in a text, without its comments. */
const modules = (text: string): string =>
	(
		text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").match(/\b[ABCD]\b/g) ?? []
	).join("");
const comments = (text: string): Array<string> =>
	(text.match(/\b(?:[cdefz]\d|(?:in|of)[ABCD])\b/g) ?? []).sort();

it.each(LAYOUTS.map((layout) => [layout.name, layout] as const))(
	"takes any modules out of a list: %s",
	(_name, { entry, between = "" }) => {
		const problems: Array<string> = [];
		for (const count of [1, 2, 3, 4])
			for (const form of FORMS)
				for (const end of ENDS) {
					const names = NAMES.slice(0, count);
					const text = `const all = [${names
						.map((name, n) => entry(form(name), n, n === count - 1))
						.join(between)}${end}];\n`;
					for (let choice = 1; choice < 2 ** count; choice++) {
						const moving = names.flatMap((_one, n) =>
							choice & (1 << n) ? [n] : [],
						);
						const problem = (what: string): void => {
							problems.push(
								`${what}: moving ${moving.map((n) => NAMES[n]).join("")} of\n${text}`,
							);
						};
						try {
							const { moved, left } = take(text, moving);
							const goes = moving.map((n) => NAMES[n]).join("");
							if (modules(moved.join("\n")) !== goes)
								problem(`moved ${moved.join("|")}`);
							if (
								modules(left) !==
								names
									.filter((one) => !goes.includes(one))
									.join("")
							)
								problem(`left ${left}`);
							if (
								/\[\s*,|,\s*,/.test(
									left.replace(
										/\/\*[\s\S]*?\*\/|\/\/.*/g,
										"",
									),
								)
							)
								problem(`a hole: ${left}`);
							// A line comment must not swallow what follows it.
							if (
								(
									ts.createSourceFile(
										"a.ts",
										`${left}\nconst b = [\n${moved.map((one) => `${one},`).join("\n")}\n];`,
										ts.ScriptTarget.ES2021,
									) as never as {
										parseDiagnostics: Array<unknown>;
									}
								).parseDiagnostics.length > 0
							)
								problem(`not valid: ${left}`);
							const all = comments(
								[left, ...moved].join("\n"),
							).join();
							if (all !== comments(text).join())
								problem(`comments ${all}\n${left}`);
						} catch (error) {
							problem((error as Error).message);
						}
					}
				}
		expect([problems.length, problems[0]]).toEqual([0, undefined]);
	},
);

it("does not take the comma in a comment for the one of the list", () => {
	expect(take("const all = [A // one, two\n];", [0]).left).toBe(
		"const all = [ // one, two\n];",
	);
	expect(take("const all = [A /* one, two */\n];", [0]).left).toBe(
		"const all = [ /* one, two */\n];",
	);
});

it.each(["/**/", "//\n", "/*//*/", "//"])(
	"reads many comments after an entry in no time: %j",
	(comment) => {
		const text = `const all = [A ${comment.repeat(20_000)}\n];`;
		const start = Date.now();
		expect(take(text, [0]).left).toBe(text.replace("A", ""));
		expect(Date.now() - start).toBeLessThan(5_000);
	},
);
