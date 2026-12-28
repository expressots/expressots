/**
 * The routes of a v5 application that no request can use: a path and a schema
 * that do not fit, and a handler that cannot be called. Read from the route
 * records, so no source file is parsed but for a static handler.
 */

import type { Mistake } from "./v5-mistakes";
import {
	chainOf,
	placeOf,
	type AnyClass,
	type Controller,
	type Route,
	type Schema,
} from "./v5-parts";
import type { ProjectSource } from "./v5-source";

/** As the router of @expressots/micro reads them. */
const PARAM = /:([A-Za-z_$][\w$]*)/g;
const REST = /\/\*([A-Za-z_$][\w$]*)\/?$/;
/** `{id}`, where `:id` can stand in its place. */
const BRACES = /\{([A-Za-z_$][\w$]*)\}(?![\w$])/g;

const join = (...parts: Array<string>): string =>
	`/${parts.join("/")}`.replace(/\/+/g, "/").replace(/(?!^)\/$/, "");
const quoted = (names: ReadonlyArray<string>): string =>
	names.map((name) => `"${name}"`).join(", ");

/** The names a path gives, a repeated one each time. */
function namesIn(path: string): Array<string> {
	const rest = REST.exec(path);
	return [
		...[...path.matchAll(PARAM)].map(([, name]) => name),
		...(rest ? [rest[1]] : []),
	];
}

/** A path with the last parameter of a name called something else. */
function renamed(path: string, from: string, to: string): string {
	const at = Math.max(
		...[...path.matchAll(PARAM)]
			.filter(([, name]) => name === from)
			.map(({ index }) => index ?? -1),
		REST.exec(path)?.[1] === from ? path.lastIndexOf("*") : -1,
	);
	return at < 0
		? path
		: `${path.slice(0, at + 1)}${to}${path.slice(at + 1 + from.length)}`;
}

/** The route as its file has it, with another path. */
const routeCode = (
	{ provider }: Controller,
	{ method, options }: Route,
	path: string,
): string => {
	const more = Object.keys(options).length > 0 ? ", { ... }" : "";
	return provider.useClass
		? `@${method}("${path}"${more})`
		: `route.${method}("${path}", ...)`;
};
const prefixCode = ({ provider }: Controller, prefix: string): string =>
	provider.useClass
		? `@controller("${prefix}")`
		: `defineController("${prefix}", ...)`;

/** The keys a schema asks for, and those it knows if it refuses all others. */
function keysOf(
	schema: Schema,
): { required: Array<string>; known: Array<string>; strict: boolean } | void {
	try {
		const json = schema["~standard"].jsonSchema?.input({
			target: "draft-2020-12",
			// zod's and arktype's, for what JSON Schema cannot say.
			libraryOptions: {
				unrepresentable: "any",
				fallback: ({ base }: { base: unknown }) => base,
			},
		});
		const fields = json?.properties as Record<string, object> | undefined;
		if (!json || !fields) return;
		return {
			// `{}` takes everything, and may take nothing too.
			required: ((json.required ?? []) as Array<string>).filter(
				(key) => Object.keys(fields[key] ?? {}).length > 0,
			),
			known: Object.keys(fields),
			strict: json.additionalProperties === false,
		};
	} catch {
		// A schema that cannot be described is not judged.
	}
}

/** Whether a schema is sure to refuse a part that is not there. */
function refusesNothing(schema: Schema): boolean {
	try {
		const result = schema["~standard"].validate(undefined) as
			(Partial<Promise<unknown>> & { issues?: unknown }) | undefined;
		if (typeof result?.then === "function") {
			result.then(undefined, () => {});
			return false;
		}
		return Boolean(result?.issues);
	} catch {
		return false;
	}
}

/** A name for the second `:id`: of `/users/:id/posts/:id`, `postId`. */
function anotherName(path: string, name: string, taken: Set<string>): string {
	const before = path.slice(0, path.lastIndexOf(`:${name}`));
	const [, word = ""] = /([A-Za-z]+)\/$/.exec(before) ?? [];
	const one = word.replace(/ies$/, "y").replace(/([^s])s$/, "$1");
	const better = `${one}${name[0].toUpperCase()}${name.slice(1)}`;
	return one && !taken.has(better) ? better : `${name}2`;
}

