/**
 * What a document must not publish: the value of an environment variable
 * that is a secret, in a route's path or in one of its schemas. The loader
 * looks through the schemas too, with a shorter list of names.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

/** The fields of a described route read here. */
interface PublishedRoute {
	method: string;
	path: string;
	schemas?: Partial<Record<string, unknown>>;
}

/** A variable, and a value it has in the shell or in a `.env` file. */
type Variable = [name: string, value: string];

export interface Secrets {
	/** Why the document may not be published, or `undefined`. */
	find(routes: Array<PublishedRoute>): string | undefined;
	/** The text with each secret replaced by its variable's name. */
	redact(text: string): string;
}

/** A part of a name, between `_`, digits and capitals, that says "secret". */
const SECRET_PART =
	/^(?:\w*(?:SECRET|TOKEN|PASSWORD|PASSWD|PWD|CREDENTIAL)|(?:ACCESS|API|APP|AUTH|ENCRYPTION|JWT|MASTER|PRIVATE|SECRET|SIGNING|SSH)?KEY|(?:DB|MAIL|PG|REDIS|SMTP|USER)?PASS|PASSPHRASE|PASSCODE|CRED|PRIVATE|DSN|SALT|SEED|SIGNING|SIGNATURE|BEARER|SK)S?$/;
/** With `AUTH`, the last part tells a setting (`AUTH_URL`) from a secret. */
const SETTING_PART =
	/^(?:ALG|ALGORITHM|AUDIENCE|CALLBACK|COOKIE|DOMAIN|ENABLED|ENDPOINT|HEADER|HOST|ID|ISSUER|METHOD|MODE|NAME|PATH|PORT|PREFIX|PROVIDER|REALM|REDIRECT|ROUTE|SCHEME|SCOPE|SCOPES|SERVER|SERVICE|SOCK|TTL|TYPE|URI|URL)$/;
/** The shell's own, for folders. */
const FOLDERS = new Set(["PWD", "OLDPWD"]);
/** A URL that carries a password. */
const URL_WITH_PASSWORD = /:\/\/[^/\s]*:[^/\s]+@/;
/** Shorter values (`true`, `3000`) are in a document by chance. */
const SHORTEST = 8;
/** Longer ones that are there by chance too. */
const EVERYDAY =
	/^(?:required|optional|disabled|anonymous|development|production|localhost)$/i;

/** Whether a variable's name says that its value is a secret. */
export function isSecretName(name: string): boolean {
	if (FOLDERS.has(name)) return false;
	const parts = name
		.replace(/([a-z])([A-Z])/g, "$1_$2")
		.toUpperCase()
		.split(/[^A-Z]+/)
		.filter(Boolean);
	return (
		parts.some((part) => SECRET_PART.test(part)) ||
		(parts.includes("AUTH") && !SETTING_PART.test(parts[parts.length - 1]))
	);
}

/** The ways a value may stand in a path: a route's path has no double slash and none at its end. */
function spellings(value: string): Array<string> {
	const inPath = value.replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
	return [value, inPath, encodeURIComponent(value), encodeURI(value)].filter(
		(one, index, all) =>
			one.length >= SHORTEST && all.indexOf(one) === index,
	);
}

/** Every text of a schema, its fields' names included. A number is no text. */
const textOf = (schema: unknown): string =>
	JSON.stringify(schema, (_, value: unknown) =>
		typeof value === "number" ? null : value,
	);
const inJson = (value: string): string => JSON.stringify(value).slice(1, -1);

/** The secrets among the variables. */
export function secretsOf(variables: Array<Variable>): Secrets {
	const secrets = variables
		.map(([name, value]): Variable => [name, value.trim()])
		.filter(
			([name, value]) =>
				value.length >= SHORTEST &&
				!EVERYDAY.test(value) &&
				(isSecretName(name) || URL_WITH_PASSWORD.test(value)),
		)
		.flatMap(([name, value]) =>
			spellings(value).map((text) => ({ name, text })),
		)
		// The longest first: one may hold another.
		.sort((a, b) => b.text.length - a.text.length);

	const redact = (text: string): string =>
		secrets.reduce(
			(left, secret) => left.split(secret.text).join(`<${secret.name}>`),
			text,
		);

	return {
		redact,
		find(routes) {
			for (const { method, path, schemas } of routes) {
				const route = `${method} ${redact(path)}`;
				const inPath = secrets.find(({ text }) => path.includes(text));
				if (inPath)
					return `The path of ${route} holds the value of ${inPath.name}, and the document would publish it.\n  Fix: give the route a path without it, and compare ${inPath.name} with a header in a guard. If it is no secret, give the variable another name.`;
				for (const [part, schema] of Object.entries(schemas ?? {})) {
					const written = textOf(schema) ?? "";
					const found = secrets.find(({ text }) =>
						written.includes(inJson(text)),
					);
					if (found)
						return `The ${part} schema of ${route} holds the value of ${found.name}, and the document would publish it.\n  Fix: read ${found.name} where it is used, not in the schema. If it is no secret, give the variable another name.`;
				}
			}
			return undefined;
		},
	};
}

/** The files Node or Bun may take variables from, beside `expressots.config.ts`. */
const ENV_FILES = ["", ".development", ".production", ".test"].flatMap(
	(mode) => [`.env${mode}`, `.env${mode}.local`],
);

/** The variables of the shell, and those of the project's `.env` files. */
export function projectVariables(root: string): Array<Variable> {
	const fromFiles = ENV_FILES.flatMap((file) => {
		try {
			return Object.entries(
				parseEnv(readFileSync(join(root, file), "utf8")),
			);
		} catch {
			return []; // There is no such file.
		}
	});
	return [...Object.entries(process.env), ...fromFiles].filter(
		(entry): entry is Variable => entry[1] !== undefined,
	);
}
