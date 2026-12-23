/**
 * What changed between a committed OpenAPI document and the application's.
 * Only what the command writes is compared: `info`, `servers`, a security
 * scheme or anything else added by hand is not drift, and neither is the
 * order of keys or the formatting.
 */

import { canonical, isObject, type Json } from "./v5-components";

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

/** One line per difference, in the words of the committed document's reader. */
export function diffV5Documents(committed: Json, current: Json): Array<string> {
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
	// A scheme written by hand on a guarded route stays: the command never
	// writes one there.
	for (const [name, now] of after) {
		const then = before.get(name);
		if (then?.security && !now.security) {
			const { security: _, ...rest } = then;
			before.set(name, rest);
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
