import type TS from "typescript";
import { findTypeScript, noUsableTypeScript } from "../utils/find-typescript";
import { UpgradeError } from "./upgrade-error";

export type TypeScript = typeof TS;

/**
 * The compiler that reads the project's source: the project's own, or the
 * CLI's where that one has no compiler API or cannot read decorators.
 */
export function loadTypeScript(root: string): TypeScript {
	const { found, unusable } = findTypeScript(
		root,
		(ts) =>
			typeof ts.createProgram === "function" &&
			typeof ts.getDecorators === "function",
	);
	if (found) return found.ts as TypeScript;
	const { summary, why, fix } = noUsableTypeScript(unusable, root);
	throw new UpgradeError(`${summary} ${why}`, fix);
}
