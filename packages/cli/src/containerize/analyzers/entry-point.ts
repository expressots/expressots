import fs from "fs";
import path from "path";
import {
	isWritablePath,
	PATH_RULE,
	unusable,
	writablePath,
} from "../../utils/project-values";
import { readProjectLayout, withoutComments } from "./source-reader";

/** Where the build puts its files, by a tsconfig file and those it extends. */
interface BuildOptions {
	outDir?: string;
	rootDir?: string;
	/** The file that names `outDir`. */
	outDirFile?: string;
}

function buildOptions(file: string): BuildOptions {
	let config;
	try {
		config = JSON.parse(withoutComments(fs.readFileSync(file, "utf-8")));
	} catch {
		// Not there, or not to be read: what follows has its defaults.
		return {};
	}
	const base =
		typeof config.extends === "string" && config.extends.startsWith(".")
			? buildOptions(path.resolve(path.dirname(file), config.extends))
			: {};
	const { outDir, rootDir } = config.compilerOptions ?? {};
	return {
		...base,
		...(outDir !== undefined && {
			outDir: String(outDir),
			outDirFile: file,
		}),
		...(rootDir !== undefined && { rootDir: String(rootDir) }),
	};
}

/** What the build makes, as paths from the project's folder. */
export interface Build {
	outDir: string;
	/** Where `outDir` is named. */
	place: string;
	/** The file that `node` starts. */
	entryPoint: string;
}

/**
 * What the build makes in the project in `cwd`, for a file that names it. An
 * error says which value cannot be written there, and where it is.
 */
export function detectBuild(cwd: string = process.cwd()): Build {
	const layout = readProjectLayout(cwd);
	const config = "in expressots.config.ts";
	const sourceRoot = writablePath(layout.sourceRoot, `sourceRoot ${config}`);
	const entryPoint = writablePath(layout.entryPoint, `entryPoint ${config}`);
	const build = path.join(cwd, "tsconfig.build.json");
	const {
		outDir: named = "dist",
		rootDir = ".",
		outDirFile = "",
	} = buildOptions(
		fs.existsSync(build) ? build : path.join(cwd, "tsconfig.json"),
	);
	const place = `outDir in ${path.relative(cwd, outDirFile).split(path.sep).join("/")}`;
	// The compiler reads `\` as `/` too.
	const slashed = named.replace(/\\/g, "/");
	if (!isWritablePath(slashed)) {
		throw new Error(`${unusable(named, place)} ${PATH_RULE}`);
	}
	const outDir = path.posix.join(slashed, ".").replace(/\/$/, "");
	// Where the source folder is the root, its files are in outDir itself.
	const folder =
		path.posix.normalize(`${rootDir}/`) ===
		path.posix.normalize(`${sourceRoot}/`)
			? ""
			: sourceRoot;
	return {
		outDir,
		place,
		entryPoint: path.posix.join(outDir, folder, `${entryPoint}.js`),
	};
}

/**
 * The file that `node` starts after the build, from the project's folder. The
 * build writes the path aliases as relative paths, so it needs no flag.
 */
export const detectEntryPoint = (cwd?: string): string =>
	detectBuild(cwd).entryPoint;
