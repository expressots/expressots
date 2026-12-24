import fs from "fs";
import path from "path";
import { readProjectLayout, withoutComments } from "./source-reader";

/** The compiler options of a tsconfig file, with those it extends. */
function compilerOptions(file: string): Record<string, unknown> {
	let config;
	try {
		config = JSON.parse(withoutComments(fs.readFileSync(file, "utf-8")));
	} catch {
		// Not there, or not to be read: what follows has its defaults.
		return {};
	}
	const base =
		typeof config.extends === "string" && config.extends.startsWith(".")
			? compilerOptions(path.resolve(path.dirname(file), config.extends))
			: {};
	return { ...base, ...config.compilerOptions };
}

/**
 * The file that `node` starts after the build, from the project's folder. The
 * build writes the path aliases as relative paths, so it needs no flag.
 */
export function detectEntryPoint(cwd: string = process.cwd()): string {
	const { sourceRoot, entryPoint } = readProjectLayout(cwd);
	const build = path.join(cwd, "tsconfig.build.json");
	const { outDir = "dist", rootDir = "." } = compilerOptions(
		fs.existsSync(build) ? build : path.join(cwd, "tsconfig.json"),
	);
	// Where the source folder is the root, its files are in outDir itself.
	const folder =
		path.posix.normalize(`${rootDir}/`) ===
		path.posix.normalize(`${sourceRoot}/`)
			? ""
			: sourceRoot;
	return path.posix.join(String(outDir), folder, `${entryPoint}.js`);
}