/** Paths that answer nobody, or lose what is in them. */
export function pathMistakes(
	controllers: Iterable<Controller>,
	appPrefix = "",
): Array<Mistake> {
	const found: Array<Mistake> = [];
	for (const entry of controllers) {
		const { prefix, routes, name, source } = entry;
		const file = placeOf(source);
		const add = (
			level: Mistake["level"],
			summary: string,
			why: string,
			fix: string,
		): void => {
			found.push({ level, code: "EXP4006", summary, file, why, fix });
		};
		const inBraces = (path: string): boolean => path.search(BRACES) >= 0;
		const colons = (path: string): string => path.replace(BRACES, ":$1");

		if (inBraces(prefix) && routes.length > 0)
			add(
				"error",
				`The routes of ${name} answer 404: its path "${prefix}" has a parameter in braces.`,
				"Braces are text of the address. A parameter starts with a colon.",
				`Write ${prefixCode(entry, colons(prefix))} in place of "${prefix}".`,
			);

		// Two of the prefix alone are one mistake, not one for each route.
		let isPrefixSaid = false;
		for (const route of routes) {
			const { method, path, options } = route;
			const whole = join(appPrefix, prefix, path);
			const owner = `${method} ${whole} (${name}.${route.name})`;
			if (inBraces(path))
				add(
					"error",
					`${owner} answers 404: its path has a parameter in braces.`,
					"Braces are text of the address. A parameter starts with a colon.",
					`Write ${routeCode(entry, route, colons(path))} in place of "${path}".`,
				);

			const names = namesIn(colons(whole));
			const twice = names.find((one, at) => names.indexOf(one) !== at);
			if (twice) {
				const inPath = namesIn(path).includes(twice);
				const other = anotherName(whole, twice, new Set(names));
				if (inPath || !isPrefixSaid)
					add(
						"warning",
						`${owner} has ":${twice}" twice in its path, so the first value is lost.`,
						`params has one "${twice}", and the last one in the path sets it.`,
						inPath
							? `Write ${routeCode(entry, route, renamed(path, twice, other))} in place of "${path}".`
							: `Write ${prefixCode(entry, renamed(prefix, twice, other))} in place of "${prefix}".`,
					);
				isPrefixSaid ||= !inPath;
			}

			const keys = options.params && keysOf(options.params);
			if (keys) {
				const missing = keys.required.filter(
					(key) => !names.includes(key),
				);
				const extra = [...new Set(names)].filter(
					(key) => !keys.known.includes(key),
				);
				const has =
					names.length > 0
						? `The path has ${quoted([...new Set(names)])}`
						: "The path has no parameter";
				if (missing.length > 0) {
					// Each name the schema does not know is one it meant;
					// what is left has no place in the path yet.
					let [newPrefix, newPath] = [prefix, path];
					const left = missing.filter((key, at) => {
						const from = extra[at];
						if (from && namesIn(newPath).includes(from))
							newPath = renamed(newPath, from, key);
						else if (from && namesIn(newPrefix).includes(from))
							newPrefix = renamed(newPrefix, from, key);
						else return true;
						return false;
					});
					if (left.length > 0) {
						const rest = REST.exec(newPath)?.[0] ?? "";
						newPath = join(
							newPath.slice(0, newPath.length - rest.length),
							...left.map((key) => `:${key}`),
							rest,
						);
					}
					const code = [
						...(newPrefix === prefix
							? []
							: [prefixCode(entry, newPrefix)]),
						...(newPath === path
							? []
							: [routeCode(entry, route, newPath)]),
					].join(" and ");
					add(
						"error",
						`${owner} answers every request with 400: its params schema asks for ${quoted(missing)}, which the path does not have.`,
						`${has}, and params holds what the path has.`,
						left.length > 0
							? `Write ${code}. Or, for what comes after the "?", name the schema "query" in place of "params".`
							: `Write ${code}, or name the field ${quoted(extra.slice(0, missing.length))} in the schema.`,
					);
				} else if (keys.strict && extra.length > 0)
					add(
						"error",
						`${owner} answers every request with 400: its params schema refuses ${quoted(extra)}, which the path has.`,
						"The schema takes no other fields than its own.",
						`Add ${quoted(extra)} to the schema.`,
					);
			}

			if (
				method === "GET" &&
				options.body &&
				refusesNothing(options.body)
			)
				add(
					"error",
					`${owner} answers every request with 400: it has a body schema, and a GET request has no body.`,
					"The schema is given undefined, and refuses it.",
					`Name the schema "query" in place of "body", for what comes after the "?". Or write ${routeCode(entry, { ...route, method: "POST" }, path)}.`,
				);
		}
	}
	return found;
}

