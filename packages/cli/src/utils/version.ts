/**
 * The version of this CLI, and the range of the `@expressots/*` packages it
 * writes and names. In a file of its own: importing `cli.ts` runs the CLI.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * From this package's own package.json, the single source of truth. That is
 * two directories above both `src/utils` and the built `bin/utils`.
 */
function readBundleVersion(): string {
	try {
		const pkgPath = resolve(__dirname, "..", "..", "package.json");
		const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
			version?: string;
		};
		if (typeof pkg.version === "string" && pkg.version.length > 0) {
			return pkg.version;
		}
	} catch {
		// fall through to the safe default below
	}
	return "0.0.0";
}

/** The current version of the ExpressoTS Bundle. */
export const BUNDLE_VERSION = readBundleVersion();

/**
 * The range of the packages at 5 that goes with a CLI. `^5.0.0` refuses
 * `5.0.0-rc.1`, so a candidate's CLI gives its own version, which accepts the
 * release too.
 */
export function range5For(version: string): string {
	const [, major] = /^(\d+)\.\d+\.\d+-/.exec(version) ?? [];
	return Number(major) >= 5 ? `^${version}` : "^5.0.0";
}

/** What `upgrade` writes, and what the fixes of `check` name. */
export const RANGE_5 = range5For(BUNDLE_VERSION);
