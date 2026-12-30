import { SpawnSyncOptions } from "child_process";
import fs from "fs";
import inquirer from "inquirer";
import os from "os";
import path from "path";
import { printError, printWarning } from "../utils/cli-ui";
import { printRefusal, refusalText } from "../utils/project-error";
import { isValidScriptName } from "../utils/input-validation";
import { safeSpawnSync } from "../utils/safe-spawn";
import { detectPackageManagerOrDefault } from "../utils/package-manager-commands";

const cwd = process.cwd();
const packageJsonPath = path.join(cwd, "package.json");

interface PackageJson {
	scripts?: Record<string, string>;
}

function readPackageJson(): PackageJson {
	let raw: string;
	try {
		raw = fs.readFileSync(packageJsonPath, "utf8");
	} catch (e) {
		printError(
			`Error reading package.json: ${(e as Error).message}. Run the command in the folder of a project`,
			"scripts-command",
		);
		process.exit(1);
	}

	try {
		return JSON.parse(raw);
	} catch (e) {
		printError(
			`package.json is not valid JSON: ${(e as Error).message}`,
			"scripts-command",
		);
		process.exit(1);
	}
}

function listScripts(
	packageJson: PackageJson,
	exitCode: number,
): Record<string, string> {
	const scripts = packageJson.scripts || {};
	if (Object.keys(scripts).length === 0) {
		printWarning(
			'No scripts found in package.json. Add them under "scripts".',
			"scripts-command",
		);
		process.exit(exitCode);
	}
	return scripts;
}

async function promptUserToSelectScripts(
	scripts: Record<string, string>,
): Promise<{ selectedScripts: string[] }> {
	const scriptChoices = Object.keys(scripts).map((key) => ({
		name: `${key}`,
		value: key,
	}));

	let selectionOrder: string[] = [];

	const answers = await inquirer.prompt([
		{
			type: "checkbox",
			name: "selectedScripts",
			message: "Select scripts to run:",
			choices: scriptChoices,
			filter: (selected: string[]) => {
				selectionOrder = selected;
				return selected;
			},
			loop: false,
		},
	]);

	return answers;
}

/**
 * Run the scripts one after another. One that fails does not stop the next.
 * Returns the exit code of the first that failed, or 0.
 */
function executeScripts(selectedScripts: string[], runner: string): number {
	let exitCode = 0;
	for (const script of selectedScripts) {
		if (!isValidScriptName(script)) {
			printRefusal(
				refusalText({
					summary: `Skipped the script ${JSON.stringify(script)}: its name has characters that are not allowed here.`,
					fix: "Rename it in package.json: letters, digits and : _ . / - are allowed.",
				}),
			);
			exitCode ||= 1;
			continue;
		}

		console.log(`Running ${script}...`);
		// `safeSpawnSync` (cross-spawn) handles Windows `.cmd` shim
		// resolution and cmd.exe-aware argv escaping. Script names
		// are also constrained to a strict alphanumeric/dash/dot
		// charset by `isValidScriptName` above for defense in depth.
		const options: SpawnSyncOptions = {
			stdio: "inherit",
			env: { ...process.env },
		};
		const { error, status, signal } = safeSpawnSync(
			runner,
			["run", script],
			options,
		);

		if (error) {
			const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
			printRefusal(
				refusalText({
					summary: missing
						? `${script} did not run: ${runner} is not installed.`
						: `${script} did not run: ${error.message}`,
					fix: `Install ${runner}, or remove its lock file if the project does not use it.`,
				}),
			);
			exitCode ||= 1;
		} else if (status !== 0) {
			// A process that a signal ended has no code: shells count 128 up.
			const code =
				status ?? 128 + (signal ? os.constants.signals[signal] : 0);
			printRefusal(
				refusalText({
					summary: `${script} failed with exit code ${code}.`,
					fix: "Correct what its own output above names.",
				}),
			);
			exitCode ||= code;
		}
	}
	return exitCode;
}

process.stdin.on("keypress", (ch, key) => {
	if (key && key.name === "escape") {
		console.log("Exiting...");
		process.exit(0);
	}
});

export const scriptsForm = async (scriptArgs: string[] = []): Promise<void> => {
	const packageJson = readPackageJson();
	const scripts = listScripts(packageJson, scriptArgs.length > 0 ? 1 : 0);

	const runner = detectPackageManagerOrDefault();

	if (scriptArgs.length > 0) {
		const validScripts = scriptArgs.filter((script) => scripts[script]);
		const invalidScripts = scriptArgs.filter((script) => !scripts[script]);

		if (invalidScripts.length > 0) {
			printRefusal(
				refusalText({
					summary: `Scripts not found in package.json: ${invalidScripts.join(", ")}`,
					fix: `Name scripts that it has: ${Object.keys(scripts).join(", ")}`,
				}),
			);
		}

		process.exitCode =
			executeScripts(validScripts, runner) ||
			(invalidScripts.length > 0 ? 1 : 0);
	} else {
		const { selectedScripts } = await promptUserToSelectScripts(scripts);

		if (selectedScripts.length === 0) {
			console.log("No scripts selected.");
			process.exit(0);
		}

		process.exitCode = executeScripts(selectedScripts, runner);
	}
};
