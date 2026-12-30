/**
 * Whether files can be made of a name. What the generators declare decides:
 * `v1.0/user` is a provider like any other, and no service, whose module is
 * named after the folder.
 */

import { ProjectError } from "../../utils/project-error";

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u;

/** What TypeScript takes as the name of a class or a constant. */
export const isIdentifier = (name: string): boolean => IDENTIFIER.test(name);

/** It would end the string of a route or an import, or is Windows' "/". */
// eslint-disable-next-line no-control-regex
const NEVER = /["\\\u0000-\u001f]/;

export const isUnsafe = (target: string): boolean => NEVER.test(target);

/** The given name with only what is allowed: `users` for `1users`. */
export const cleanName = (target: string): string =>
	target
		.replace(/\\/g, "/")
		.split("/")
		.map((part) =>
			part
				.split(/[^\p{L}\p{M}\p{N}_-]+/u)
				.filter(Boolean)
				.join("-")
				.replace(/^[^\p{L}]+|[-_]+$/gu, ""),
		)
		.filter(Boolean)
		.join("/");

/** Names to give in place of one that was refused, the best first. */
export function otherNames(schematic: string, target: string): Array<string> {
	const clean = cleanName(target);
	return [
		clean,
		// The word after a "-" can name a class of its own: `user-2fa`.
		clean.replace(/[-_]+(?=\p{N})/gu, ""),
		"user",
		`my-${schematic}`,
	].filter((name) => name && name !== target);
}

/**
 * The refusal of a name.
 *
 * @param made - What would have been declared, when that is what is wrong
 * @param command - A command that works, when one was found
 */
export function nameError(
	schematic: string,
	target: string,
	made: string | undefined,
	command: string | undefined,
): ProjectError {
	const isClean = cleanName(target) === target;
	return new ProjectError({
		summary: `"${target}" cannot be a name${made ? `: ${made} is no valid name in TypeScript` : ""}. Nothing was written.`,
		why: isClean
			? `The first "-" in the name of a ${schematic} separates its folder from its own name, and that starts with a letter too.`
			: `A name starts with a letter and has only letters, digits, "-" and "_". Folders go in front, with "/".`,
		fix: command ?? "take a name such as user-profile",
	});
}
