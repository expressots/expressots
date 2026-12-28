import chalk from "chalk";

/** What is wrong with a project or a call, why, and the line that corrects it. */
export interface Refusal {
	summary: string;
	why?: string;
	fix: string;
}

/** The lines of a refusal, as the CLI prints them everywhere. */
export function refusalText({ summary, why, fix }: Refusal): string {
	return [summary, ...(why ? [`Why: ${why}`] : []), `Fix: ${fix}`].join(
		"\n  ",
	);
}

/**
 * Print a refusal to stderr. Without the mark that `printError` puts at the
 * end: the last line is there to be copied.
 */
export function printRefusal(text: string): void {
	const [summary, ...rest] = text.split("\n");
	console.error([chalk.red(summary), ...rest].join("\n"));
}

/** An error whose message says it all: it is printed without its stack. */
export class ProjectError extends Error {
	constructor(refusal: Refusal) {
		super(refusalText(refusal));
		this.name = "ProjectError";
	}
}
