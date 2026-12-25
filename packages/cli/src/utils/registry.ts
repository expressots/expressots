/**
 * What the project's own files tell its package manager about the registry. An
 * image needs the settings at each install, and must keep no token of them: a
 * build gets those as secrets, which leave nothing in a layer or the history.
 */

import fs from "fs";
import path from "path";
import { isYarnBerry } from "./package-manager-commands";

/** A secret of the build: a variable, or a whole file that has a token. */
export interface BuildSecret {
	/** What `--secret` calls it: the name of the variable, or `npmrc`. */
	id: string;
	/** The variable that has it, in a pipeline for a file too. */
	env: string;
	file?: string;
}

/** The files that a package manager reads its registry from. */
export function registryFiles(
	packageManager: string,
	yarnBerry: boolean,
): Array<string> {
	if (packageManager === "bun") return [".npmrc", "bunfig.toml"];
	if (packageManager !== "yarn") return [".npmrc"];
	return yarnBerry ? [".yarnrc.yml"] : [".npmrc", ".yarnrc"];
}

const CREDENTIAL =
	/(?:_authToken|_auth|_password|npmAuthToken|npmAuthIdent|\btoken|\bpassword)["']?[ \t]*[=: \t][ \t]*["']?([^"'\s,}]+)|:\/\/([^/\s@"']+)@/g;
const PUBLIC = /^(registry\.npmjs\.org|registry\.yarnpkg\.com|npm\.jsr\.io)$/;

/**
 * The secrets of a build, and the registries that have no token beside them,
 * such as one whose token is in the `.npmrc` of the home folder.
 */
export function findRegistry(
	packageManager: string,
	cwd: string = process.cwd(),
): { secrets: Array<BuildSecret>; withoutToken: Array<string> } {
	const secrets = new Map<string, BuildSecret>();
	const hosts = new Set<string>();
	let hasToken = false;
	const berry = packageManager === "yarn" && isYarnBerry(cwd);
	for (const file of registryFiles(packageManager, berry)) {
		const place = path.join(cwd, file);
		if (!fs.existsSync(place)) continue;
		const text = fs
			.readFileSync(place, "utf-8")
			.replace(/^\s*[#;].*$/gm, "");
		// Bun alone reads a variable without braces.
		const variable =
			file === "bunfig.toml"
				? /\$\{?([A-Za-z_]\w*)/g
				: /\$\{([A-Za-z_]\w*)/g;

		const values = [...text.matchAll(CREDENTIAL)].map(
			([, value, inUrl]) => value ?? inUrl,
		);
		hasToken ||= values.length > 0;
		if (values.some((value) => value.search(variable) < 0)) {
			if (berry) {
				throw new Error(
					`${file} has a token in it, and every command of Yarn needs that file in the image. Name the token as a variable there, such as npmAuthToken: "\${NPM_TOKEN}", and set NPM_TOKEN where you install and build.`,
				);
			}
			const id = file.replace(/^\.|\.toml$/g, "");
			secrets.set(id, { id, env: id.toUpperCase(), file });
		}
		for (const [, name] of text.matchAll(variable)) {
			if (name !== "HOME") secrets.set(name, { id: name, env: name });
		}
		for (const [, host] of text.matchAll(
			/https?:\/\/([^/\s"'@]+)(?=[/\s"']|$)/g,
		)) {
			if (!PUBLIC.test(host)) hosts.add(host);
		}
	}
	return {
		secrets: [...secrets.values()],
		withoutToken: hasToken ? [] : [...hosts],
	};
}

/** The options of `docker build`, each with a space after it. */
export const secretOptions = (
	secrets: Array<BuildSecret>,
	{ ci = false } = {},
): string =>
	secrets
		.map(({ id, env, file }) =>
			file && !ci
				? `--secret id=${id},src=${file} `
				: `--secret id=${id},env=${env} `,
		)
		.join("");

/** The same for a pipeline, whose platform has each secret in a variable. */
export const ciSecretOptions = (packageManager: string): string =>
	secretOptions(findRegistry(packageManager).secrets, { ci: true });

/** Lines of YAML that give a step its secrets, `value` as the platform does. */
export const secretVariables = (
	packageManager: string,
	indent: string,
	value: (name: string) => string,
): string =>
	findRegistry(packageManager)
		.secrets.map(({ env }) => `\n${indent}${env}: ${value(env)}`)
		.join("");

/** Ends the `with` of docker/build-push-action, and gives the step its secrets. */
export function githubBuildSecrets(packageManager: string): string {
	const { secrets } = findRegistry(packageManager);
	if (secrets.length === 0) return "";
	return `
          secret-envs: |${secrets.map(({ id, env }) => `\n            ${id}=${env}`).join("")}
        env:${secretVariables(packageManager, "          ", (name) => `\${{ secrets.${name} }}`)}`;
}

/** Ends the `inputs` of a Docker@2 task that builds, in the same way. */
export function azureBuildSecrets(packageManager: string): string {
	const options = ciSecretOptions(packageManager).trim();
	if (!options) return "";
	return `
              arguments: '${options}'
            env:${secretVariables(packageManager, "              ", (name) => `$(${name})`)}`;
}

/** The parameter of the orb's docker/build. */
export function circleCiBuildSecrets(packageManager: string): string {
	const options = ciSecretOptions(packageManager).trim();
	return options && `\n          extra_build_args: ${options}`;
}

/** The options of `flyctl deploy`, which builds the image again. */
export const flyBuildSecrets = (packageManager: string): string =>
	findRegistry(packageManager)
		.secrets.map(({ id, env }) => ` --build-secret ${id}="$${env}"`)
		.join("");

/** Says which secrets a pipeline needs, for its next steps. */
export const describeCiSecrets = (packageManager: string): Array<string> =>
	findRegistry(packageManager).secrets.map(
		({ env, file }) =>
			`${env} - ${file ? `The text of ${file}` : "The registry's token"}, which the build of the image reads`,
	);

const INSTALL =
	/^RUN ((?:npm (?:ci|install(?! -g))|pnpm install|yarn (?:install|workspaces)|bun install)\b.*)$/gm;

/** Gives each install of a Dockerfile the secrets, and says how to pass them. */
export function mountSecrets(
	dockerfile: string,
	name: string,
	packageManager: string,
): string {
	const { secrets } = findRegistry(packageManager);
	if (secrets.length === 0) return dockerfile;
	const command = `docker build ${secretOptions(secrets)}${name === "Dockerfile" ? "" : `-f ${name} `}.`;
	const variables = secrets.filter(({ file }) => !file);

	const mounts = secrets.map(({ id, file }) =>
		file
			? `--mount=type=secret,id=${id},target=/app/${file}`
			: `--mount=type=secret,id=${id}`,
	);
	const checks = secrets.map(
		({ id, file }) =>
			`    test -s ${file ?? `/run/secrets/${id}`} || { echo "${file ?? id} is missing. ${file ? "Build" : "Set it, and build"} with: ${command}" >&2; exit 1; }; \\\n`,
	);
	const values = variables.map(
		({ id }) => `${id}="$(cat /run/secrets/${id})" `,
	);
	// pnpm 10.34 and later take a variable in a token from the user's own file
	// alone, not from the project's: this says that the two are one.
	if (packageManager === "pnpm" && variables.length > 0) {
		values.push("NPM_CONFIG_USERCONFIG=/app/.npmrc ");
	}
	let text = dockerfile.replace(
		INSTALL,
		(_, install: string) =>
			`RUN ${mounts.join(" ")} \\\n${checks.join("")}    ${values.join("")}${install}`,
	);
	// Yarn stops at a variable that is not set, whatever the command.
	if (packageManager === "yarn" && variables.length > 0) {
		const empty = variables.map(({ id }) => `${id}=`);
		text = text
			.replace(/^RUN (yarn \w+)$/gm, `RUN ${empty.join(" ")} $1`)
			.replace(
				/^CMD \["yarn"/m,
				`CMD ${JSON.stringify(["env", ...empty, "yarn"])
					.slice(0, -1)
					.replace(/,/g, ", ")}`,
			);
	}
	return text.replace(
		"\n# Generated by ExpressoTS CLI",
		`$&\n#\n# The installs read ${secrets.map(({ id, file }) => file ?? id).join(" and ")} as a secret, which no layer keeps:\n#   ${command}\n#`,
	);
}
