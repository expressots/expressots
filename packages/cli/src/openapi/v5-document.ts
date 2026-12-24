/**
 * The OpenAPI 3.1 document of a v5 application, built from its own
 * `describe({ schemas: jsonSchemaOf })`. It says what the framework knows and marks
 * what it does not: response bodies are not declared in v5. No guard's name
 * is written, since a guard's name holds the roles it asks for.
 */

import {
	Components,
	fieldsOf,
	identifier,
	isObject,
	type Json,
} from "./v5-components";

const PARTS = ["body", "params", "query", "headers"] as const;
type Part = (typeof PARTS)[number];

/** The fields of `describe({ schemas: jsonSchemaOf })` the document is made from. */
export interface DescribedApp {
	/** The application's own limit: 0 for none, absent for the default. */
	maxBodySize?: number;
	/** What a 401 says in `WWW-Authenticate`. An older core does not tell. */
	scheme?: string;
	routes: Array<{
		method: string;
		path: string;
		controller: string;
		handler: string;
		status: number;
		validates: Array<string>;
		guards: Array<string>;
		schemas?: Partial<Record<Part, Json>>;
		maxBodySize?: number;
	}>;
}
type Route = DescribedApp["routes"][number];

export interface OpenApiInfo {
	title: string;
	version: string;
}

/** Methods in the order a path lists them. */
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/** Headers OpenAPI describes elsewhere, and says to ignore as parameters. */
const NOT_PARAMETERS = new Set(["accept", "authorization", "content-type"]);

/**
 * The schemes OpenAPI takes in `type: "http"`: those registered at
 * https://www.iana.org/assignments/http-authschemes, in lower case.
 */
const HTTP_SCHEMES = new Set([
	"basic",
	"bearer",
	"concealed",
	"digest",
	"dpop",
	"gnap",
	"hoba",
	"mutual",
	"negotiate",
	"oauth",
	"privatetoken",
	"scram-sha-1",
	"scram-sha-256",
	"vapid",
]);

/** The registered scheme a 401 names, without its parameters: `Bearer realm="x"` is `bearer`. */
function httpScheme(challenge = ""): string | undefined {
	const [name] = challenge.trim().toLowerCase().split(/[\s,]/);
	return HTTP_SCHEMES.has(name) ? name : undefined;
}

/** What the document calls a scheme: `bearerAuth`. */
const schemeName = (scheme: string): string => `${scheme}Auth`;

/** Whether this command gives a scheme that name. Any other was written by hand. */
export const isOwnScheme = (name: string): boolean =>
	name.endsWith("Auth") && HTTP_SCHEMES.has(name.slice(0, -"Auth".length));

const problemFields: Json = {
	type: { type: "string", format: "uri-reference" },
	title: { type: "string" },
	status: { type: "integer" },
	detail: { type: "string" },
	instance: { type: "string" },
	errorCode: { type: "string" },
};
const problemRequired = ["type", "title", "status"];

function problemSchemas(): Record<string, Json> {
	return {
		Problem: {
			type: "object",
			description: "An error, as RFC 9457 writes it.",
			properties: problemFields,
			required: problemRequired,
		},
		ValidationProblem: {
			type: "object",
			description: "What each part of the request got wrong.",
			properties: {
				...problemFields,
				errors: {
					type: "array",
					items: {
						type: "object",
						properties: {
							in: { type: "string", enum: [...PARTS] },
							field: { type: "string" },
							message: { type: "string" },
							code: { type: "string" },
						},
						required: ["in", "field", "message"],
					},
				},
			},
			required: problemRequired,
		},
	};
}

const answer = (description: string, schema: string, headers?: Json): Json => ({
	description,
	...(headers && { headers }),
	content: {
		"application/problem+json": {
			schema: { $ref: `#/components/schemas/${schema}` },
		},
	},
});