/** How a class has a member: on its instances, or not in a way to call it. */
function whyNot(cls: AnyClass, name: string): [string, string] | undefined {
	for (const { prototype } of chainOf(cls)) {
		const own = Object.getOwnPropertyDescriptor(prototype ?? {}, name);
		if (own?.get)
			return [
				`"${name}" is a getter, and a handler is a method.`,
				`Write "${name}()" in place of "get ${name}()".`,
			];
		if (own) return undefined;
	}
	if (name.startsWith("#"))
		return [
			`"${name}" is private, and only code inside the class can call it.`,
			`Write "${name.slice(1)}()" in place of "${name}()".`,
		];
	if (name.startsWith("Symbol("))
		return [
			"The handler has a symbol for its name, and is looked up by a text.",
			'Give the method a plain name, such as "list()".',
		];
	// Otherwise a field, which holds a function: that one can be called.
	return chainOf(cls).some(
		(one) =>
			typeof Object.getOwnPropertyDescriptor(one, name)?.value ===
			"function",
	)
		? isStatic(name)
		: undefined;
}

const isStatic = (name: string): [string, string] => [
	`"${name}" is static, and a handler is called on the controller's instance.`,
	`Write "${name}()" in place of "static ${name}()".`,
];

/** Handlers that no request can call. */
export function handlerMistakes(
	controllers: Iterable<Controller>,
	source: () => ProjectSource | undefined,
	appPrefix = "",
): Array<Mistake> {
	return [...controllers].flatMap((entry): Array<Mistake> => {
		const { provider, routes, name, prefix, source: at } = entry;
		const cls = provider.useClass;
		if (!cls) return [];
		const file = placeOf(at);
		const found = routes.flatMap((route): Array<Mistake> => {
			const reason = whyNot(cls, route.name);
			return reason
				? [
						{
							level: "error",
							code: "EXP1016",
							summary: `${route.method} ${join(appPrefix, prefix, route.path)} (${name}.${route.name}) answers every request with 500: its handler cannot be called.`,
							file,
							why: reason[0],
							fix: reason[1],
						},
					]
				: [];
		});
		// With `experimentalDecorators` the route of a static method is lost.
		// Few controllers have one, and only the source shows its decorator.
		const statics = Object.getOwnPropertyNames(cls).filter(
			(key) =>
				typeof Object.getOwnPropertyDescriptor(cls, key)?.value ===
					"function" && !routes.some((route) => route.name === key),
		);
		if (statics.length === 0 || !at) return found;
		const written = source()
			?.classes(name)
			.find((one) => one.at.startsWith(`${at.file}:`));
		return [
			...found,
			...(written?.members ?? [])
				.filter(
					(one) =>
						one.isStatic &&
						one.isRoute &&
						statics.includes(one.name),
				)
				.map((one): Mistake => {
					const [why, fix] = isStatic(one.name);
					return {
						level: "error",
						code: "EXP1016",
						summary: `The route of ${name}.${one.name} answers 404: its handler is static.`,
						file: one.at,
						why,
						fix,
					};
				}),
		];
	});
}
