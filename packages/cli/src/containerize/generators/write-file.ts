import fs from "fs";
import path from "path";
import chalk from "chalk";
import { printBullet } from "../../utils/cli-ui";

/** What became of one file of the project. */
export interface WrittenFile {
	/** Its path in the project, with `/`. */
	name: string;
	result: "created" | "replaced" | "kept";
	/** Files it has to agree with, as a compose file with its Dockerfile. */
	uses?: Array<string>;
}

/**
 * Write a file of the project, and say so. One that exists stays as it is,
 * whatever is in it, unless `force`. `content` is asked for only to write.
 */
export async function writeProjectFile(
	name: string,
	content: () => string | Promise<string>,
	{
		force,
		uses,
		note = "",
	}: { force?: boolean; uses?: Array<string>; note?: string } = {},
): Promise<WrittenFile> {
	const file = path.join(process.cwd(), name);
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
