/** The edit engine: what is outside an edit stays, to the byte. */

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as ts from "typescript";
import { FileEdits, unified } from "../../src/upgrade/edits";

const made: Array<string> = [];
afterAll(() => {
	for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const edit = (text: string): FileEdits =>
	new FileEdits(
		ts,
		ts.createSourceFile("a.ts", text, ts.ScriptTarget.Latest, true),
	);

/** Replace the first `old` of a text. */
const swap = (edits: FileEdits, old: string, text: string): void => {
	const start = edits.file.text.indexOf(old);
	edits.replace(start, start + old.length, text);
};

/** What `git apply` makes of a diff. */
function applied(text: string, diff: ReadonlyArray<string>): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-diff-"));
	made.push(dir);
	fs.writeFileSync(path.join(dir, "a.ts"), text);
	const result = spawnSync("git", ["apply", "--whitespace=nowarn", "-"], {
		cwd: dir,
		input: `${diff.join("\n")}\n`,
		encoding: "utf8",
	});
	expect(result.stderr).toBe("");
	return fs.readFileSync(path.join(dir, "a.ts"), "utf8");
}

const LINES = Array.from({ length: 30 }, (_, n) => `const v${n} = ${n};`);

describe.each([
	["LF", `${LINES.join("\n")}\n`],
	["CRLF", `${LINES.join("\r\n")}\r\n`],
	["no newline at the end", LINES.join("\n")],
])("a file with %s", (_name, text) => {
	const edits = edit(text);
	swap(edits, "v0 =", "first =");
	swap(
		edits,
		"const v5 = 5;",
		`const v5 = 5;${edits.newline}const more = 1;`,
	);
	swap(edits, "const v9 = 9;", "const v9 = 90;");
	const gone = text.indexOf("const v20");
	edits.replace(gone, edits.lineEnd(gone), "");
	swap(edits, "v29 = 29", "v29 = 30");

	it("changes only what the edits name", () => {
		const result = edits.apply();
		expect(result).toBe(
			text
				.replace("v0 =", "first =")
				.replace("v5 = 5;", `v5 = 5;${edits.newline}const more = 1;`)
				.replace("v9 = 9;", "v9 = 90;")
				.replace(/const v20 = 20;\r?\n/, "")
				.replace("v29 = 29", "v29 = 30"),
		);
	});

	it("gives a diff that git applies to the same text", () => {
		const diff = unified("a.ts", text, edits.hunks());
		expect(applied(text, diff)).toBe(edits.apply());
	});

	it("gives hunks of whole lines at their old numbers", () => {
		expect(
			edits
				.hunks()
				.map(({ line, old, new: now }) => [
					line,
					old.map((one) => one.trim()),
					now.map((one) => one.trim()),
				]),
		).toEqual([
			[1, ["const v0 = 0;"], ["const first = 0;"]],
			[7, [], ["const more = 1;"]],
			[10, ["const v9 = 9;"], ["const v9 = 90;"]],
			[21, ["const v20 = 20;"], []],
			[30, ["const v29 = 29;"], ["const v29 = 30;"]],
		]);
	});

	it("finds where new text came from", () => {
		const result = edits.apply();
		for (const name of ["v3 ", "v12 ", "v25 "])
			expect(edits.origin(result.indexOf(name))).toBe(text.indexOf(name));
		expect(edits.origin(result.indexOf("const more") + 3)).toBe(
			text.indexOf("const v5"),
		);
	});
});

it("moves a comment inside an edit above it, and leaves the others", () => {
	const edits = edit(
		"// top\nclass A {\n    b /* why */ = 1; // beside\n    c = '// no';\n}\n",
	);
	swap(edits, "b /* why */ = 1", "b = 2");
	swap(edits, "'// no'", "3");
	expect(edits.apply()).toBe(
		"// top\nclass A {\n    /* why */\n    b = 2; // beside\n    c = 3;\n}\n",
	);
});

it("refuses two edits that overlap", () => {
	const edits = edit("const a = 1;\n");
	edits.replace(0, 7, "let b");
	edits.replace(6, 11, "c");
	expect(() => edits.apply()).toThrow("overlap");
});
