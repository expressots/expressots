import chalk from "chalk";

/** How each package manager is asked to run a script. */
const RUN: Record<string, string> = {
	npm: "npm run",
	yarn: "yarn",
	pnpm: "pnpm run",
	bun: "bun run",
};

/** The last lines of `expressots new`: what to run, and what to look at. */
export function printNextSteps({
	name,
	packageManager,
	template,
}: {
	name: string;
	packageManager: string;
	template: string;
}): void {
	const run = RUN[packageManager] ?? "npm run";
	console.log("🤙 Run the following commands to start the project:\n");
	console.log(chalk.bold.gray(`$ cd ${name}`));
	console.log(chalk.bold.gray(`$ ${run} dev`));
	if (template !== "v5") return;

	const studio = `${run} studio`;
	const line = (what: string, text: string): void =>
		console.log(`  ${chalk.bold(what.padEnd(studio.length))}  ${text}`);
	console.log("");
	line(studio, "ExpressoTS Studio, in a second terminal");
	line(
		".env",
		"the tokens of the two demo users, Ada (admin) and Bo (member)",
	);
	line("README.md", "requests to try with them, and what each file shows");
}
