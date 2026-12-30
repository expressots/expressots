import inquirer from "inquirer";
import fs from "node:fs";
import { printError, printGenerateError } from "./cli-ui";
import { ProjectError } from "./project-error";

async function verifyIfFileExists(path: string, schematic?: string) {
	const fileExists = fs.existsSync(path);
	const fileName = path.split("/").pop() ?? path;

	if (fileExists) {
		// Nobody can answer: a script, CI or an agent runs it.
		if (!process.stdin.isTTY)
			throw new ProjectError({
				summary: `${path} exists already. Nothing was written.`,
				fix: "take another name, or delete the file and run this again.",
			});
		const answer = await inquirer.prompt([
			{
				type: "confirm",
				name: "confirm",
				message: `File [${fileName}] exists. Overwrite?`,
				default: true,
			},
		]);
		if (!answer.confirm) {
			schematic
				? printGenerateError(schematic, fileName)
				: printError("File not created!", fileName);
			process.exit(1);
		}
	}
}

export { verifyIfFileExists };
