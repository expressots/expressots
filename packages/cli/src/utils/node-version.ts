import { readFileSync } from "node:fs";
import path from "node:path";
import type { Refusal } from "./project-error";

type Version = [number, number, number];
/** From `min` on, below `max`. */
type Span = { min: Version; max?: Version };

const compare = (a: Version, b: Version): number =>
	a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * The versions that one part of an `engines` range allows, such as
 * `>=22.9.0 <25` or `^20.19`. `undefined` for what this does not read: then
 * nothing is said about the version, rather than something wrong.
 */
function spanOf(part: string): Span | undefined {
	const span: Span = { min: [0, 0, 0] };
	const words = part.replace(/([<>=^~])\s+/g, "$1").split(/\s+/);
	for (const word of words) {
		if (/^[*x]?$/.test(word)) continue;
		const [, sign, x, y, z] =
			/^(>=|<|\^|~|=|)v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?$/.exec(
				word,
			) ?? [];
		if (x === undefined) return undefined;
		const major = Number(x);
		const minor = /^\d/.test(y ?? "") ? Number(y) : undefined;
		const patch = /^\d/.test(z ?? "") ? Number(z) : undefined;
		const from: Version = [major, minor ?? 0, patch ?? 0];
		if (sign === "<") {
			if (!span.max || compare(from, span.max) < 0) span.max = from;
			continue;
		}
		if (compare(from, span.min) > 0) span.min = from;
		if (sign === ">=") continue;
		if (sign === "^" || minor === undefined) span.max = [major + 1, 0, 0];
		else if (sign === "~" || patch === undefined)
			span.max = [major, minor + 1, 0];
		else span.max = [major, minor, patch + 1];
	}
	return span;
}

/** The lowest version above `version` in the range, where it is below it. */
function lowestAbove(range: string, version: Version): Version | undefined {
	const spans = range.split("||").map((part) => spanOf(part.trim()));
	const known = spans.filter((span) => span !== undefined);
	if (known.length < spans.length) return undefined;
	const isAllowed = ({ min, max }: Span): boolean =>
		compare(version, min) >= 0 && (!max || compare(version, max) < 0);
	if (known.some(isAllowed)) return undefined;
	return known
		.map(({ min }) => min)
		.filter((min) => compare(min, version) > 0)
		.sort(compare)[0];
}

/** v5's starter reads `.env` with it: tried on every line of Node.js. */
const ENV_FLAG = "--env-file-if-exists";
const HAS_ENV_FLAG = "^20.19.0 || >=22.9.0";

/**
 * What to say where the running Node.js is too old for a project: for
 * `engines` in its package.json, or for a flag its scripts use.
 */
export function nodeTooOld(
	cwd = process.cwd(),
	running = process.versions.node,
): Refusal | undefined {
	const [major, minor, patch] = running.split(/[.-]/).map(Number);
	const version: Version = [major, minor, patch];
	let manifest: {
		engines?: { node?: string };
		scripts?: Record<string, string>;
	};
	for (let folder = path.resolve(cwd); ; folder = path.dirname(folder)) {
		try {
			manifest = JSON.parse(
				readFileSync(path.join(folder, "package.json"), "utf8"),
			);
			break;
		} catch {
			if (folder === path.dirname(folder)) return undefined;
		}
	}
	const wanted = manifest.engines?.node;
	const script = Object.entries(manifest.scripts ?? {}).find(([, line]) =>
		String(line).includes(ENV_FLAG),
	)?.[0];
	const needs = [
		{
			lowest:
				typeof wanted === "string"
					? lowestAbove(wanted, version)
					: undefined,
			why: `"engines" in package.json asks for ${wanted}.`,
		},
		{
			lowest: script && lowestAbove(HAS_ENV_FLAG, version),
			why: `The script "${script}" in package.json uses ${ENV_FLAG}, which this Node.js refuses.`,
		},
	].filter((need): need is { lowest: Version; why: string } => !!need.lowest);
	const [highest] = needs.sort((a, b) => compare(b.lowest, a.lowest));
	if (!highest) return undefined;
	const lowest = highest.lowest.join(".");
	return {
		summary: `Node.js ${running} is too old for this project, which needs ${lowest} or later.`,
		why: needs.map(({ why }) => why).join(" "),
		fix: `install a newer one, for example: nvm install ${highest.lowest[0]}`,
	};
}
