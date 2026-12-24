import fs from "fs";
import type { ProjectAnalysis } from "../containerize/analyzers/project-analyzer";
import { findRequiredVariables } from "../containerize/analyzers/required-variables";
import { printWarning } from "../utils/cli-ui";
import { checkVariables } from "./end-to-end";

/** What the `test` script needs, in a project where it loads the application. */
export interface TestJob {
	/** What is no secret, to write before the command: `PORT=3000 `. */
	known: string;
	/** What the application requires, and only its owner has a value for. */
	variables: Array<string>;
	/** What may need more, and the source does not name. */
	unread: Array<string>;
}

/** Why the values are made for tests, for the output of both commands. */
export const TEST_VALUES =
	"Make values for tests, not those of production: a test job runs the code of every branch.";

/** Say what the source does not name, for `command`. */
export function printUnread(unread: Array<string>, command: string): void {
	if (unread.length === 0) return;
	printWarning(
		`The source does not say whether the application needs: ${unread.join("; ")}. Add the variables that it needs to the step that runs the tests.`,
		command,
	);
}

/** Whether `npm run <name>` runs `expressots check`, itself or by a script. */
function runsCheck(
	scripts: Record<string, string>,
	name: string,
	seen: Array<string> = [],
): boolean {
	if (seen.includes(name)) return false;
	return [`pre${name}`, name, `post${name}`].some((each) => {
		const script = scripts[each] ?? "";
		return (
			/\b(expressots|ex)\s+check\b/.test(script) ||
			[
				...script.matchAll(
					/\b(?:npm|pnpm|yarn|bun)\s+run\s+([\w:.-]+)/g,
				),
			].some(([, other]) => runsCheck(scripts, other, [...seen, name]))
		);
	});
}

/**
 * What the test job of the project in the current folder has to set.
 * `undefined` when its `test` script does not load the application.
 */
export function findTestJob(analysis?: ProjectAnalysis): TestJob | undefined {
	if (!fs.existsSync("package.json")) return undefined;
	const { scripts } = JSON.parse(fs.readFileSync("package.json", "utf-8"));
	if (!runsCheck(scripts ?? {}, "test")) return undefined;

	const { names, unread } = findRequiredVariables();
	const values: Record<string, string> = {
		PORT: `${analysis?.port ?? 3000}`,
		NODE_ENV: "test",
	};
	return {
		known: names
			.filter((name) => name in values)
			.map((name) => `${name}=${values[name]} `)
			.join(""),
		variables: names.filter((name) => !(name in values)),
		unread,
	};
}

/** Where each platform keeps the values, and who does not get them. */
const WHERE = {
	github: "the secrets of the repository, under Actions. A pull request from a fork or by Dependabot gets none",
	gitlab: "the CI/CD variables of the project. A merge request from a fork gets none, and a protected variable is for protected branches only",
	circleci:
		"the environment variables of the project. A pull request from a fork gets none",
	bitbucket: "the repository variables",
	azure: "the variables of the pipeline. A pull request from a fork gets no secret one",
};

const lines = (names: Array<string>, line: (name: string) => string): string =>
	names.map((name) => `${line(name)}\n`).join("");

/** One command as it is, more of them as a block of YAML. */
const command = (script: Array<string>, indent: string): string =>
	script.length === 1
		? script[0]
		: ["|", ...script.map((line) => indent + line)].join("\n");

/** Lines that name a variable without a value on Azure, and show no value. */
export const checkAzureVariables = (
	variables: Array<string>,
	where: string,
): Array<string> =>
	// Azure leaves the text $(NAME) for a variable that is not set.
	variables.map(
		(name) =>
			`case "$${name}" in ""|\\$\\(*) echo "${name} is not set. Add it to ${where}."; exit 1 ;; esac`,
	);

/**
 * The step that runs the tests, for the pipelines of `cicd` and of
 * `containerize`. Only this step gets the secrets, not the one that installs
 * packages. Without a `TestJob` it is the command alone.
 */
export const testStep = {
	github: (
		test: TestJob | undefined,
		run: string,
		isFirst = true,
	): string => {
		const { known = "", variables = [] } = test ?? {};
		const checks = isFirst ? checkVariables(variables, WHERE.github) : [];
		return `run: ${command([...checks, known + run], " ".repeat(10))}
${variables.length > 0 ? `        env:\n${lines(variables, (name) => `          ${name}: \${{ secrets.${name} }}`)}` : ""}`;
	},

	circleci: (test: TestJob | undefined, run: string): string => {
		const { known = "", variables = [] } = test ?? {};
		return `command: ${command(
			[...checkVariables(variables, WHERE.circleci), known + run],
			" ".repeat(12),
		)}`;
	},

	/** Items of a `script:` list. */
	list: (
		platform: "gitlab" | "bitbucket",
		test: TestJob | undefined,
		run: string,
	): string => {
		const { known = "", variables = [] } = test ?? {};
		return [
			...checkVariables(variables, WHERE[platform]),
			known + run,
		].join(platform === "gitlab" ? "\n    - " : "\n          - ");
	},

	azure: (test: TestJob | undefined, run: string): string => {
		const { known = "", variables = [] } = test ?? {};
		const checks = checkAzureVariables(variables, WHERE.azure);
		// A script goes on after a command that fails.
		if (checks.length > 0) checks.unshift("set -e");
		return `script: ${command([...checks, known + run], " ".repeat(14))}
            displayName: 'Run tests'
${variables.length > 0 ? `            env:\n${lines(variables, (name) => `              ${name}: $(${name})`)}` : ""}`;
	},
};

/** What a stage of Jenkins needs; one without a value stops, and is named. */
export const jenkinsCredentials = (variables: Array<string> = []): string =>
	variables.length > 0
		? `            // Credentials of the kind "Secret text", with these IDs
            environment {
${lines(variables, (name) => `                ${name} = credentials('${name}')`)}            }
`
		: "";
