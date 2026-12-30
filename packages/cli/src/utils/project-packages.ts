import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
	detectPackageManager,
	getAddPackageArgs,
	type SupportedPackageManager,
} from "./package-manager-commands";
import type { Refusal } from "./project-error";

interface Manifest {
	packageManager?: string;
	workspaces?: unknown;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
}

function readManifest(folder: string): Manifest | undefined {
	try {
		return JSON.parse(
			readFileSync(path.join(folder, "package.json"), "utf8"),
		) as Manifest;
	} catch {
		return undefined;
	}
}

/** The folder and every folder above it. */
function upwards(folder: string): Array<string> {
	const parent = path.dirname(folder);
	return parent === folder ? [folder] : [folder, ...upwards(parent)];
}

const PNPM_WORKSPACE = "pnpm-workspace.yaml";

/** The package manager a folder shows by its files, or by `packageManager`. */
function managerOf(folder: string): SupportedPackageManager | undefined {
	const [, named] =
		/^(npm|pnpm|yarn|bun)@/.exec(
			String(readManifest(folder)?.packageManager),
		) ?? [];
	return (
		(named as SupportedPackageManager | undefined) ??
		detectPackageManager(folder) ??
		(existsSync(path.join(folder, PNPM_WORKSPACE)) ? "pnpm" : undefined)
	);
}

/**
 * The project's package manager and the folder to install in: its own, or the
 * root of the workspace it is in.
 */
function installsWith(project: string): {
	manager: SupportedPackageManager;
	folder: string;
} {
	const own = managerOf(project);
	if (own) return { manager: own, folder: project };
	for (const folder of upwards(project).slice(1)) {
		if (
			readManifest(folder)?.workspaces === undefined &&
			!existsSync(path.join(folder, PNPM_WORKSPACE))
		)
			continue;
		return { manager: managerOf(folder) ?? "npm", folder };
	}
	return { manager: "npm", folder: project };
}

/** The package manager of a project, or of the workspace it is in. */
export const packageManagerOf = (project: string): SupportedPackageManager =>
	installsWith(project).manager;

/** The line that installs the packages of a project, as typed in `cwd`. */
export function installLine(project: string, cwd = process.cwd()): string {
	const { manager, folder } = installsWith(project);
	const way = path.relative(cwd, folder);
	return `${way ? `cd ${/\s/.test(way) ? `"${way}"` : way} && ` : ""}${manager} install`;
}

/**
 * What to say where a project lists packages of ExpressoTS and has none of
 * them, or `undefined`. Yarn's Plug'n'Play has no `node_modules` at all.
 */
export function packagesMissing(cwd = process.cwd()): Refusal | undefined {
	const folders = upwards(path.resolve(cwd));
	const project = folders.find((folder) => {
		const manifest = readManifest(folder);
		return Object.keys({
			...manifest?.dependencies,
			...manifest?.devDependencies,
		}).some((name) => name.startsWith("@expressots/"));
	});
	if (
		!project ||
		folders.some(
			(folder) =>
				existsSync(path.join(folder, "node_modules", "@expressots")) ||
				existsSync(path.join(folder, ".pnp.cjs")),
		)
	)
		return undefined;
	return {
		summary: "The packages of this project are not installed.",
		why: `${path.join(project, "package.json")} lists them, and there is no node_modules with them.`,
		fix: installLine(project, cwd),
	};
}

/** What to say where a program that runs the project is not there. */
export function programMissing(program: string, cwd = process.cwd()): Refusal {
	if (program === "bun")
		return {
			summary: "Bun is not installed, or not on PATH.",
			fix: "use --runtime node, or install Bun: https://bun.sh",
		};
	const missing = packagesMissing(cwd);
	if (missing) return missing;
	const { manager } = installsWith(path.resolve(cwd));
	return {
		summary: `${program}, which runs the project's TypeScript, is not installed.`,
		fix: `${manager} ${getAddPackageArgs(manager, { dev: true }).join(" ")} ${program}`,
	};
}
