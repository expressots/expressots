/**
 * The same code in other layouts: imports, statements or whole classes on
 * one line, with a comment behind them, and with Windows' line ends. What a
 * project becomes may not depend on them.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as ts from "typescript";
import type { Finding, UpgradeReport } from "../../src/upgrade/findings";
import { upgrade } from "../../src/upgrade/upgrade";
import { FileEdits } from "../../src/upgrade/edits";
import {
	appWith,
	contents,
	FIXTURES,
	project,
	removeProjects,
	TEMPLATES,
} from "./project";
import { answers, build, cli, committed } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(670_000);
afterEach(() => {
	jest.restoreAllMocks();
	removeProjects();
});

const parse = (text: string): ts.SourceFile =>
	ts.createSourceFile("a.ts", text, ts.ScriptTarget.Latest, true);

/** The tokens of a file, and what stands before each. */
function tokens(text: string): Array<{ text: string; before: string }> {
	const file = parse(text);
	const found: Array<{ text: string; before: string }> = [];
	const visit = (node: ts.Node): void => {
		if (node.kind >= ts.SyntaxKind.FirstJSDocNode) {
			if (node.kind <= ts.SyntaxKind.LastJSDocNode) return;
		}
		const children = node.getChildren(file);
		if (children.length > 0) return children.forEach(visit);
		const start = node.getStart(file);
		if (node.kind === ts.SyntaxKind.SyntaxList) return;
		found.push({
			text: text.slice(start, node.end),
			before: text.slice(node.pos, start),
		});
	};
	visit(file);
	return found;
}

const asBlock = (comment: string): string =>
	comment.replace(/\/\*[^]*?\*\/|\/\/ ?(.*)/g, (one, line?: string) =>
		line === undefined ? one : `/* ${line} */`,
	);

/** Every token of a range on one line. */
const flat = (text: string): string =>
	tokens(text)
		.map(({ text: token, before }) =>
			before.includes("\n")
				? ` ${asBlock(before).replace(/\s+/g, " ").trim()} ${token}`.replace(
						/^ {2}/,
						" ",
					)
				: before + token,
		)
		.join("")
		.trim();

/** The file with each top-level statement given to `change`, and joined as it says. */
const statements = (
	text: string,
	join: (before: ts.Statement, after: ts.Statement) => string | undefined,
): string => {
	const file = parse(text);
	let result = "";
	let at = 0;
	for (const [index, one] of file.statements.entries()) {
		const next = file.statements[index + 1];
		result += text.slice(at, one.end);
		at = one.end;
		const between = next && join(one, next);
		if (between === undefined) continue;
		const comments = asBlock(text.slice(one.end, next.getStart()))
			.trim()
			.replace(/\r?\n/g, " ");
		result += comments ? `${between}${comments}${between}` : between;
		at = next.getStart();
	}
	return result + text.slice(at);
};
const areImports = (...both: Array<ts.Statement>): boolean =>
	both.every(ts.isImportDeclaration);

const LAYOUTS: Record<string, (text: string) => string> = {
	"imports on one line": (text) =>
		statements(text, (...both) => (areImports(...both) ? " " : undefined)),
	"imports on one line, and no space": (text) =>
		statements(text, (...both) => (areImports(...both) ? "" : undefined)),
	"statements that follow on the line": (text) => statements(text, () => " "),
	"each statement on a line of its own": (text) =>
		parse(text)
			.statements.map((one) => flat(one.getFullText()))
			.join("\n"),
	"the file on one line": flat,
	"a comment behind each statement": (text) => {
		let n = 0;
		return statements(text, () => ` // behind ${n++}\n`);
	},
	"a comment between the statements": (text) => {
		let n = 0;
		return statements(text, () => ` /* between ${n++} */ `);
	},
	"no space that is not needed": (text) =>
		tokens(text)
			.map(({ text: token }, n, all) =>
				/^[\w$]/.test(token) && /[\w$]$/.test(all[n - 1]?.text ?? "")
					? ` ${token}`
					: token,
			)
			.join(""),
	"a comment before each token": (text) =>
		tokens(text)
			.map(({ text: token }, n) =>
				token ? `/* inside ${n} */ ${token}` : "",
			)
			.join(" "),
	"Windows' line ends": (text) => text.replace(/\r?\n/g, "\r\n"),
	"the file on one line, with a line end of Windows": (text) =>
		`${flat(text)}\r\n`,
};

/** A project with every source in another layout. */
function laidOut(from: string, change: (text: string) => string): string {
	const root = project({}, from);
	const visit = (dir: string): void => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const file = path.join(dir, entry.name);
			if (entry.name === "node_modules") continue;
			if (entry.isDirectory()) visit(file);
			else if (file.endsWith(".ts"))
				fs.writeFileSync(file, change(fs.readFileSync(file, "utf8")));
		}
	};
	visit(root);
	return root;
}

const report = (cwd: string): UpgradeReport =>
	upgrade({ cwd, modules: [], without: [], write: true });

/** What each file becomes, without its layout. */
const result = ({ plan }: UpgradeReport): Record<string, string> =>
	Object.fromEntries(
		(plan?.files ?? []).map(({ path: file, after }) => [
			file,
			file.endsWith(".ts") ? code(after!) : after!,
		]),
	);

