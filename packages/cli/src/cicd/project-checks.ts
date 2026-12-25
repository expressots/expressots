import fs from "fs";
import type { ProjectAnalysis } from "../containerize/analyzers/project-analyzer";
import {
	getExecCommand,
	getRunScriptCommand,
} from "../utils/package-manager-commands";
import { printWarning } from "../utils/cli-ui";
import { printLockfile } from "./lockfile";
import { findTestJob, type TestJob } from "./test-job";

/** One run of the tests. */
export interface TestStep {
	run: string;
	/** The same, for a platform that reads the coverage as Cobertura. */
	cobertura: string;
	coverage: boolean;
	job?: TestJob;
}

/** What a pipeline can check in a project, by the scripts that it has. */
export interface ProjectChecks {
	lint?: string;
	/** Checks the format, and changes nothing. */
	format?: string;
	/** The tests, and the coverage where that is another run of them. */
	tests: Array<TestStep>;
	coverage: boolean;
	/** What a run of the tests needs, if one loads the application. */
	job?: TestJob;
}

/** Above each step whose findings are for the reader alone. */
export const INFORMATIVE = "What it finds does not stop the pipeline.";

/** What to do for a lint job, in a project that has no script for it. */
export const NO_LINT =
	'No lint job: package.json has no "lint" script. Add one that runs your linter, and run this again with --force.';

/** What to do for the coverage, in a project that has no command for it. */
export const NO_COVERAGE =
	'No coverage step: package.json has no "coverage" script, and "test" does not end in Jest, or in Vitest with a coverage package. Add one, and run this again with --force.';

type Scripts = Record<string, string>;

const COVERAGE = ["coverage", "test:coverage", "test:cov"];
const FORMAT_CHECK = [
	"format:check",
	"check:format",
	"format-check",
	"prettier:check",
	"fmt:check",
];

/** Jest or Vitest, when a script ends in it: it gets the arguments then. */
const runnerOf = (script = ""): string | undefined =>
	/(?:^|[\s/])(jest|vitest)(?:\.m?js)?(?:\s|$)/.exec(
		script.split(/&&|\|\||[;|]/).pop() ?? "",
	)?.[1];

const REPORTERS: Record<string, Array<string>> = {
	jest: ["--coverageReporters=cobertura", "--coverageReporters=text"],
	vitest: ["--coverage.reporter=cobertura", "--coverage.reporter=text"],
};

/** What is left of a script without the options that change no test. */
const testsOf = (script = ""): string =>
	script
		.replace(
			/\s--(?:coverage|runInBand|ci|silent|verbose|coverage(?:Reporters|Directory|\.reporter|\.enabled)=\S+)(?=\s|$)/g,
			"",
		)
		.trim();

function findTests(
	packageManager: string,
	scripts: Scripts,
	dependencies: Array<string>,
	wantsCoverage: boolean,
	analysis?: ProjectAnalysis,
): Array<TestStep> {
	const step = (script: string, args: Array<string>, coverage: boolean) => {
		const reporters = REPORTERS[runnerOf(scripts[script]) ?? ""] ?? [];
		return {
			run: getRunScriptCommand(packageManager, script, args),
			cobertura: getRunScriptCommand(packageManager, script, [
				...args,
				...(coverage ? reporters : []),
			]),
			coverage,
			job: findTestJob(analysis, script),
		};
	};
	const plain = step("test", [], false);
	if (!wantsCoverage) return [plain];

	const own = COVERAGE.find((name) => scripts[name]);
	if (own) {
		const same =
			testsOf(scripts[own]) === testsOf(scripts.test) &&
			// These run with `test` alone.
			!scripts.pretest &&
			!scripts.posttest;
		return [...(same ? [] : [plain]), step(own, [], true)];
	}

	const runner = runnerOf(scripts.test);
	if (
		!runner ||
		(runner === "vitest" &&
			!dependencies.some((name) => name.startsWith("@vitest/coverage-")))
	)
		return [plain];
	return [
		step(
			"test",
			/\s--coverage(\s|$)/.test(scripts.test) ? [] : ["--coverage"],
			true,
		),
	];
}

function findFormat(
	packageManager: string,
	scripts: Scripts,
	dependencies: Array<string>,
): string | undefined {
	const own = FORMAT_CHECK.find(
		(name) => scripts[name] && !/\s(--write|-w)\b/.test(scripts[name]),
	);
	if (own) return getRunScriptCommand(packageManager, own);
	if (!dependencies.includes("prettier")) return undefined;

	// The files of the script that writes them, when it is a plain command.
	const files = /^prettier(\s[^#:&|;<>$`\n]*)$/
		.exec(scripts.format ?? "")?.[1]
		.replace(/\s(--write|-w)(?=\s|$)/, "")
		.trim();
	if (!files && /^prettier\s/.test(scripts.format ?? "")) {
		printWarning(
			`The format check reads src alone: ${JSON.stringify(scripts.format)}, the format script in package.json, is more than one plain command. Add a "format:check" script, and run this again with --force.`,
			"cicd",
		);
	}
	const { command, args } = getExecCommand(packageManager, "prettier", [
		"--check",
		files || "src",
	]);
	return [command, ...args].join(" ");
}

/** What the pipelines can check in the project of the current folder. */
export function findProjectChecks(
	packageManager: string,
	options: { coverage: boolean; analysis?: ProjectAnalysis },
): ProjectChecks {
	const {
		scripts = {},
		dependencies,
		devDependencies,
	}: {
		scripts?: Scripts;
		dependencies?: Record<string, string>;
		devDependencies?: Record<string, string>;
	} = fs.existsSync("package.json")
		? JSON.parse(fs.readFileSync("package.json", "utf-8"))
		: {};
	const packages = Object.keys({ ...dependencies, ...devDependencies });
	const tests = findTests(
		packageManager,
		scripts,
		packages,
		options.coverage,
		options.analysis,
	);
	return {
		lint: scripts.lint
			? getRunScriptCommand(packageManager, "lint")
			: undefined,
		format: findFormat(packageManager, scripts, packages),
		tests,
		coverage: tests.some(({ coverage }) => coverage),
		job: tests.find(({ job }) => job)?.job,
	};
}

/** Say what the pipelines do not have, and what they need of the project. */
export function printProjectChecks(
	checks: ProjectChecks,
	wantsCoverage: boolean,
	command: string,
): void {
	if (!checks.lint) printWarning(NO_LINT, command);
	if (wantsCoverage && !checks.coverage) printWarning(NO_COVERAGE, command);
	printLockfile(command);
}
