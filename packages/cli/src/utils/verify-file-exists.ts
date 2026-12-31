import inquirer, { type ConfirmQuestion } from "inquirer";
import fs from "node:fs";
import type { Interface } from "node:readline";
import { finished } from "node:stream";
import { printError, printGenerateError } from "./cli-ui";
import { ProjectError } from "./project-error";

/**
 * Ask, in a terminal or of what is piped in. Input that ends without an answer
 * is an error: inquirer would wait until the process ends without a word.
 */
async function ask(
	path: string,
	question: ConfirmQuestion<{ confirm: boolean }>,
): Promise<{ confirm: boolean }> {
	const asked = inquirer.prompt([question]);
	// Its types keep them for subclasses.
	const ui = asked.ui as unknown as Pick<Interface, "close"> & {
		rl: Interface;
	};
	// inquirer pauses readline when it is done. Readline closes with its input,
	// and from Node 24 on it throws at a pause after that.
	ui.rl.once("close", () => (ui.rl.pause = () => ui.rl));
	let isAnswered = false;
	ui.rl.once("line", () => (isAnswered = true));
	let forget: (() => void) | undefined;
	const ended = new Promise<never>((_, reject) => {
		forget = finished(process.stdin, { writable: false }, () => {
			// An answer can be the last thing in the input.
			if (isAnswered) return;
			ui.close();
			process.stdout.write("\n");
			reject(
				new ProjectError({
					summary: `${path} exists already. Nothing was written.`,
					fix: "take another name, or pipe `yes |` into the command to overwrite it.",
				}),
			);
		});
	});
	try {
		return await Promise.race([asked, ended]);
	} finally {
		forget?.();
	}
}

async function verifyIfFileExists(path: string, schematic?: string) {
	const fileExists = fs.existsSync(path);
	const fileName = path.split("/").pop() ?? path;

	if (fileExists) {
		const answer = await ask(path, {
			type: "confirm",
			name: "confirm",
			message: `File [${fileName}] exists. Overwrite?`,
			default: true,
		});
		if (!answer.confirm) {
			schematic
				? printGenerateError(schematic, fileName)
				: printError("File not created!", fileName);
			process.exit(1);
		}
	}
}

export { verifyIfFileExists };
