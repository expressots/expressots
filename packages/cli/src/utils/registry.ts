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
	/** The file says what holds without it, so no build stops for it. */
	optional?: boolean;
	/** An empty one would hide its default: `${A-b}`, not `${A:-b}`. */
	emptyIsSet?: boolean;
	/** What it is, for the next steps. */
	what: string;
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

/** Each of these files, of whichever package manager: any of them may have a token. */
export const REGISTRY_FILES = [
	".npmrc",
	".yarnrc",
	".yarnrc.yml",
	"bunfig.toml",
];

const CREDENTIAL =
	/(?:_authToken|_auth|_password|npmAuthToken|npmAuthIdent|\btoken|\bpassword)["']?[ \t]*[=: \t][ \t]*["']?((?:\$\{[^}]*\}|[^"'\s,}])+)|:\/\/([^/\s@"']+)@/g;
/** What the registries' own tokens look like, wherever one stands. */
const TOKEN_SHAPE =
	/(?<![A-Za-z0-9])(?:(?:npm|gh[a-z])_[A-Za-z0-9]{20}|github_pat_\w{20}|glpat-[\w-]{20}|eyJ[\w-]{20})/;
const COMMENT = /(?:^|\s)[#;].*$/gm;
/** In a comment: what divides, a quote, the value, and the rest of the line. */
const NOTED =
	/(?:token|password|_auth|npmAuthIdent)["']?(?=[ \t]*([=: \t])[ \t]*(["']?)((?:\$\{[^{}]*\}|[^"'\s,}])+)(.*))/gi;
const NOTED_IN_URL = /:\/\/([^/\s@"']+)@/g;
const PUBLIC = /^(registry\.npmjs\.org|registry\.yarnpkg\.com|npm\.jsr\.io)$/;
const TOKEN = "The registry's token";

/**
 * The variables of a file: the name, then what makes it optional. Each package
 * manager has its own forms, and takes any other for plain text or an error:
 * npm 11 and Bun know `${A?}`, Yarn 2 and later `${A-b}` and `${A:-b}`, pnpm
 * all three. Bun reads `$A` too, and in bunfig.toml that alone.
 */
function variablesOf(
	file: string,
	packageManager: string,
	yarnBerry: boolean,
): RegExp {
	if (file === "bunfig.toml") return /\$([A-Za-z_]\w*)/g;
	if (packageManager === "bun") {
		return /\$(?:\{(?=\w+\??\}))?([A-Za-z_]\w*)(\?(?=\}))?/g;
	}
	if (packageManager === "pnpm") {
		return /\$\{([A-Za-z_]\w*)(\?|:?-[^}]*)?\}/g;
	}
	if (yarnBerry) return /\$\{([A-Za-z_]\w*)(:?-[^}]*)?\}/g;
	if (packageManager === "yarn") return /\$\{([A-Za-z_]\w*)\}/g;
	return /\$\{([A-Za-z_]\w*)(\?)?\}/g;
}

/**
 * Whether a comment has a token in plain text. An image keeps a comment as it
 * keeps a setting. A sentence about tokens, or the name of a variable, is none.
 */
