/**
 * Moves the JSON Schemas of `describe({ schemas: jsonSchemaOf })` into an OpenAPI
 * document. A schema's own definitions become `components.schemas`, and its
 * references follow them: inside a document, `#/$defs/User` and `#` would
 * point at the document, not at the schema.
 */

export type Json = Record<string, unknown>;

/** Keywords that hold one schema, a list of them, or schemas by name. */
const SCHEMA = new Set([
	"additionalProperties",
	"contains",
	"else",
	"if",
	"items",
	"not",
	"propertyNames",
	"then",
	"unevaluatedItems",
	"unevaluatedProperties",
]);
const SCHEMA_LIST = new Set([
	"allOf",
	"anyOf",
	"items",
	"oneOf",
	"prefixItems",
]);
const SCHEMA_MAP = new Set([
	"dependentSchemas",
	"patternProperties",
	"properties",
]);
/** Said for a whole schema, or moved: not copied. */
const LEFT_OUT = new Set(["$schema", "$defs", "definitions", "x-optional"]);

const LOCAL = "#/components/schemas/";

export const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** JSON with every object's keys in order, so equal values are equal text. */
export function canonical(value: unknown): string {
	return JSON.stringify(value, (_, item) =>
		isObject(item)
			? Object.fromEntries(
					Object.keys(item)
						.sort()
						.map((key) => [key, item[key]]),
				)
			: item,
	);
}

/** Text as an operation id or a component's name: letters, digits and `_`. */
export function identifier(text: string): string {
	return text.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "_";
}

/** Copy a schema, giving each reference to `rename`. Values are left alone. */
function rewrite(schema: unknown, rename: (ref: string) => string): unknown {
	if (!isObject(schema)) return schema;
	const out: Json = {};
	for (const [key, value] of Object.entries(schema)) {
		if (LEFT_OUT.has(key)) continue;
		if (key === "$ref" && typeof value === "string")
			out[key] = rename(value);
		else if (SCHEMA_LIST.has(key) && Array.isArray(value))
			out[key] = value.map((item) => rewrite(item, rename));
		else if (SCHEMA.has(key)) out[key] = rewrite(value, rename);
		else if (SCHEMA_MAP.has(key) && isObject(value))
			out[key] = Object.fromEntries(
				Object.entries(value).map(([name, item]) => [
					name,
					rewrite(item, rename),
				]),
			);
		else out[key] = value;
	}
	return out;
}

/** `components.schemas`, filled as schemas are added. */
export class Components {
	constructor(readonly schemas: Record<string, Json>) {}

	/**
	 * Add a schema's definitions and give the schema that refers to them.
	 * A definition keeps its name, as zod's `.meta({ id: "User" })` gives it,
	 * unless another schema of that name says something else; `owner`, the
	 * operation and part, names the rest.
	 */
	add(schema: Json, owner: string): Json {
		const definitions: Record<string, unknown> = {
			...(schema.definitions as Json | undefined),
			...(schema.$defs as Json | undefined),
		};
		const names = new Map<string, string>();
		const taken = new Set<string>();
		let refersToRoot = false;
		const rename = (ref: string): string => {
			if (ref === "#") {
				refersToRoot = true;
				return LOCAL + names.get("#");
			}
			const [, key, rest] =
				/^#\/(?:\$defs|definitions)\/([^/]+)(.*)$/.exec(ref) ?? [];
			const name =
				key &&
				names.get(
					decodeURIComponent(key)
						.replace(/~1/g, "/")
						.replace(/~0/g, "~"),
				);
			return name ? LOCAL + name + rest : ref;
		};
		const name = (key: string, wanted: string): void => {
			let free = wanted;
			for (let n = 2; taken.has(free); n++) free = `${wanted}_${n}`;
			taken.add(free);
			names.set(key, free);
		};
		name("#", owner);
		for (const key of Object.keys(definitions))
			name(
				key,
				key.startsWith("__")
					? `${owner}_${identifier(key)}`
					: identifier(key),
			);

		const all: Array<[string, unknown]> = [
			["#", schema],
			...Object.entries(definitions),
		];
		for (;;) {
			// A name another schema has: renamed, which changes what refers
			// to it, so everything is written and compared again.
			const clash = all.find(([key, value]) => {
				const there = this.schemas[names.get(key)!];
				return (
					there !== undefined &&
					canonical(there) !== canonical(rewrite(value, rename))
				);
			});
			if (!clash) break;
			const [key] = clash;
			const qualified = `${owner}_${identifier(key)}`;
			name(
				key,
				names.get(key) === qualified ? `${qualified}_` : qualified,
			);
		}
		refersToRoot = false;
		const root = rewrite(schema, rename) as Json;
		for (const [key, value] of Object.entries(definitions))
			this.schemas[names.get(key)!] = rewrite(value, rename) as Json;
		if (!refersToRoot) return root;
		this.schemas[names.get("#")!] = root;
		return { $ref: LOCAL + names.get("#") };
	}

	/** The schema itself, where this one only refers to it. */
	resolve(schema: Json): Json {
		let at = schema;
		for (let depth = 0; depth < 32; depth++) {
			const ref = at.$ref;
			if (typeof ref !== "string" || !ref.startsWith(LOCAL)) break;
			const next = this.schemas[ref.slice(LOCAL.length)];
			if (!next) break;
			at = next;
		}
		return at;
	}

	/** The schemas `used` refers to, and those they do, by name. */
	usedBy(used: unknown): Record<string, Json> {
		const kept = new Set<string>();
		const visit = (value: unknown): void => {
			if (Array.isArray(value)) value.forEach(visit);
			if (!isObject(value)) return;
			for (const [key, item] of Object.entries(value)) {
				if (
					key === "$ref" &&
					typeof item === "string" &&
					item.startsWith(LOCAL)
				) {
					const name = item.slice(LOCAL.length).split("/")[0];
					if (kept.has(name)) continue;
					kept.add(name);
					visit(this.schemas[name]);
				} else visit(item);
			}
		};
		visit(used);
		return Object.fromEntries(
			[...kept]
				.filter((name) => this.schemas[name])
				.sort()
				.map((name) => [name, this.schemas[name]]),
		);
	}
}

/**
 * An object schema's fields, one by one, as query and header parameters
 * need them; `undefined` when it is not simply an object with named fields.
 */
export function fieldsOf(
	schema: Json,
	components: Components,
): { properties: Record<string, Json>; required: Set<string> } | undefined {
	const at = components.resolve(schema);
	if (at.anyOf || at.oneOf || at.not) return undefined;
	const members = Array.isArray(at.allOf)
		? at.allOf.map((item) => fieldsOf(item as Json, components))
		: [];
	if (members.includes(undefined)) return undefined;
	if (!isObject(at.properties) && members.length === 0) return undefined;
	const properties: Record<string, Json> = {};
	const required = new Set<string>((at.required as Array<string>) ?? []);
	for (const member of members) {
		Object.assign(properties, member!.properties);
		member!.required.forEach((name) => required.add(name));
	}
	for (const [name, value] of Object.entries(
		(at.properties as Json | undefined) ?? {},
	))
		// `true`, a schema that accepts anything, says as much as `{}`.
		properties[name] = isObject(value) ? value : {};
	return { properties, required };
}