const RESPONSES: Record<string, Json> = {
	BadRequest: answer("The request is not valid.", "ValidationProblem"),
	Forbidden: answer("The caller may not do this.", "Problem"),
	Unauthorized: answer(
		"The route needs an authenticated caller.",
		"Problem",
		{
			"WWW-Authenticate": {
				description: "The scheme to authenticate with.",
				required: true,
				schema: { type: "string" },
			},
		},
	),
	PayloadTooLarge: answer(
		"The body is larger than this route accepts.",
		"Problem",
	),
};

/** One parameter of a path: its name here, and in the application. */
interface PathParam {
	name: string;
	source: string;
	rest: boolean;
}

/**
 * micro's pattern as OpenAPI writes it: `:name` and `*rest` become `{name}`
 * and `{rest}`. A name used twice is told apart: the last keeps it, since
 * its value is the one the handler gets.
 */
export function toTemplate(path: string): {
	template: string;
	params: Array<PathParam>;
} {
	const params: Array<PathParam> = [];
	const template = path
		.replace(/[{}]/g, encodeURIComponent)
		.replace(
			/(^|\/)\*([A-Za-z_$][\w$]*)$|:([A-Za-z_$][\w$]*)/g,
			(_, slash: string | undefined, rest?: string, name?: string) => {
				params.push({
					name: "",
					source: (rest ?? name)!,
					rest: rest !== undefined,
				});
				return `${slash ?? ""}{${params.length - 1}}`;
			},
		);
	params.forEach((param, index) => {
		const later = params
			.slice(index + 1)
			.filter((other) => other.source === param.source).length;
		param.name = later ? `${param.source}_${later}` : param.source;
	});
	return { template, params };
}

const written = (template: string, params: Array<PathParam>): string =>
	template.replace(
		/\{(\d+)\}/g,
		(_, index) => `{${params[Number(index)].name}}`,
	);

/** A parameter, its description lifted out of the schema where tools show it. */
function parameter(
	where: string,
	name: string,
	required: boolean,
	{ description, ...schema }: Json,
	note?: string,
): Json {
	const text = [description, note].filter(Boolean).join(" ");
	return {
		name,
		in: where,
		...(text && { description: text }),
		...(required && { required }),
		schema,
	};
}

