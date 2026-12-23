import fs from "fs";
import path from "path";
import chalk from "chalk";
import {
	printBullet,
	printSection,
	printSuccess,
	printWarning,
} from "./cli-ui";

/** What became of one file of the project. */
export interface WrittenFile {
	/** Its path as it was asked for, mostly in the project, with `/`. */
	name: string;
	result: "created" | "replaced" | "kept";
	/** Files it has to agree with, as a compose file with its Dockerfile. */
	uses?: Array<string>;
}

/**
 * Write a file of the project, and say so. One that exists stays as it is,
 * whatever is in it, unless `force`. `content` is asked for only to write.
 * `target` is its path from the project, or an absolute one.
 */
export async function writeProjectFile(
	target: string,
	content: () => string | Promise<string>,
	{
		force,
		uses,
		note = "",
	}: { force?: boolean; uses?: Array<string>; note?: string } = {},
): Promise<WrittenFile> {
	const name = target.split(path.sep).join("/");
	const file = path.resolve(target);
	// A link counts as a file, also one that leads nowhere. A folder does not:
	// writing fails, and says why.
	const found = fs.lstatSync(file, { throwIfNoEntry: false });
	const exists = found !== undefined && !found.isDirectory();
	if (exists && !force) {
		printBullet(chalk.gray(`Kept ${name}, which exists`));
		return { name, result: "kept", uses };
	}

	const text = await content();
	fs.mkdirSync(path.dirname(file), { recursive: true });
	// "wx" fails rather than replace a file that came in the meantime.
	fs.writeFileSync(file, text, {
		encoding: "utf-8",
		flag: force ? "w" : "wx",
	});
	const result = exists ? "replaced" : "created";
	printBullet(
		chalk.green(`✓ ${exists ? "Replaced" : "Created"} ${name}${note}`),
	);
	return { name, result, uses };
}

/**
 * Say what was written and what was kept, and how to write that again.
 * `what` is written, by the command `component`.
 */
export function printOutcome(
	files: Array<WrittenFile>,
	what: string,
	component: string,
): void {
	const names = (result: WrittenFile["result"]): string =>
		files
			.filter((file) => file.result === result)
			.map(({ name }) => name)
			.join(", ");
	const [created, replaced, kept] = [
		names("created"),
		names("replaced"),
		names("kept"),
	];

	process.stdout.write("\n");
	printSuccess(
		created || replaced
			? `${what} written`
			: "Nothing to write: every file exists",
		component,
	);

	printSection("📋 Summary");
	if (created) printBullet(`Created: ${created}`);
	if (replaced) printBullet(`Replaced: ${replaced}`);
	if (!kept) return;

	printBullet(`Kept as they were: ${kept}`);
	for (const old of files.filter(({ result }) => result === "kept")) {
		const partners = files
			.filter(
				(file) =>
					file.result === "created" &&
					(file.uses?.includes(old.name) ||
						old.uses?.includes(file.name)),
			)
			.map(({ name }) => name);
		if (partners.length === 0) continue;
		printWarning(
			`${old.name} was kept and may not fit the new ${partners.join(", ")}: compare the ports, stages and file names in them.`,
			component,
		);
	}
	printWarning(
		"Files were kept. To write them again, and lose the changes in them, add --force.",
		component,
	);
}
