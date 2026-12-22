/**
 * File paths in the one form everything here uses: with `/`, on Windows too.
 * TypeScript names files that way and stops on a `\` in a name it is given,
 * so a path is converted where it comes in, and what these return stays so.
 */

import * as native from "node:path";

export interface Paths {
	/** A path from Node or the system, as TypeScript writes it. */
	slashes(path: string): string;
	join(...parts: Array<string>): string;
	dirname(path: string): string;
	relative(from: string, to: string): string;
	/** How one source file imports another: `./user/user.handler`. */
	specifier(from: string, to: string): string;
	/** Whether a file is below a folder, and not in its `node_modules`. */
	isInside(folder: string, file: string): boolean;
}

/** `path.win32` gives the Windows behaviour on any system, for the tests. */
export function pathsOf(path: native.PlatformPath): Paths {
	// Elsewhere `\` is a character a file name may have.
	const slashes = (one: string): string =>
		path.sep === "\\" ? one.replace(/\\/g, "/") : one;
	const relative = (from: string, to: string): string =>
		slashes(path.relative(from, to));
	return {
		slashes,
		relative,
		join: (...parts) => slashes(path.join(...parts)),
		dirname: (one) => slashes(path.dirname(one)),
		specifier(from, to) {
			const inner = relative(path.dirname(from), to).replace(
				/\.[cm]?tsx?$/,
				"",
			);
			return inner.startsWith("../") ? inner : `./${inner}`;
		},
		isInside(folder, file) {
			const inner = relative(folder, file);
			return (
				inner !== "" &&
				// Another drive has no relative path.
				!path.isAbsolute(inner) &&
				!inner
					.split("/")
					.some((part) => part === ".." || part === "node_modules")
			);
		},
	};
}

export const { slashes, join, dirname, relative, specifier, isInside } =
	pathsOf(native);
