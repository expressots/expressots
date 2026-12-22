import type TS from "typescript";
import { UpgradeError } from "./upgrade-error";

export type TypeScript = typeof TS;

/**
 * The project's own compiler, so its syntax and its types are read as it
 * reads them; else the one the CLI can reach.
 */
export function loadTypeScript(root: string): TypeScript {
	for (const paths of [[root], undefined]) {
		let file: string;
		try {
			file = require.resolve("typescript", paths && { paths });
		} catch {
			continue;
		}
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const ts = require(file) as TypeScript;
		if (
			typeof ts.createProgram === "function" &&
			typeof ts.getDecorators === "function"
		)
			return ts;
		const version = String(ts.version ?? "");
		throw Number.parseInt(version, 10) >= 7
			? new UpgradeError(
					`TypeScript ${version} has no compiler API for tools.`,
					"npm i -D typescript@5.9.3, upgrade, then move back.",
				)
			: new UpgradeError(
					`TypeScript ${version} is too old for upgrade to read decorators with.`,
					"npm i -D typescript@5.9.3",
				);
	}
	throw new UpgradeError(
		"This project has no TypeScript installed.",
		"npm install, or npm i -D typescript@5.9.3",
	);
}
