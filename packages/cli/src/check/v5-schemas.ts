/**
 * What `describe({ schemas: jsonSchemaOf })` holds that a published document must
 * not: a default computed anew each time, and a secret the environment gave.
 * Plain Node only: the loader runs it in the user's project.
 */

type Json = Record<string, unknown>;

/** The fields of a described route read here. */
export interface DescribedRoute {
	method: string;
	path: string;
	schemas?: Record<string, Json>;
}

const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null;

/**
 * Compare two conversions of the same schema, and replace each default that
 * is not the same in both (`new Date()`, a random id) by a mark: it would
 * make every document differ from the last.
 */
function markChanged(first: unknown, second: unknown, named = false): void {
	if (!isObject(first) || !isObject(second)) return;
	for (const key of Object.keys(first)) {
		// Under `properties` a key is a field's name, not a keyword.
		if (key === "default" && !named) {
			if (JSON.stringify(first[key]) === JSON.stringify(second[key]))
				continue;
			delete first[key];
			const said = first["x-incomplete"];
			first["x-incomplete"] =
				`${said ? `${String(said)} ` : ""}The default is computed for each request.`;
		} else {
			markChanged(
				first[key],
				second[key],
				!named && (key === "properties" || key === "$defs"),
			);
		}
	}
}

/** Mark, in the first description, the defaults the second does not repeat. */
export function markComputedDefaults(
	first: Array<DescribedRoute>,
	second: Array<unknown>,
): void {
	first.forEach((route, index) => {
		const again = (second[index] as DescribedRoute | undefined)?.schemas;
		for (const [part, schema] of Object.entries(route.schemas ?? {}))
			markChanged(schema, again?.[part]);
	});
}

const SECRET_NAME = /SECRET|TOKEN|PASS|PWD|KEY|CREDENTIAL|PRIVATE|DSN/i;
/** A URL that carries a password. */
const URL_WITH_PASSWORD = /:\/\/[^/\s]*:[^/\s]+@/;

function holds(value: unknown, secret: string): boolean {
	if (typeof value === "string") return value.includes(secret);
	return (
		isObject(value) &&
		Object.entries(value).some(
			([key, item]) => key.includes(secret) || holds(item, secret),
		)
	);
}

/**
 * The first schema that holds the value of an environment variable that
 * looks like a secret, by its name or as a URL with a password. Values under
 * eight characters are passed over: they match by chance.
 */
export function findSecret(
	routes: Array<DescribedRoute>,
	env: Record<string, string | undefined>,
): { place: string; variable: string } | undefined {
	const secrets = Object.entries(env).filter(
		(entry): entry is [string, string] =>
			entry[1] !== undefined &&
			entry[1].length >= 8 &&
			(SECRET_NAME.test(entry[0]) || URL_WITH_PASSWORD.test(entry[1])),
	);
	for (const route of routes)
		for (const [part, schema] of Object.entries(route.schemas ?? {}))
			for (const [variable, value] of secrets)
				if (holds(schema, value))
					return {
						place: `The ${part} schema of ${route.method} ${route.path}`,
						variable,
					};
	return undefined;
}
