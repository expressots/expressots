/**
 * The wiring mistakes of a v5 application that `createApp()` lets pass. They
 * show at a request: as a 404, an `undefined` or a status nobody can send. Core
 * does not look for them, since every Worker would carry the check.
 *
 * Plain Node only, as `v5-loader.ts`, which runs it: what needs the source
 * files asks `source()`, and says nothing where they cannot be read.
 */

import {
	listenerMistakes,
	lifecycleMistakes,
	stateMistakes,
} from "./v5-classes";
import { abstractMistake, givesPromise, uncalledMistake } from "./v5-made";
import {
	chainOf,
	nameOf,
	partsOf,
	placeOf,
	sourceOf,
	type AnyClass,
	type Module,
	type Parts,
	type Place,
} from "./v5-parts";
import { handlerMistakes, pathMistakes } from "./v5-routes";
import type { ProjectSource, SourceClass } from "./v5-source";

/** A mistake as `check` reports it, and whether the application can work. */
export interface Mistake {
	level: "error" | "warning";
	code?: string;
	summary: string;
	/** `src/users/user.module.ts:4`, where it is known. */
	file?: string;
	why: string;
	fix: string;
}

/** A mistake as a FrameworkError prints itself, one detail a line. */
export function describeMistake(mistake: Mistake): string {
	const { summary, file, why, fix, code } = mistake;
	return [
		summary,
		...(file ? [`  Requested by: ${file}`] : []),
		`  Why: ${why}`,
		`  Fix: ${fix}`,
		...(code ? [`  Code: ${code}`] : []),
	].join("\n");
}

/**
 * The error `check` reports for some mistakes: the first one as its fields,
 * and all of them in its message.
 */
export function failureOf([first, ...rest]: ReadonlyArray<Mistake>): {
	name: string;
	summary: string;
	message: string;
	code?: string;
	requestedBy?: string;
	why: string;
	fix: string;
} {
	return {
		name: first.code ? "FrameworkError" : "CheckError",
		summary: first.summary,
		message: [first, ...rest].map(describeMistake).join("\n\n"),
		...(first.code && { code: first.code }),
		...(first.file && { requestedBy: first.file }),
		why: first.why,
		fix: first.fix,
	};
}

/** The keys that say how a provider is made. */
export const WAYS = ["useClass", "useValue", "useFactory"] as const;
const KEYS = ["token", "scope", ...WAYS] as ReadonlyArray<string>;

const list = (names: ReadonlyArray<string>): string =>
	names.map((name) => `"${name}"`).join(", ");

/** The key someone meant: `useClas` is `useClass`. */
export function meantKey(
	key: string,
	known: ReadonlyArray<string>,
): string | undefined {
	const plain = key.toLowerCase();
	const near = known.filter((one) => {
		const other = one.toLowerCase();
		let same = 0;
		while (same < plain.length && plain[same] === other[same]) same++;
		let last = 0;
		while (
			last < Math.min(plain.length, other.length) - same &&
			plain.at(-1 - last) === other.at(-1 - last)
		)
			last++;
		// One or two letters differ, in one place.
		return Math.max(plain.length, other.length) - same - last <= 2;
	});
	return near.length === 1 ? near[0] : undefined;
}

/** EXP1016 for a provider that does not say how it is made. */
export function noWay(
	token: string,
	module: string,
	keys: ReadonlyArray<string>,
	file?: string,
): Mistake {
	const meant = keys
		.map((key) => [key, meantKey(key, WAYS)] as const)
		.find(([, way]) => way);
	return {
		level: "error",
		code: "EXP1016",
		summary: `${module} provides ${token} without a class, a value or a factory.`,
		file,
		why: meant
			? `"${meant[0]}" is no key of a provider, so nothing says what inject(${token}) gives.`
			: keys.length > 0
				? `${list(keys)} ${keys.length === 1 ? "does" : "do"} not say what inject(${token}) gives.`
				: `Only its token is given, so nothing says what inject(${token}) gives.`,
		fix: meant
			? `Write { provide: ${token}, ${meant[1]}: ... } in place of "${meant[0]}".`
			: `Write { provide: ${token}, useClass: ... }, or useValue or useFactory: () => ... .`,
	};
}

