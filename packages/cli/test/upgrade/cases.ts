/**
 * Rewrites, before and after. The cases are modules of one project. The
 * code before must compile against v4's types and the code after against
 * v5's, under v4's decorator settings and, for what holds no v4 decorator any
 * more, under the standard ones. Run on its own result, `upgrade` changes
 * nothing.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as ts from "typescript";
import type { UpgradeResult } from "../../src/upgrade/findings";
import { upgrade } from "../../src/upgrade/upgrade";
import { appWith, contents, project, removeProjects, run } from "./project";

export interface Case {
	name: string;
	before: string;
	after: string;
	/** The module's list, or the whole module. */
	list?: string;
	module?: [string, string];
	files?: Record<string, string>;
	/** What becomes of some of `files`. */
	filesAfter?: Record<string, string>;
}

/** Beside every case, as `./parts`. */
const PARTS = `import { provideSingleton } from "@expressots/core";
export { Mail } from "./mail";

@provideSingleton(Users)
export class Users { all(): Array<string> { return []; } }

export class Created { constructor(readonly id: string) {} }
export class Closed { constructor(readonly id: string) {} }
`;

const MAIL = `import { provideSingleton } from "@expressots/core";

@provideSingleton(Mail)
export class Mail { send(to: string): void { void to; } }
`;

/** Files of the whole project, beside the cases. */
export function checkCases(
	CASES: ReadonlyArray<Case>,
	shared: Record<string, string> = {},
): void {
	jest.setTimeout(90_000);
	afterAll(removeProjects);

	const dirOf = (index: number): string => `src/case-${index}`;
	const moduleOf = (index: number): string => `Case${index}Module`;
	/** One application serves every case, so each has paths of its own. */
	const placed = (index: number, code: string): string =>
		code.replace(/(@(?:http\.)?controller\(\s*["'])/g, `$1/c${index}`);

	let root: string;
	let result: UpgradeResult;
	let before: Record<string, string>;

	/** Write the changes as `--json` gives them, line by line. */
	function write({ changes }: UpgradeResult): void {
		for (const { file, edits, created } of changes) {
			const at = path.join(root, file);
			if (created) fs.writeFileSync(at, "");
			const lines = fs.readFileSync(at, "utf8").split("\n");
			for (const { line, old, new: now } of [...edits].reverse()) {
				const gone = old === "" ? 0 : old.split("\n").length;
				expect(lines.slice(line - 1, line - 1 + gone).join("\n")).toBe(
					old,
				);
				lines.splice(
					line - 1,
					gone,
					...(now === "" ? [] : now.split("\n")),
				);
			}
			fs.writeFileSync(at, lines.join("\n"));
		}
	}

	/** What the compiler says of some files of the project. */
	function errors(files: Array<string>, standard = false): Array<string> {
		const config = path.join(root, "tsconfig.json");
		const { options } = ts.parseJsonConfigFileContent(
			ts.readConfigFile(config, ts.sys.readFile).config,
			ts.sys,
			root,
		);
		const program = ts.createProgram(
			files.map((file) => path.join(root, file)),
			{
				...options,
				noEmit: true,
				...(standard && {
					experimentalDecorators: false,
					emitDecoratorMetadata: false,
				}),
			},
		);
		return program
			.getSourceFiles()
			.filter(({ fileName }) =>
				fileName.startsWith(`${root.split(path.sep).join("/")}/src`),
			)
			.flatMap((file) => [
				...program.getSyntacticDiagnostics(file),
				...program.getSemanticDiagnostics(file),
			])
			.map(
				({ file, messageText }) =>
					`${file?.fileName}: ${ts.flattenDiagnosticMessageText(messageText, " ")}`,
			);
	}

	beforeAll(() => {
		const files: Record<string, string> = {
			...shared,
			"src/app.ts": appWith(
				`[${CASES.map((_, n) => moduleOf(n)).join(", ")}]`,
				{
					before: CASES.map(
						(_, n) =>
							`import { ${moduleOf(n)} } from "./case-${n}/module";`,
					).join("\n"),
				},
			),
		};
		CASES.forEach((one, n) => {
			files[`${dirOf(n)}/code.ts`] = placed(n, one.before);
			files[`${dirOf(n)}/parts.ts`] = PARTS;
			files[`${dirOf(n)}/mail.ts`] = MAIL;
			files[`${dirOf(n)}/module.ts`] = (
				one.module?.[0] ??
				`import { CreateModule } from "@expressots/core";
import { ${one.list} } from "./code";

export const MODULE = CreateModule([${one.list}]);
`
			).replace("MODULE", moduleOf(n));
			for (const [name, text] of Object.entries(one.files ?? {}))
				files[`${dirOf(n)}/${name}`] = placed(n, text);
		});
		root = project(files);
		before = contents(root);
		expect(errors(["src/app.ts"])).toEqual([]);
		result = run(root);
		expect(contents(root)).toEqual(before);
		write(result);
	});

	it("finds every case ready", () => {
		expect(
			result.findings.filter(({ level }) => level === "blocked"),
		).toEqual([]);
	});

	const text = (file: string): string =>
		fs.readFileSync(path.join(root, file), "utf8");

	it.each(CASES.map((one, n) => [one.name, n, one] as const))(
		"%s",
		(_name, n, one) => {
			expect(text(`${dirOf(n)}/code.ts`)).toBe(placed(n, one.after));
			for (const [name, after] of Object.entries(one.filesAfter ?? {}))
				expect(text(`${dirOf(n)}/${name}`)).toBe(placed(n, after));
			expect(text(`${dirOf(n)}/module.ts`)).toBe(
				(
					one.module?.[1] ??
					`import { createModule } from "@expressots/core/next";
import { ${one.list} } from "./code";

export const MODULE = createModule([${one.list}]);
`
				).replace("MODULE", moduleOf(n)),
			);
		},
	);

	it("gives code that compiles in both decorator modes", () => {
		const files = CASES.map((_, n) => `${dirOf(n)}/module.ts`);
		expect(errors(files)).toEqual([]);
		// What no module reaches is still v4, and v4 has no standard mode.
		const changed = result.changes.map(({ file }) => path.join(root, file));
		expect(
			errors(files, true).filter((error) =>
				changed.some((file) => error.startsWith(`${file}:`)),
			),
		).toEqual([]);
	});

	it("changes nothing on its own result", () => {
		const again = upgrade({ cwd: root, modules: [], without: [] });
		expect(again.json.changes).toEqual([]);
		expect(again.diffs).toEqual([]);
		expect(again.json.modules.map(({ status }) => status)).toEqual(
			CASES.map(() => "v5"),
		);
	});
}
