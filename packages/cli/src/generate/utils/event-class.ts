/**
 * The event class a generated handler imports. Shared by v4's and v5's
 * generators.
 */

import fs from "node:fs";
import * as nodePath from "node:path";
import { printWarning } from "../../utils/cli-ui";
import { ProjectError } from "../../utils/project-error";
import type { FileOutput } from "./command-utils";
import type { Project } from "./free-name";
import { anyCaseToKebabCase, anyCaseToPascalCase } from "./string-utils";
import { cleanName, isIdentifier } from "./valid-name";

/**
 * Find the class `--event` means. `UserCreated` and `UserCreatedEvent` are
 * one event: v4's `g ev` writes the longer name, v5's the name it is given.
 *
 * @param project - What the project declares
 * @param asked - The value of `--event`
 * @param v5 - Whether `g ev` writes a v5 event
 * @param fileOf - Where `g ev` puts an event of that name
 * @returns the class, and its file. When the project has no such class, the
 * ones `g ev` would write, with a warning that names the command.
 */
export async function eventClass(
	project: Project,
	asked: string | undefined,
	v5: boolean,
	fileOf: (target: string) => Promise<FileOutput>,
): Promise<{ name: string; file: string }> {
	const given = anyCaseToPascalCase(asked ?? "MyEvent");
	if (!isIdentifier(given))
		throw new ProjectError({
			summary: `"${asked}" cannot be the name of an event class. Nothing was written.`,
			why: `The name of an event starts with a letter and has only letters, digits, "-" and "_".`,
			fix: `--event ${cleanName(asked!).replace(/\//g, "-") || "order-placed"}`,
		});
	const base = given.replace(/(?<=.)Event$/, "");
	const target = anyCaseToKebabCase(v5 ? given : base);
	const expected = nodePath.posix.normalize(
		(await fileOf(target)).outputPath,
	);
	const names = v5
		? [given, `${given}Event`, base]
		: [`${base}Event`, given, `${given}Event`];
	for (const name of names) {
		const files = (project.exported.get(name) ?? []).filter(
			// `OrderEvent` is not the class `Order`, unless that is an event.
			(file) => name !== base || name === given || /\.event\./.test(file),
		);
		if (files.length === 0) continue;
		const file = files.includes(expected) ? expected : files[0];
		if (files.length > 1)
			printWarning(
				`${name} is in ${files.join(" and ")}: the handler imports the one in ${file}`,
				"handler",
			);
		return { name, file };
	}
	const name = v5 ? given : `${base}Event`;
	printWarning(
		fs.existsSync(expected)
			? `${expected} exports no class ${name}`
			: `${expected} does not exist yet: expressots g ev ${target}`,
		"handler",
	);
	return { name, file: expected };
}