/** EXP1002 for a class whose constructor asks for something. */
export function withParameters(
	name: string,
	found: SourceClass,
	/** Where the parameters are, when the class inherits them. */
	inherited = found.name !== name,
): Mistake {
	const params = found.params ?? [];
	const one = params[0];
	const lines = params.map(
		({ name: param, type }) =>
			`private readonly ${/^\w+$/.test(param) ? param : "it"} = inject(${type ?? "TOKEN"});`,
	);
	return {
		level: "error",
		code: "EXP1002",
		summary: `The constructor of ${name}${inherited ? `, which ${found.name} has,` : ""} asks for ${params.map((each) => each.name).join(", ")}, and gets undefined.`,
		file: found.at,
		why: "v5 creates a class with no arguments: dependencies come from inject().",
		fix: `Remove the parameter${params.length === 1 ? ` "${one.text}"` : "s"}, and write in the class: ${lines.join(" ")}`,
	};
}

/** What a class's constructor, its own or an inherited one, asks for. */
function parametersOf(
	cls: AnyClass,
	source: () => ProjectSource | undefined,
): Mistake | undefined {
	const chain = chainOf(cls);
	// Nearly every class ends here, and no source file is read.
	if (chain.every((one) => one.length === 0)) return undefined;
	const files = source();
	if (!files) return undefined;
	for (const each of chain) {
		const found = sourceOf(files, each, (one) => one.params?.length);
		// Of a package: compiled code does not say what is optional.
		if (!found) return undefined;
		if (found.params)
			return found.params.length > 0
				? withParameters(
						cls.name.replace(/^_/, ""),
						found,
						each !== cls,
					)
				: undefined;
	}
	return undefined;
}

/** Whether something is a promise, or any object to await. */
const isThenable = (value: unknown): boolean =>
	typeof (value as { then?: unknown } | null | undefined)?.then ===
	"function";

/** EXP1016 for a listed class that has routes, or inherits them, and no `@controller()`. */
function routesOf(
	cls: AnyClass,
	module: string,
	bases: ReadonlySet<unknown>,
	source: () => ProjectSource | undefined,
): Mistake | undefined {
	const files = source();
	if (!files) return undefined;
	for (const each of chainOf(cls)) {
		// Its routes answer.
		if (bases.has(each)) return undefined;
		const written = sourceOf(
			files,
			each,
			(one) => one.hasRoutes && !one.hasController,
			// Other files are not parsed.
			/@expressots\/core[^]*\b(GET|POST|PUT|PATCH|DELETE)\b/,
		);
		if (!written?.hasRoutes || written.hasController) continue;
		const listed =
			each === cls ? written : sourceOf(files, cls, () => true);
		const name = listed?.name ?? cls.name.replace(/^_/, "");
		return {
			level: "error",
			code: "EXP1016",
			summary: `${name} has ${each === cls ? "routes" : `the routes of ${written.name}`} and no @controller(), so they answer 404.`,
			file: (listed ?? written).at,
			why: `${module} lists it, and without @controller() a class is a provider.`,
			fix: `Write @controller("/path") above "class ${name}"${
				each === cls || recordsRoutes(each)
					? ""
					: `, and move the routes of ${written.name} into it: with "experimentalDecorators" a route is not inherited`
			}.`,
		};
	}
	return undefined;
}

/** Whether the routes of a class are in its metadata: standard decorators. */
const recordsRoutes = (cls: AnyClass): boolean => {
	const key = (Symbol as { metadata?: symbol }).metadata;
	const metadata =
		key && (cls as unknown as Record<symbol, object | undefined>)[key];
	return Boolean(
		metadata && Symbol.for("expressots.next.routes") in metadata,
	);
};

/** The mistakes in what a module lists as providers. */
function providerMistakes(
	module: Module,
	parts: Parts,
	bases: ReadonlySet<unknown>,
	source: () => ProjectSource | undefined,
): Array<Mistake> {
	const file = placeOf(module.source);
	return module.providers.flatMap((provider): Array<Mistake> => {
		const token = nameOf(provider.token);
		const { useClass: cls, useFactory: factory } = provider;
		const keys = Object.keys(provider).filter((key) => !KEYS.includes(key));
		const found: Array<Mistake> = [];
		if (!WAYS.some((key) => key in provider))
			return [noWay(token, module.name, keys, file)];
		for (const key of keys) {
			const meant = meantKey(key, ["scope", ...WAYS]);
			found.push({
				level: "warning",
				code: "EXP1016",
				summary: `${module.name} provides ${token} with "${key}", which does nothing.`,
				file,
				why: `The keys of a provider are provide, ${WAYS.join(", ")} and scope.`,
				fix: meant
					? `Write "${meant}" in place of "${key}".`
					: key === "inject"
						? `Call inject() in the factory: { provide: ${token}, useFactory: () => create(inject(TOKEN)) }.`
						: `Remove "${key}".`,
			});
		}
		if (
			"useFactory" in provider &&
			typeof factory === "function" &&
			// One that ran says what it gives; of the others an async one does.
			(parts.container.singletons.has(provider.token)
				? parts.container.records.get(provider.token) === provider &&
					isThenable(parts.container.singletons.get(provider.token))
				: givesPromise(factory, source))
		)
			found.push({
				level: "warning",
				code: "EXP1016",
				summary: `The factory of ${token} in ${module.name} gives a promise, and so does inject(${token}).`,
				file,
				why: "createApp() waits for nothing. A method called on the promise fails, and one that rejects can end the process.",
				fix: `Provide a class that connects in "async bootstrap(): Promise<void> { ... }", which the start waits for. Or type the token as token<Promise<...>>("${token}") and await it where it is used.`,
			});
		if (cls && cls === (provider.token as unknown) && !bases.has(cls)) {
			const missing = routesOf(cls, module.name, bases, source);
			if (missing) found.push(missing);
		}
		return found;
	});
}

