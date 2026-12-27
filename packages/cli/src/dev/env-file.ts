import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const ENV_FILE = ".env";

/**
 * Node's arguments that read a v5 project's `.env`, as its script `dev` does.
 * A variable that is already set wins over the file.
 */
export function envFileArgs(
	nodeVersion: string = process.versions.node,
): Array<string> {
	const [major, minor] = nodeVersion.split(".").map(Number);
	// It finds a file written later too: Enter in `tsx watch` starts the
	// application again with the same arguments.
	if (major > 22 || (major === 22 && minor >= 9))
		return [`--env-file-if-exists=${ENV_FILE}`];
	// Node 22.0 to 22.8 refuse that flag, and this one without a file.
	return existsSync(ENV_FILE) ? [`--env-file=${ENV_FILE}`] : [];
}

/**
 * Set `NODE_ENV` to `development` for `expressots dev`, unless the shell or
 * the project's `.env` has a value: one set here would win over the file's.
 */
export function setDevNodeEnv(): void {
	// An empty variable of the shell wins over the file too.
	if (process.env.NODE_ENV === undefined && envFileNodeEnv()) return;
	process.env.NODE_ENV ||= "development";
}

function envFileNodeEnv(): string | undefined {
	try {
		return parseEnv(readFileSync(ENV_FILE, "utf8")).NODE_ENV;
	} catch {
		// No file, or one that Node itself will report.
		return undefined;
	}
}
