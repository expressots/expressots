/**
 * The Node major version that the images and pipelines use where the project
 * does not rule it out: the newest one with long-term support. The official
 * images are tagged by the major version, and so are most of CircleCI's (see
 * `cicd/images.ts`).
 */
export const DEFAULT_NODE = "24";

/** Older versions with long-term support, for a range that names none. */
const OLDER = [22, 20, 18];

/** From the first version on, up to and without the second. */
type Interval = [from: number, to: number];

const number = ([major = 0, minor = 0, patch = 0]: Array<number>): number =>
	major * 1e12 + minor * 1e6 + patch;

/** The versions of one part of a range, such as `>=20.19.0` or `20.x`. */
function intervalOf(comparator: string): Interval | undefined {
	const match =
		/^(>=|<=|>|<|=|\^|~>?)?v?(\d+|[x*])(?:\.(\d+|[x*]))?(?:\.(\d+|[x*]))?(?:[-+].*)?$/i.exec(
			comparator,
		);
	if (!match) return undefined;
	const [, operator, ...texts] = match;
	const parts: Array<number> = [];
	for (const text of texts) {
		if (!/^\d+$/.test(text ?? "")) break;
		parts.push(Number(text));
	}
	// The first version after `parts` that has its first `count` numbers not.
	const after = (count: number): number =>
		count === 0
			? Infinity
			: number([...parts.slice(0, count - 1), parts[count - 1] + 1]);
	const from = number(parts);
	switch (operator) {
		case ">=":
			return [from, Infinity];
		case ">":
			return [after(parts.length), Infinity];
		case "<":
			return [0, from];
		case "<=":
			return [0, after(parts.length)];
		case "^":
			return [from, after(Math.min(parts.length, 1))];
		case "~":
		case "~>":
			return [from, after(Math.min(parts.length, 2))];
		default:
			return [from, after(parts.length)];
	}
}

/**
 * Whether a range allows the newest version of a major, which is the one that
 * an image has. `undefined` for a text that is no range.
 */
function allows(range: string, major: number): boolean | undefined {
	const newest = number([major + 1]) - 1;
	const alternatives = range.split("||").map((alternative) =>
		alternative
			.replace(/(\S+)\s+-\s+(\S+)/g, ">=$1 <=$2")
			.replace(/([<>=~^])\s+/g, "$1")
			.split(/\s+/)
			.filter(Boolean)
			.map(intervalOf),
	);
	if (alternatives.flat().includes(undefined)) return undefined;
	return (alternatives as Array<Array<Interval>>).some((intervals) =>
		intervals.every(([from, to]) => from <= newest && newest < to),
	);
}

/**
 * The Node major version for the images and pipelines of a project, from
 * `engines.node` in its package.json: 24 where that allows it or is missing,
 * and else the first version it names that it allows.
 *
 *   undefined, ">=20.19.0", "^20.19.0 || >=22.9.0" -> "24"
 *   "20.x", "^20.0.0", ">=20 <23"                  -> "20"
 */
export function resolveNodeMajor(enginesNode?: unknown): string {
	if (typeof enginesNode !== "string") return DEFAULT_NODE;
	const named = (enginesNode.match(/(?<![\d.])\d+/g) ?? []).map(Number);
	const major = [Number(DEFAULT_NODE), ...named, ...OLDER].find((each) =>
		allows(enginesNode, each),
	);
	return String(major ?? named[0] ?? DEFAULT_NODE);
}
