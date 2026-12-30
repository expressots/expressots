import chalk from "chalk";

/** Print a warning to stderr: stdout is for the report alone. */
export function printCostsWarning(message: string): void {
	console.error(chalk.yellow(`Warning: ${message}`));
}
