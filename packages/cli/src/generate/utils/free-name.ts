/**
 * The name of a generated class: the short one, `Create` for `user/create`,
 * unless the project has it already. Shared by v4's and v5's generators.
 */

import fs from "node:fs";
import * as nodePath from "node:path";
import { globSync } from "glob";
import { printSuccess } from "../../utils/cli-ui";
import type { FileOutput } from "./command-utils";
import { anyCaseToPascalCase } from "./string-utils";

/**
 * A line that is only a comment: the examples in generated files name
 * classes that do not exist.
 */
const COMMENT_LINE = /^[ \t]*(?:\/\/|\*(?!\/)|\/\*(?!.*\*\/)).*$/gm;

/** The classes, types and constants the project declares, tests left out. */
function declaredNames(sourceRoot: string, writes: Array<string>): Set<string> {
	const names = new Set<string>();
	const own = new Set(writes.map((file) => nodePath.resolve(file)));
	for (const file of globSync(`${sourceRoot}/**/*.ts`, {
		ignore: ["**/node_modules/**", "**/*.{spec,test,d}.ts"],
		posix: true,
	})) {
		// A file written again does not stand in its own way.
		if (own.has(nodePath.resolve(file))) continue;
		for (const [, name] of fs
			.readFileSync(file, "utf8")
			.replace(COMMENT_LINE, "")
			.matchAll(/\b(?:class|const|interface|type)\s+([\w$]+)/g))
			names.add(name);
	}
	return names;
}

/**
 * The name for the classes of `invoice/create`: `Create`, from the last word,
 * unless the project declares one of its names already, as `user/create`
 * does. Then the folders go in front, the nearest first: `InvoiceCreate`.
 *
 * @param schematic - What is generated, for the message
 * @param out - The first file it writes
 * @param sourceRoot - Where the project's classes are looked for
 * @param writes - Every file it writes
 * @param declares - What those files declare, for a name
 */
export function freeName(
	schematic: string,
	out: Pick<FileOutput, "className" | "path">,
	sourceRoot: string,
	writes: Array<string>,
	declares: (name: string) => Array<string>,
): string {
	const last = anyCaseToPascalCase(out.className);
	if (declares(last).length === 0) return last;
	const taken = declaredNames(sourceRoot, writes);
	const folders = out.path
		.split("/")
		.filter(Boolean)
		.map((folder) => anyCaseToPascalCase(folder));
	// The feature's own folder, `create/create.controller.ts`, adds nothing.
	if (folders[folders.length - 1] === last) folders.pop();
	let name = last;
	while (declares(name).some((one) => taken.has(one)) && folders.length > 0)
		name = `${folders.pop()}${name}`;
	if (name !== last)
		printSuccess(
			`${last} is taken in this project: the name is ${name}`,
			schematic,
		);
	return name;
}
