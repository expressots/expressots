/**
 * The steps of a pipeline that install on its runner, or ask the registry for
 * an audit, in a project whose registry asks for a token. Without one, each is
 * the command alone. GitLab, CircleCI and Bitbucket give a job the variables of
 * the project by themselves; the others name them at each step.
 */

import {
	azureUnsetSecrets,
	findRegistry,
	secretVariables,
} from "../utils/registry";
import { checkVariables } from "./end-to-end";
import { jenkinsCredentials } from "./image-scan";
import { checkAzureVariables, commandBlock, WHERE } from "./test-job";

type Platform = keyof typeof WHERE | "jenkins";

/** Lines that stop and name a variable without a value. */
const check = (platform: Platform, names: Array<string>): Array<string> => {
	// Jenkins itself stops at a credential that it does not have.
	if (platform === "jenkins") return [];
	return platform === "azure"
		? checkAzureVariables(names, WHERE.azure)
		: checkVariables(names, WHERE[platform]);
};

/** The command with a settings file that is not in the checkout, for as long. */
function withFile(
	platform: Platform,
	{ env, file }: { env: string; file?: string },
	lines: Array<string>,
): Array<string> {
	return [
		// Its own shell, so that the file goes before the next command.
		"(",
		`  if [ ! -e ${file} ]; then`,
		...check(platform, [env]).map((line) => `    ${line}`),
		`    trap 'rm -f ${file}' EXIT`,
		// A shell that shows its commands shows no value of this one.
		`    (umask 077; printenv ${env} > ${file})`,
		"  fi",
		...lines.map((line) => `  ${line}`),
		")",
	];
}

/** The lines that run an install or an audit with what the registry needs. */
function registryLines(
	platform: Platform,
	packageManager: string,
	command: string,
	{ audit = false } = {},
): Array<string> {
	const { secrets } = findRegistry(packageManager);
	const variables = secrets.filter(({ file }) => !file);
	let lines = [
		// As in the image: pnpm 10.34 and later take a variable in a token from
		// the user's own file alone, not from the project's.
		packageManager === "pnpm" && variables.length > 0
			? command.replace(
					/\bpnpm (?=install|audit)/,
					"NPM_CONFIG_USERCONFIG=.npmrc $&",
				)
			: command,
	];
	for (const secret of secrets.filter(({ file }) => file))
		lines = withFile(platform, secret, lines);
	if (platform !== "github" && platform !== "azure") return lines;

	// These two have an empty variable for one that is not set.
	const unset = variables
		.filter(({ optional, emptyIsSet }) => optional && emptyIsSet)
		.map(({ env }) => `test -n "\${${env}:+set}" || unset ${env}`);
	const checks = check(
		platform,
		variables.filter(({ optional }) => !optional).map(({ env }) => env),
	);
	if (checks.length > 0 && !audit) {
		lines[lines.length - 1] += " || {";
		lines.push(...checks.map((line) => `  ${line}`), "  exit 1", "}");
	}
	return [...unset, ...lines];
}

/** An item of a `script:` list. */
export const listInstall = (
	platform: "gitlab" | "bitbucket",
	packageManager: string,
	command: string,
	orElse = "",
): string =>
	commandBlock(
		registryLines(platform, packageManager, command),
		platform === "gitlab" ? "      " : "            ",
	) + orElse;

/** The `run` of a step on GitHub, and the secrets of that step. */
export function githubInstall(packageManager: string, command: string): string {
	const env = secretVariables(
		packageManager,
		"          ",
		(name) => `\${{ secrets.${name} }}`,
	);
	return `run: ${commandBlock(registryLines("github", packageManager, command), "          ")}${env && `\n        env:${env}`}`;
}

/** The `command` of a step on CircleCI. */
export const circleCiInstallCommand = (
	packageManager: string,
	command: string,
): string =>
	`command: ${commandBlock(registryLines("circleci", packageManager, command), "            ")}`;

const azureEnv = (packageManager: string): string => {
	const env = secretVariables(
		packageManager,
		"              ",
		(name) => `$(${name})`,
	);
	return env && `\n            env:${env}`;
};

/** The step that installs on Azure, after one that empties what is not set. */
export function azureInstall(packageManager: string, command: string): string {
	// The install itself names a required one, whatever Azure gives for it.
	const unset = findRegistry(packageManager).secrets.some(
		({ optional }) => optional,
	)
		? azureUnsetSecrets(packageManager)
		: "";
	return `${unset && `${unset.slice(1)}          \n`}          - script: ${commandBlock(registryLines("azure", packageManager, command), "              ")}
            displayName: 'Install dependencies'${azureEnv(packageManager)}`;
}

/** The audit on Azure, in a job that installs first. */
export const azureAudit = (
	packageManager: string,
	command: string,
	name: string,
): string =>
	`          - script: ${commandBlock(registryLines("azure", packageManager, command, { audit: true }), "              ")} || true
            displayName: '${name}'${azureEnv(packageManager)}`;

/** A command on Jenkins, inside `script` or else with one of its own. */
export function jenkinsInstall(
	packageManager: string,
	command: string,
	{ inScript = false, orElse = "" } = {},
): string {
	const { secrets } = findRegistry(packageManager);
	const lines = registryLines("jenkins", packageManager, command);
	lines[lines.length - 1] += orElse;
	const indent = " ".repeat(28);
	const sh =
		lines.length === 1
			? `sh '${lines[0]}'`
			: `sh '''\n${lines.map((line) => indent + line).join("\n")}\n${indent.slice(4)}'''`;
	if (secrets.length === 0) return sh;
	const step = jenkinsCredentials(secrets, sh);
	return inScript
		? step
		: `script {
                    ${step}
                }`;
}

/** The variables that Yarn stops without, at every command. */
const yarnVariables = (packageManager: string): Array<string> =>
	packageManager === "yarn"
		? findRegistry(packageManager)
				.secrets.filter(({ file, optional }) => !file && !optional)
				.map(({ env }) => env)
		: [];

/** Ends the `env` of a workflow, where the step of Node.js runs Yarn too. */
export function githubYarnVariables(packageManager: string): string {
	const names = yarnVariables(packageManager);
	if (names.length === 0) return "";
	return `
  # Every command of Yarn needs it to be there. The steps that install get its value.${names
		.map((name) => `\n  ${name}: ''`)
		.join("")}`;
}

/** The same before each command of Yarn that asks no registry. */
export function emptyYarnVariables(
	pipeline: string,
	packageManager: string,
): string {
	const names = yarnVariables(packageManager);
	if (names.length === 0) return pipeline;
	return pipeline.replace(
		/\byarn (?=\w)(?!(?:install|audit|npm audit) )/g,
		`${names.map((name) => `${name}= `).join("")}$&`,
	);
}
