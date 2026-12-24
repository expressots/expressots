import path from "node:path";
import { isValidPackageName } from "../utils/input-validation";

/** Valid in form, and npm refuses them all the same. */
const REFUSED = new Set(["node_modules", "favicon.ico"]);

/** The parts of a path. One typed as on Windows has them on every system. */
const partsOf = (typed: string): Array<string> =>
	path
		.normalize(typed)
		.split(/[\\/]/)
		.filter((part) => part !== "" && part !== ".");

/** `My App` as `my-app`. What npm takes already stays as it is. */
function slug(part: string): string {
	if (isValidPackageName(part)) return part;
	// String(): the type guard above leaves `never` here.
	return String(part)
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^[^a-z0-9]+|-+$/g, "");
}

/**
 * The package name of a new project: the last part of the path it is created
 * at, as npm takes it. A scope is kept where it is typed, as in `@acme/api`.
 *
 * @param project - The name of the project as typed, which may be a path.
 * @param directory - The value of `--directory`.
 * @throws Error that names the fix, when no name can be made.
 */
export function packageNameOf(project: string, directory = ""): string {
	const folder = path.basename(path.resolve(path.join(directory, project)));
	const [name = ""] = partsOf(folder).slice(-1);
	const [scope = ""] = partsOf(project).slice(-2, -1);
	const own = slug(name);
	const owner = scope.startsWith("@") ? slug(scope.slice(1)) : "";
	const full = owner ? `@${owner}/${own}` : own;
	if (!own || REFUSED.has(own) || !isValidPackageName(full)) {
		throw new Error(
			`npm takes no package name made from "${name || folder || project}". Nothing was created. Name the project with letters a-z or digits, 214 at most, as in: expressots new my-app`,
		);
	}
	return full;
}
