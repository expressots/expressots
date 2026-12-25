/**
 * Values that a project's own files name, and that a generated file repeats: a
 * Dockerfile, a compose file, a pipeline. One that cannot be written there is
 * refused with its place, never changed or left out in silence.
 */

import path from "path";

/** A path that needs no quotes, in any of the generated files. */
export const isPlainPath = (value: string): boolean =>
	/^[\w./~-]+$/.test(value);

/**
 * Whether every generated file can name this path in the project. Spaces and
 * the letters of any language can stand in quotes. What a Dockerfile, a shell,
 * Compose or .dockerignore reads as more than a name cannot, nor can a path
 * that leads out of the project, which no image has.
 */
export const isWritablePath = (value: string): boolean =>
	/^[\p{L}\p{M}\p{N}_./@][\p{L}\p{M}\p{N}_./~@=, -]*$/u.test(value) &&
	!value.endsWith(" ") &&
	!path.posix.isAbsolute(value) &&
	!value.split("/").includes("..");

const ALLOWED = "letters, digits, spaces and . _ - / @ = , ~";

/** Why a value cannot be written, and what to change. */
export const unusable = (value: string, place: string): string =>
	// As JSON, a line break is seen, and stays on the line.
	`${JSON.stringify(value)}, ${place}, cannot be written into the generated files.`;

/** What a path has to be like. */
export const PATH_RULE = `Name a path inside the project that has only ${ALLOWED}.`;

/** The path, or an error that names its place, such as `outDir in tsconfig.json`. */
export function writablePath(value: string, place: string): string {
	if (isWritablePath(value)) return value;
	throw new Error(`${unusable(value, place)} ${PATH_RULE}`);
}

/** The path as a word of a shell command. */
export const shellPath = (value: string): string =>
	isPlainPath(value) ? value : `"${value}"`;

/** COPY of a Dockerfile, whose form without quotes ends a name at a space. */
export const copyInstruction = (
	from: string,
	to: string,
	options = "",
): string =>
	isPlainPath(from) && isPlainPath(to)
		? `COPY ${options}${from} ${to}`
		: `COPY ${options}${JSON.stringify([from, to]).replace('","', '", "')}`;

/**
 * The name of an image, from that of a package or a folder: Docker takes small
 * letters and digits, with single separators between them.
 */
export const imageNameOf = (name: string, fallback: string): string =>
	name
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, (separator) =>
			/^(\.|__?|-+)$/.test(separator) ? separator : "-",
		)
		.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "") || fallback;