/** The routes with a status that no response can have. */
export function statusMistakes(
	routes: ReadonlyArray<{
		method: string;
		path: string;
		controller: string;
		handler?: string;
		status?: unknown;
		source?: Place | { file: string };
	}>,
): Array<Mistake> {
	return routes
		.filter(({ status = 200 }) => {
			const code = Number(status);
			return !(Number.isInteger(code) && code >= 200 && code <= 599);
		})
		.map(({ method, path, controller, handler, status, source }) => ({
			level: "error" as const,
			code: "EXP4006",
			summary: `${method} ${path} (${controller}${handler ? `.${handler}` : ""}) has the status ${String(status)}, which no response can have.`,
			file:
				source && "line" in source
					? placeOf(source)
					: source && source.file,
			why: "A status is a whole number from 200 to 599.",
			fix: `Write the one it answers with: @${method}("...", { status: ${method === "POST" ? 201 : 200} }).`,
		}));
}

/**
 * The mistakes in an application that `createApp()` made.
 *
 * @param app - What `createApp()` returned. One of a core that keeps its parts
 *   elsewhere is not looked at.
 * @param source - The project's files, or `undefined` where they cannot be read.
 * @param listeners - Of `describe()`: a class with one is there for its events.
 */
export function wiringMistakes(
	app: object,
	source: () => ProjectSource | undefined,
	listeners: ReadonlyArray<{ listener: string }> = [],
): Array<Mistake> {
	const parts = partsOf(app);
	if (!parts) return [];

	const modules = new Set<Module>();
	const visit = (module: Module): void => {
		if (modules.has(module)) return;
		modules.add(module);
		module.imports.forEach(visit);
	};
	[parts.root].flat().forEach((module) => visit(module as Module));

	const controllers = new Set(
		[...modules].flatMap((module) => module.controllers),
	);
	// Its routes answer through the controller that extends it.
	const bases = new Set(
		[...controllers].flatMap(({ provider: { useClass } }) =>
			useClass ? chainOf(useClass) : [],
		),
	);
	const classes = new Set(
		[...parts.container.records.values()].flatMap(
			({ useClass }) => useClass ?? [],
		),
	);
	return [
		...[...modules].flatMap((module) =>
			providerMistakes(module, parts, bases, source),
		),
		...[...classes].flatMap(
			(cls) =>
				parametersOf(cls, source) ?? uncalledMistake(cls, source) ?? [],
		),
		...[...parts.container.records.values()].flatMap(
			(provider) =>
				abstractMistake(
					provider,
					[...controllers].some(
						({ provider: { useClass } }) =>
							useClass === provider.useClass,
					),
					source,
				) ?? [],
		),
		...pathMistakes(controllers, parts.options?.prefix),
		...handlerMistakes(controllers, source, parts.options?.prefix),
		...stateMistakes(controllers, parts, source),
		...listenerMistakes(modules, listeners, source),
		...lifecycleMistakes(parts, source),
		...[...controllers]
			.filter(
				({ name, routes }) =>
					routes.length === 0 &&
					!listeners.some(({ listener }) => listener === name),
			)
			.map(({ name, source: at }): Mistake => ({
				level: "warning",
				code: "EXP1016",
				summary: `${name} is a controller without a route, so it answers nothing.`,
				file: placeOf(at),
				why: "No method of it has @GET(), @POST(), @PUT(), @PATCH() or @DELETE().",
				fix: `Write @GET("/") above a method of ${name}, or take it out of its module.`,
			})),
	];
}