function hasTokenInComment(text: string): boolean {
	const isPlain = (value: string): boolean =>
		/\w/.test(value.replace(/\$\{[^}]*\}|\$\w+/g, ""));
	return (text.match(COMMENT) ?? []).some(
		(comment) =>
			[...comment.matchAll(NOTED_IN_URL)].some(([, value]) =>
				isPlain(value),
			) ||
			[...comment.matchAll(NOTED)].some(
				([, divider, quote, value, rest]) =>
					isPlain(value) &&
					(/\d|.{16}/.test(value) ||
						((quote !== "" || /[=:]/.test(divider)) &&
							/^(["',}]|\s*$)/.test(rest))),
			),
	);
}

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
		const whole = fs.readFileSync(place, "utf-8");
		const text = whole.replace(/^\s*[#;].*$/gm, "");
		const variable = variablesOf(file, packageManager, berry);

		// A form that the package manager does not know is no token.
		const values = [...text.matchAll(CREDENTIAL)]
			.map(([, value, inUrl]) => value ?? inUrl)
			.filter(
				(value) =>
					value.search(variable) >= 0 ||
					value.replace(/\$\{[^}]*\}/g, "") !== "",
			);
		hasToken ||= values.length > 0;
		if (
			values.some((value) => value.search(variable) < 0) ||
			TOKEN_SHAPE.test(whole) ||
			hasTokenInComment(whole)
		) {
			if (berry) {
				throw new Error(
					`${file} has a token in it, in a setting or in a comment, and every command of Yarn needs that file in the image. Name a token in a setting as a variable, such as npmAuthToken: "\${NPM_TOKEN}", and set NPM_TOKEN where you install and build. Delete a token in a comment.`,
				);
			}
			const id = file.replace(/^\.|\.toml$/g, "");
			const what = `The text of ${file}`;
			secrets.set(id, { id, env: id.toUpperCase(), file, what });
		}
		const inTokens = new Set(
			values.flatMap((value) =>
				[...value.matchAll(variable)].map(([, name]) => name),
			),
		);
		for (const [, name, fallback] of text.matchAll(variable)) {
			if (name === "HOME") continue;
			const before = secrets.get(name);
			secrets.set(name, {
				id: name,
				env: name,
				// One place that needs it is enough.
				optional: Boolean(fallback) && before?.optional !== false,
				emptyIsSet:
					before?.emptyIsSet ||
					/^-./.test(fallback ?? "") ||
					undefined,
				what:
					inTokens.has(name) || before?.what === TOKEN
						? TOKEN
						: `A setting in ${file}`,
			});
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

/**
 * The step before that task. Azure gives a variable that nobody set as the text
 * `$(NAME)`, which would pass for a token.
 */
export function azureUnsetSecrets(packageManager: string): string {
	const { secrets } = findRegistry(packageManager);
	if (secrets.length === 0) return "";
	return `
          - bash: |${secrets
				.map(
					({ env }) => `
              if [[ "$${env}" == '$('* ]]; then echo "##vso[task.setvariable variable=${env}]"; fi`,
				)
				.join("")}
            displayName: 'Empty the secrets that are not set'
            env:${secretVariables(packageManager, "              ", (name) => `$(${name})`)}
`;
}

/** The parameter of the orb's docker/build. */
export function circleCiBuildSecrets(packageManager: string): string {
	const options = ciSecretOptions(packageManager).trim();
	return options && `\n          extra_build_args: ${options}`;
}

/** The options of `flyctl deploy`, which builds the image again. */
export const flyBuildSecrets = (packageManager: string): string =>
	findRegistry(packageManager)
		.secrets.map(({ id, env, optional }) =>
			optional
				? ` \${${env}:+--build-secret ${id}="$${env}"}`
				: ` --build-secret ${id}="$${env}"`,
		)
		.join("");

/** Says which secrets a pipeline needs, for its next steps. */
export const describeCiSecrets = (packageManager: string): Array<string> =>
	findRegistry(packageManager).secrets.map(
		({ env, optional, what }) =>
			`${env}${optional ? " (optional)" : ""} - ${what}, which the installs and the build of the image read`,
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
	const required = variables.filter(({ optional }) => !optional);
	const optional = secrets.filter((secret) => secret.optional);

	const mounts = secrets.map(({ id, file }) =>
		file
			? `--mount=type=secret,id=${id},target=/app/${file}`
			: `--mount=type=secret,id=${id}`,
	);
	const checks = secrets.map(({ id, file, optional: mayMiss }) =>
		// An empty one counts as absent: Docker gives that for one not set.
		mayMiss
			? `    if [ -s /run/secrets/${id} ]; then export ${id}="$(cat /run/secrets/${id})"; fi; \\\n`
			: `    test -s ${file ?? `/run/secrets/${id}`} || { echo "${file ?? id} is missing. ${file ? "Build" : "Set it, and build"} with: ${command}" >&2; exit 1; }; \\\n`,
	);
	const values = required.map(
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
	// Yarn stops at a required variable that is not set, whatever the command.
	if (packageManager === "yarn" && required.length > 0) {
		const empty = required.map(({ id }) => `${id}=`);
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
		`$&\n#\n# The installs read ${secrets.map(({ id, file }) => file ?? id).join(" and ")} as a secret, which no layer keeps:\n#   ${command}\n${optional.length > 0 ? `# Optional, the build works without: ${optional.map(({ id }) => id).join(", ")}\n` : ""}#`,
	);
}
