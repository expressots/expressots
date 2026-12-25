import fs from "fs";
import { printWarning } from "../utils/cli-ui";
import {
	detectPackageManager,
	getLockfileName,
} from "../utils/package-manager-commands";

/** Whether the lines of a `.gitignore` leave out a file of its folder. */
export function isIgnored(gitignore: string, file: string): boolean {
	let ignored = false;
	for (const line of gitignore.split(/\r?\n/)) {
		const [, not, pattern] = /^(!?)(?:\*\*\/|\/)?(.*?)\s*$/.exec(line)!;
		// A comment, an empty line, and a folder.
		if (!pattern || /^#|\/$/.test(pattern)) continue;
		const expression = pattern
			.replace(/[.+^${}()|\\]/g, "\\$&")
			.replace(/\*+/g, ".*")
			.replace(/\?/g, ".")
			.replace(/\[!/g, "[^");
		if (matches(`^${expression}$`, file)) ignored = !not;
	}
	return ignored;
}

/** A pattern with a `[` that nothing closes, such as `foo[`, matches no file. */
function matches(expression: string, file: string): boolean {
	try {
		return new RegExp(expression).test(file);
	} catch {
		return false;
	}
}

/** Say that the pipelines have no lockfile to install from, if so. */
export function printLockfile(command: string): void {
	const packageManager = detectPackageManager();
	if (!packageManager) {
		printWarning(
			"No lockfile: the pipeline installs from one, and stops without it. Install the packages with your package manager, commit the lockfile that it writes, and run this again with --force.",
			command,
		);
		return;
	}
	const lockfile =
		packageManager === "bun" && fs.existsSync("bun.lockb")
			? "bun.lockb"
			: getLockfileName(packageManager);
	if (
		fs.existsSync(".gitignore") &&
		isIgnored(fs.readFileSync(".gitignore", "utf-8"), lockfile)
	) {
		printWarning(
			`${lockfile} is in .gitignore: the pipeline installs from it, and stops without it. Take it out of .gitignore, and commit it.`,
			command,
		);
	}
}
