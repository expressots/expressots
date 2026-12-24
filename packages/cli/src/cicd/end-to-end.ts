import fs from "fs";
import type { ProjectAnalysis } from "../containerize/analyzers/project-analyzer";
import { findRequiredVariables } from "../containerize/analyzers/required-variables";
import { getPlatformCommands } from "../migrate/generators/commands";
import { getRunScriptCommand } from "../utils/package-manager-commands";

/** The end-to-end job: start the application, wait for it, run the tests. */
export interface EndToEnd {
	start: string;
	/** Asks the application until it answers, for about a minute at most. */
	wait: string;
	test: string;
	/** What the application requires, and only its owner has a value for. */
	variables: Array<string>;
	/** Whether the project may talk to PostgreSQL. */
	postgres: boolean;
}

/** What to do for an end-to-end job, in a project that has no tests for it. */
export const NO_END_TO_END =
	'No end-to-end job: package.json has no "test:e2e" script. Add one that runs your end-to-end tests, and run this again with --force.';

const usesPostgres = ({ dependencies, hasDatabase }: ProjectAnalysis) =>
	dependencies.some((name) => /\bpg\b|postgres/.test(name)) ||
	(hasDatabase &&
		!dependencies.some((name) => /mysql|mongo|sqlite/.test(name)));

/** The end-to-end job of the project in the current folder, if it has tests. */
export function findEndToEnd(analysis: ProjectAnalysis): EndToEnd | undefined {
	const { scripts } = JSON.parse(fs.readFileSync("package.json", "utf-8"));
	if (!scripts?.["test:e2e"]) return undefined;

	const { packageManager, healthCheck, port } = analysis;
	const { names } = findRequiredVariables();
	// The image of the project sets these two as well.
	const known = [
		`PORT=${port}`,
		...(names.includes("NODE_ENV") ? ["NODE_ENV=production"] : []),
	];
	return {
		start: `${known.join(" ")} ${getPlatformCommands().start}`,
		// Without a health route, any answer shows that it runs.
		wait: `curl ${healthCheck.path ? "-fsS" : "-sS"} -o /dev/null --max-time 5 --retry 60 --retry-delay 1 --retry-max-time 60 --retry-all-errors http://localhost:${port}${healthCheck.path ?? "/"}`,
		test: getRunScriptCommand(packageManager, "test:e2e"),
		variables: names.filter((name) => !/^(PORT|NODE_ENV)$/.test(name)),
		postgres: usesPostgres(analysis),
	};
}

/**
 * Lines for a shell that stops at the first command that fails. The application
 * writes to a file, shown at the end: a step may wait for its output to close.
 */
export const endToEndScript = ({
	start,
	wait,
	test,
}: EndToEnd): Array<string> => [
	`${start} > app.log 2>&1 &`,
	"trap 'cat app.log' EXIT",
	wait,
	test,
];

/** Lines that name a variable without a value, and never show a value. */
export const checkVariables = (
	variables: Array<string>,
	where: string,
): Array<string> =>
	variables.map(
		(name) =>
			`test -n "\${${name}:+set}" || { echo "${name} is not set. Add it to ${where}."; exit 1; }`,
	);
