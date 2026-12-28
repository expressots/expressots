import type TS from "typescript";
import type { Refusal } from "./project-error";
import { installLine } from "./project-packages";

/** What TypeScript exports: 7 has a version, and no compiler API. */
export type AnyTypeScript = Partial<typeof TS>;

export interface FoundTypeScript {
	ts: AnyTypeScript;
	file: string;
	/** Whether the project has it, and not only the CLI. */
	isProjects: boolean;
}

/**
 * The project's own TypeScript where it is usable, so that its source is read
 * as it reads it; else the one the CLI brings. A project may have none, or
 * TypeScript 7, which has no compiler API. `unusable` is the last one refused.
 */
export function findTypeScript(
	folder: string,
	isUsable: (ts: AnyTypeScript) => boolean,
): { found?: FoundTypeScript; unusable?: FoundTypeScript } {
	let unusable: FoundTypeScript | undefined;
	for (const paths of [[folder], undefined]) {
		let file: string;
		try {
			file = require.resolve("typescript", paths && { paths });
		} catch {
			continue;
		}
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const ts = require(file) as AnyTypeScript;
		const one = { ts, file, isProjects: !!paths };
		if (isUsable(ts)) return { found: one };
		unusable = one;
	}
	return { unusable };
}

/** Neither will do: the CLI brings one that does, so something replaced it. */
export function noUsableTypeScript(
	unusable: FoundTypeScript | undefined,
	folder: string,
): Required<Refusal> {
	const version = unusable?.ts.version ?? "of an unknown version";
	const lacks =
		Number.parseInt(version, 10) < 7
			? "is too old for the CLI"
			: "has no compiler API for tools";
	return {
		summary: unusable
			? `TypeScript ${version} ${lacks}.`
			: "No TypeScript is installed.",
		why: `The CLI got no other: ${unusable?.file ?? "none is installed"}. An override of typescript for every package does that.`,
		fix: `take typescript out of "overrides" or "resolutions" in package.json, or out of pnpm-workspace.yaml, then: ${installLine(folder)}`,
	};
}
