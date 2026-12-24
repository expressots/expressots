import { existsSync } from "fs";
import path from "path";

/**
 * A program of the project's packages, such as `tsx`, by its whole path: from
 * the nearest `node_modules`, in `cwd` or above it, where a workspace has it.
 * Only npm scripts have that folder on PATH; an `expressots` that was
 * installed globally does not. `undefined` when no package has the program.
 */
export function findLocalBin(
	name: string,
	cwd: string = process.cwd(),
	platform: NodeJS.Platform = process.platform,
): string | undefined {
	const file = platform === "win32" ? `${name}.cmd` : name;
	for (let folder = path.resolve(cwd); ; folder = path.dirname(folder)) {
		const program = path.join(folder, "node_modules", ".bin", file);
		if (existsSync(program)) return program;
		if (folder === path.dirname(folder)) return undefined;
	}
}
