import fs from "fs";
import path from "path";
import chalk from "chalk";
import { printBullet } from "../../utils/cli-ui";

/**
 * Whether a file stays as it is: with `onlyMissing`, one that exists does.
 * It is asked before the content is made, and says what is kept.
 */
export function keepsFile(name: string, onlyMissing?: boolean): boolean {
	const file = path.join(process.cwd(), name);
	if (
		!onlyMissing ||
		!fs.statSync(file, { throwIfNoEntry: false })?.isFile()
	) {
		return false;
	}
	printBullet(chalk.gray(`Kept ${name}, which exists`));
	return true;
}

/** Write a generated file. With `onlyMissing` it fails rather than replace one. */
export function writeGenerated(
	name: string,
	content: string,
	onlyMissing?: boolean,
	note = "",
): void {
	fs.writeFileSync(path.join(process.cwd(), name), content, {
		encoding: "utf-8",
		flag: onlyMissing ? "wx" : "w",
	});
	printBullet(chalk.green(`✓ Created ${name}${note}`));
}