/** `UserController` and `defineController(/users)` as a name in the document. */
function controllerName(route: Route): string {
	return identifier(route.controller.replace(/^defineController(?=\()/, ""));
}

/** An id for each route: `UserController_get`, longer where two share it. */
function operationIds(routes: Array<Route>): Map<Route, string> {
	const short = (route: Route): string =>
		`${controllerName(route)}_${identifier(route.handler)}`;
	const uses = new Map<string, number>();
	for (const route of routes)
		uses.set(short(route), (uses.get(short(route)) ?? 0) + 1);
	const taken = new Set<string>();
	const ids = new Map<Route, string>();
	for (const route of routes) {
		// Every route that shares a name gets the longer one, so adding a
		// route never moves an id to another.
		const wanted =
			uses.get(short(route)) === 1
				? short(route)
				: `${short(route)}_${route.method.toLowerCase()}_${identifier(route.path)}`;
		let id = wanted;
		for (let n = 2; taken.has(id); n++) id = `${wanted}_${n}`;
		taken.add(id);
		ids.set(route, id);
	}
	return ids;
}

/** Whether a field holds a file, or a list of them, as `z.file()` describes it. */
function isFile(field: unknown, components: Components, depth = 0): boolean {
	if (!isObject(field) || depth > 8) return false;
	const at = components.resolve(field);
	// Several media types, or a file that may be null, are an `anyOf`.
	const choices = [at.anyOf, at.oneOf].flat();
	return (
		at.format === "binary" ||
		[...choices, at.type === "array" && at.items].some((item) =>
			isFile(item, components, depth + 1),
		)
	);
}

/** Whether a body has a file among its fields. JSON cannot carry one: a form does. */
function hasFile(body: unknown, components: Components, depth = 0): boolean {
	if (!isObject(body) || depth > 8) return false;
	const at = components.resolve(body);
	return (
		(isObject(at.properties) &&
			Object.values(at.properties).some((field) =>
				isFile(field, components),
			)) ||
		[at.allOf, at.anyOf, at.oneOf]
			.flat()
			.some((member) => hasFile(member, components, depth + 1))
	);
}

/**
 * Whether core reads the route's body: always but for a GET with no `body`
 * schema. Malformed JSON is then answered with 400, schema or not.
 */
const readsBody = ({ method, validates }: Route): boolean =>
	method !== "GET" || validates.includes("body");

/**
 * Whether a limit holds for the body, and one over it gets 413. It is 1 MiB
 * where nobody sets one. Only `createApp(..., { maxBodySize: 0 })` lifts it,
 * for the routes that set none of their own.
 */
const hasLimit = (app: DescribedApp, route: Route): boolean =>
	route.maxBodySize !== undefined || app.maxBodySize !== 0;

function operation(
	app: DescribedApp,
	route: Route,
	id: string,
	params: Array<PathParam>,
	components: Components,
): Json {
	const incomplete: Record<string, string> = {};
	const parameters: Array<Json> = [];
	const schemas: Partial<Record<Part, Json>> = {};
	for (const part of PARTS) {
		const schema = route.schemas?.[part];
		if (schema) schemas[part] = components.add(schema, `${id}_${part}`);
	}
	/** A part's fields. What marks the part as a whole moves to the operation. */
	const split = (part: Part): ReturnType<typeof fieldsOf> => {
		const schema = schemas[part];
		if (!schema) return undefined;
		const reason = components.resolve(schema)["x-incomplete"];
		if (typeof reason === "string") incomplete[part] = reason;
		const fields = fieldsOf(schema, components);
		if (!fields && !reason)
			incomplete[part] = "Its fields cannot be listed one by one.";
		return fields;
	};

	const inPath = split("params");
	for (const { name, source, rest } of params)
		parameters.push(
			parameter(
				"path",
				name,
				true,
				(name === source && inPath?.properties[source]) || {
					type: "string",
				},
				rest ? "The rest of the path, slashes included." : undefined,
			),
		);
	const inQuery = split("query");
	for (const [name, schema] of Object.entries(inQuery?.properties ?? {}))
		parameters.push(
			parameter("query", name, inQuery!.required.has(name), schema),
		);
	const inHeaders = split("headers");
	for (const [name, schema] of Object.entries(inHeaders?.properties ?? {}))
		if (!NOT_PARAMETERS.has(name.toLowerCase()))
			parameters.push(
				parameter(
					"header",
					name,
					inHeaders!.required.has(name),
					schema,
				),
			);

	const guarded = route.guards.length > 0;
	const scheme = httpScheme(app.scheme);
	const { status } = route;
	const empty = status === 204 || status === 205 || status === 304;
	return {
		operationId: id,
		tags: [controllerName(route).replace(/(?<=.)Controller$/, "")],
		...(parameters.length > 0 && { parameters }),
		...(schemas.body && {
			requestBody: {
				...(!route.schemas?.body?.["x-optional"] && { required: true }),
				content: {
					[hasFile(schemas.body, components)
						? "multipart/form-data"
						: "application/json"]: { schema: schemas.body },
				},
			},
		}),
		responses: {
			[status]: {
				description: empty
					? "Done. The response has no body."
					: "Done. The application does not declare the body.",
			},
			// A route that declares no status is described with 200, and
			// answers 204 when its handler returns nothing.
			...(status === 200 && {
				204: { description: "Done. The handler returned nothing." },
			}),
			...((route.validates.length > 0 || readsBody(route)) && {
				400: { $ref: "#/components/responses/BadRequest" },
			}),
			...(guarded && {
				401: { $ref: "#/components/responses/Unauthorized" },
				403: { $ref: "#/components/responses/Forbidden" },
			}),
			...(readsBody(route) &&
				hasLimit(app, route) && {
					413: { $ref: "#/components/responses/PayloadTooLarge" },
				}),
		},
		// `[]` is OpenAPI's word for "open to anyone". A scheme that is not
		// registered, as a session cookie's, is left out: one made up here
		// would send clients the wrong way. `x-guarded` is there for both.
		...(guarded
			? {
					"x-guarded": true,
					...(scheme && { security: [{ [schemeName(scheme)]: [] }] }),
				}
			: { security: [] }),
		...(Object.keys(incomplete).length > 0 && {
			"x-incomplete": incomplete,
		}),
	};
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Build the document. The same application gives the same bytes: paths are
 * in order, whatever the order of the modules.
 */
export function buildV5Document(app: DescribedApp, info: OpenApiInfo): Json {
	const routes = [...app.routes].sort(
		(a, b) =>
			compare(a.path, b.path) ||
			METHODS.indexOf(a.method) - METHODS.indexOf(b.method),
	);
	const ids = operationIds(routes);
	const components = new Components(problemSchemas());
	const paths: Record<string, Json> = {};
	// By the path without its names: OpenAPI takes `/users/{id}` and
	// `/users/{userId}` for one path, so the first's names stand for both.
	const known = new Map<string, Array<PathParam>>();
	for (const route of routes) {
		const { template, params } = toTemplate(route.path);
		const names = known.get(template) ?? params;
		known.set(template, names);
		const path = written(template, names);
		const item = (paths[path] ??= {});
		const method = route.method.toLowerCase();
		if (item[method]) {
			// `/files/:id` and `/files/*rest`: two routes to micro.
			item["x-incomplete"] =
				`${item["x-incomplete"] ? `${String(item["x-incomplete"])} ` : ""}${route.method} ${route.path} is not shown: OpenAPI cannot tell its path from this one.`;
			continue;
		}
		const built = operation(
			app,
			route,
			ids.get(route)!,
			params,
			components,
		);
		params.forEach((param, index) => {
			(built.parameters as Array<Json>)[index].name = names[index].name;
		});
		item[method] = built;
	}
	const text = JSON.stringify(paths);
	const responses = Object.fromEntries(
		Object.entries(RESPONSES).filter(([name]) =>
			text.includes(`"#/components/responses/${name}"`),
		),
	);
	const schemas = components.usedBy([paths, responses]);
	const scheme =
		routes.some(({ guards }) => guards.length > 0) &&
		httpScheme(app.scheme);
	return {
		openapi: "3.1.0",
		info: { title: info.title, version: info.version },
		paths,
		...(Object.keys(schemas).length > 0 && {
			components: {
				schemas,
				...(Object.keys(responses).length > 0 && { responses }),
				...(scheme && {
					securitySchemes: {
						[schemeName(scheme)]: { type: "http", scheme },
					},
				}),
			},
		}),
	};
}

/** Every mark of something missing, and where: for the person who runs the command. */
export function listIncomplete(document: Json): Array<string> {
	const lines: Array<string> = [];
	const visit = (value: unknown, at: string): void => {
		if (Array.isArray(value)) {
			value.forEach((item) =>
				visit(
					item,
					isObject(item) && typeof item.name === "string"
						? `${at} ${String(item.in)}.${item.name}`
						: at,
				),
			);
			return;
		}
		if (!isObject(value)) return;
		for (const [key, item] of Object.entries(value)) {
			if (key === "x-incomplete") {
				if (typeof item === "string") lines.push(`${at}: ${item}`);
				else if (isObject(item))
					for (const [part, reason] of Object.entries(item))
						lines.push(`${at} ${part}: ${String(reason)}`);
			} else if (key === "properties" && isObject(item)) {
				for (const [name, field] of Object.entries(item))
					visit(field, `${at}.${name}`);
			} else visit(item, at);
		}
	};
	for (const [path, item] of Object.entries(document.paths as Json))
		for (const [key, value] of Object.entries(item as Json))
			if (key === "x-incomplete") lines.push(`${path}: ${String(value)}`);
			else {
				const { requestBody, ...rest } = value as Json;
				visit(rest, `${key.toUpperCase()} ${path}`);
				visit(requestBody, `${key.toUpperCase()} ${path} body`);
			}
	const { schemas = {} } = (document.components ?? {}) as {
		schemas?: Json;
	};
	for (const [name, schema] of Object.entries(schemas)) visit(schema, name);
	return lines;
}
