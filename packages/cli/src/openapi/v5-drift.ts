/**
 * What changed between a committed OpenAPI document and the application's.
 * Only what the command writes is compared: `info`, `servers`, a security
 * scheme or anything else added by hand is not drift, and neither is the
 * order of keys or the formatting.
 */

import { canonical, isObject, type Json } from "./v5-components";
import { isOwnScheme } from "./v5-document";

const METHODS = ["get", "post", "put", "patch", "delete"];

const entries = (value: unknown): Json => (isObject(value) ? value : {});

function operations(document: Json): Map<string, Json> {
	const out = new Map<string, Json>();
	for (const [path, item] of Object.entries(entries(document.paths)))
		for (const method of METHODS) {
			const found = entries(item)[method];
			if (isObject(found))
				out.set(`${method.toUpperCase()} ${path}`, found);
		}
	return out;
}

/** How many routes a document shows. */
export const countOperations = (document: Json): number =>
	operations(document).size;

/** Whether somebody wrote this `security`: the command names one scheme, of its own. */
const byHand = (security: unknown): boolean =>
	Array.isArray(security) &&
	security.some((way) => {
		const names = Object.keys(entries(way));
		return names.length !== 1 || !isOwnScheme(names[0]);
	});

/** Whether this `security` is, to the letter, what the command writes for a registered scheme. */
function isOwn(security: unknown, document: Json): boolean {
	if (!Array.isArray(security) || security.length !== 1) return false;
	if (byHand(security)) return false;
	const [name] = Object.keys(entries(security[0]));
	const written = entries(entries(document.components).securitySchemes)[name];
	const own = { type: "http", scheme: name.slice(0, -"Auth".length) };
	return (
		canonical(security) === canonical([{ [name]: [] }]) &&
		canonical(written) === canonical(own)
	);
}

/**
 * One line per difference, in the words of the committed document's reader.
 *
 * @param scheme - The scheme the application's 401 names, as it describes
 *   itself. A core older than 4.6.1 does not say.
 */
export function diffV5Documents(
	committed: Json,
	current: Json,
	scheme?: string,
): Array<string> {
	const lines: Array<string> = [];
	const compare = (
		before: Map<string, unknown>,
		after: Map<string, unknown>,
		changed: (name: string) => string,
	): void => {
		for (const name of new Set([...before.keys(), ...after.keys()])) {
			if (!before.has(name)) lines.push(`${name}: not in the document`);
			else if (!after.has(name))
				lines.push(`${name}: no longer in the application`);
			else if (canonical(before.get(name)) !== canonical(after.get(name)))
				lines.push(changed(name));
		}
	};
	const before = operations(committed);
	const after = operations(current);
	// A scheme written by hand on a guarded route stays. The command writes
	// none there where the scheme is not registered, and else its own. The name
	// of its own says all there is in `components.securitySchemes`, which is
	// not compared for that reason. One it wrote before the authenticator named
	// a scheme that is not registered is out of date.
	for (const [name, now] of after) {
		const then = before.get(name);
		if (!then?.security || !now["x-guarded"]) continue;
		if (
			now.security
				? byHand(then.security)
				: !scheme || !isOwn(then.security, committed)
		) {
			const { security: _, ...rest } = then;
			before.set(name, {
				...rest,
				...(now.security !== undefined && { security: now.security }),
			});
		}
	}
	compare(before, after, (name) => {
		const [then, now] = [before.get(name)!, after.get(name)!];
		const keys = [...new Set([...Object.keys(then), ...Object.keys(now)])];
		return `${name}: ${keys
			.filter((key) => canonical(then[key]) !== canonical(now[key]))
			.join(", ")} changed`;
	});
	for (const kind of ["schemas", "responses"]) {
		const named = (document: Json): Map<string, unknown> =>
			new Map(
				Object.entries(entries(entries(document.components)[kind])).map(
					([name, value]) => [`components.${kind}.${name}`, value],
				),
			);
		compare(named(committed), named(current), (name) => `${name} changed`);
	}
	return lines;
}