/** The tokens, without the last separator of a list. */
const code = (text: string): string =>
	tokens(text)
		.map(({ text: token }) => token)
		.filter(
			(token, index, all) =>
				token !== "" &&
				!(/^[,;]$/.test(token) && /^[)\]}]$/.test(all[index + 1])),
		)
		.join(" ");

/** The comments of a layout that are gone. */
const lost = ({ plan }: UpgradeReport): Array<string> =>
	(plan?.files ?? []).flatMap(({ path: file, before = "", after }) =>
		[...before.matchAll(/(behind|between) \d+/g)]
			.filter(([comment]) => !new RegExp(`${comment}\\b`).test(after))
			.map(([comment]) => `${file}: ${comment}`),
	);

const told = (findings: ReadonlyArray<Finding>): Array<string> =>
	findings.map(({ level, rule, file }) => `${level} ${rule} ${file}`).sort();

describe.each([
	["shop", path.join(FIXTURES, "shop")],
	["routes", path.join(FIXTURES, "routes")],
	["mixed", path.join(FIXTURES, "mixed")],
	["answers", path.join(FIXTURES, "answers")],
	["the template", path.join(TEMPLATES, "application")],
])("%s", (_name, from) => {
	let usual: UpgradeReport;
	beforeAll(() => (usual = report(project({}, from))));

	it.each(Object.entries(LAYOUTS))("%s", (_layout, change) => {
		const other = report(laidOut(from, change));
		expect(told(other.json.findings)).toEqual(told(usual.json.findings));
		expect(result(other)).toEqual(result(usual));
		expect(lost(other)).toEqual([]);
	});
});

const ORDERS = `import { controller, Get, param } from "@expressots/adapter-express"; import { CreateModule } from "@expressots/core"; import { inject } from "@expressots/core"; import { Books } from "./books"; // the shelf
/* read only */ @controller("/orders") export class Orders { constructor(@inject(Books) private readonly books: Books) {} @Get("/:id") one(@param("id") id: string) { return { id, title: this.books.title(id) }; } } export const OrdersModule = CreateModule([Orders]); export const SIZE = 3;
`;
const SHELF = {
	"src/app.ts": appWith("[OrdersModule, OpenModule]", {
		before: `import { OrdersModule } from "./orders"; import { OpenModule } from "./open";`,
	}),
	"src/orders.ts": ORDERS,
	"src/books.ts": `import { provide } from "@expressots/core"; @provide(Books) export class Books { title(id: string) { return "Book " + id; } }`,
	"src/open.ts": `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
@controller("/open")
export class Open {
    @Get("/")
    all() { return { ok: true }; }
}
export const OpenModule = CreateModule([Open]);
`,
};

it.each([
	["\n", (text: string) => text],
	["\r\n", (text: string) => text.replace(/\n/g, "\r\n")],
])(
	"writes files of one line, which compile and answer (%j)",
	async (end, change) => {
		const root = committed(
			Object.fromEntries(
				Object.entries(SHELF).map(([file, text]) => [
					file,
					change(text),
				]),
			),
		);
		const sent = [{ path: "/api/orders/1" }, { path: "/api/open" }];
		expect(build(root)).toEqual([]);
		const before = await answers(root, sent);
		expect(before.map(({ body }) => body)).toEqual([
			{ id: "1", title: "Book 1" },
			{ ok: true },
		]);
		const { status, json } = cli(root, "--write");
		expect([
			status,
			json.findings.filter(({ level }) => level === "blocked"),
		]).toEqual([0, []]);
		expect(build(root)).toEqual([]);
		expect((await answers(root, sent)).map(({ body }) => body)).toEqual(
			before.map(({ body }) => body),
		);
		const text = fs.readFileSync(path.join(root, "src/orders.ts"), "utf8");
		expect(text).toContain("// the shelf");
		expect(text).toContain(
			`/* read only */ @controller("/orders") export class Orders {`,
		);
		expect(text).toContain("export const SIZE = 3;");
		expect(text.split(end).join("")).not.toMatch(/[\r\n]/);
	},
);

it("names a file it cannot write and the fix, and writes nothing of it", () => {
	// As it was: the rest of the line went with an import.
	jest.spyOn(FileEdits.prototype, "linesOf").mockImplementation(function (
		this: FileEdits,
		start,
		end,
	) {
		return [start, this.lineEnd(end)];
	});
	const root = project(SHELF);
	const before = contents(root);
	const { json, plan } = report(root);
	expect(json.findings.filter(({ rule }) => rule === "unknown-code")).toEqual(
		[
			{
				level: "blocked",
				rule: "unknown-code",
				module: "OrdersModule",
				file: "src/orders.ts",
				line: 1,
				message:
					"Two changes meet on this line of src/orders.ts, so upgrade cannot write the file.",
				fix: "Run your formatter on it, so that each import, member and statement has a line of its own. Then run upgrade again.",
			},
		],
	);
	// The other module moves.
	expect(plan!.files.map(({ path: file }) => file)).not.toContain(
		"src/orders.ts",
	);
	expect(contents(root)).toEqual(before);
});

it("gives the same fix where what it wrote does not parse", () => {
	jest.spyOn(FileEdits.prototype, "linesOf").mockImplementation(
		(start, end) => [start, end - 3],
	);
	const { json } = report(project(SHELF));
	expect(json.findings).toContainEqual(
		expect.objectContaining({
			rule: "type-error",
			file: "src/orders.ts",
			message: expect.stringContaining("does not compile: TS1"),
			fix: expect.stringMatching(/^Run your formatter on it/),
		}),
	);
});
