/**
 * What the classes of a v5 application do that the framework never notices: a
 * listener no module lists, a controller that changes itself although it is
 * frozen, and a method with nearly the name of one the framework calls.
 */

import { meantKey, type Mistake } from "./v5-mistakes";
import {
	chainOf,
	placeOf,
	sourceOf,
	type AnyClass,
	type Controller,
	type Module,
	type Parts,
} from "./v5-parts";
import type { Change } from "./v5-members";
import type { ProjectSource, SourceClass } from "./v5-source";

type Source = () => ProjectSource | undefined;

/** esbuild calls a class that names itself `_Users`. */
const written = (name: string): string => name.replace(/^_/, "");
const and = (names: ReadonlyArray<string>): string =>
	names.length < 2
		? names.join("")
		: `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * The classes with `@onEvent()` that hear nothing, since no module lists them.
 *
 * @param listeners - Of `describe()`, which has the subscribed ones alone. One
 *   that is only injected is created, and still hears nothing.
 */
export function listenerMistakes(
	modules: Iterable<Module>,
	listeners: ReadonlyArray<{ listener: string }>,
	source: Source,
): Array<Mistake> {
	const listed = new Map<string, Set<unknown>>();
	for (const { listener } of listeners)
		listed.set(written(listener), new Set());
	for (const { providers, controllers } of modules)
		for (const { useClass } of [
			...providers,
			...controllers.map(({ provider }) => provider),
		])
			if (useClass) listed.get(written(useClass.name))?.add(useClass);

	const inSource = source()?.listeners(new Set(listed.keys())) ?? [];
	const names = [...new Set(inSource.map(({ name }) => name))];
	return names.flatMap((name): Array<Mistake> => {
		const same = inSource.filter((one) => one.name === name);
		const heard = listed.get(name);
		// Two of one name in the files, and one listed: which one is not known.
		const count = heard ? Math.max(heard.size, 1) : 0;
		if (same.length <= count) return [];
		const warn = (summary: string, at: string, it: string): Mistake => ({
			level: "warning",
			code: "EXP4002",
			summary,
			file: at,
			why: "createApp() subscribes the listeners that its modules list. This is a warning, since the project may hold another application that lists it.",
			fix: `Add ${it} to a createModule([...]), and that module to createApp([...]).`,
		});
		return count === 0
			? same.map(({ at, event }) =>
					warn(
						`${name} is in no module of this application, so it never hears ${event}.`,
						at,
						name,
					),
				)
			: [
					warn(
						`Of the ${same.length} classes ${name} (${same.map(({ at }) => at).join(", ")}) only ${count} ${count === 1 ? "is" : "are"} in a module of this application, so the rest never hear an event.`,
						same[0].at,
						"each",
					),
				];
	});
}

/** The value a path of names leads to, without running a getter. */
function valueAt(from: unknown, path: ReadonlyArray<string>): unknown {
	let at = from;
	for (const key of path) {
		if (typeof at !== "object" || at === null) return undefined;
		at = Object.getOwnPropertyDescriptor(at, key)?.value;
	}
	return at;
}

/** Whether a change of an instance throws, as what it changes is frozen. */
function isRefused(instance: object, { object, key, call }: Change): boolean {
	const target = valueAt(instance, object);
	if (typeof target !== "object" || target === null) return false;
	if (!Object.isFrozen(target)) return false;
	// A frozen list of one item or none has nothing to put in order.
	if (call)
		return (
			Array.isArray(target) &&
			(target.length > 1 ||
				!["sort", "reverse", "fill", "copyWithin"].includes(call))
		);
	// A setter runs as it does on any object.
	for (let at = target; key && at; at = Object.getPrototypeOf(at) as object) {
		const own = Object.getOwnPropertyDescriptor(at, key);
		if (own) return !own.set;
	}
	return true;
}

/** Files without one of these are not parsed. */
const CHANGES =
	/\bthis\b[^;{}]*?(?:[^=!<>]=(?![=>])|\+\+|--|<<=|>>=|\.\s*(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)\b)|(?:\+\+|--|\bdelete\s|\bObject\.assign\()\s*\(*this\b/;

/** The class of a controller, or a parent of it, as its file has it. */
function classOf(
	files: ProjectSource,
	cls: AnyClass,
	file?: string,
): SourceClass | undefined {
	const own = file
		? files
				.classes(written(cls.name), CHANGES)
				.find(({ at }) => at.startsWith(`${file}:`))
		: undefined;
	return (
		own ??
		(file
			? undefined
			: sourceOf(
					files,
					cls,
					(one) => one.members.some(({ changes }) => changes[0]),
					CHANGES,
				))
	);
}

/** Controllers that change themselves: made once and frozen, they cannot. */
export function stateMistakes(
	controllers: Iterable<Controller>,
	{ container }: Parts,
	source: Source,
): Array<Mistake> {
	return [...controllers].flatMap((entry): Array<Mistake> => {
		const { provider, name, source: place } = entry;
		const cls = provider.useClass;
		const instance = container.singletons.get(provider.token);
		// One made per request is its request's own.
		if (!cls || typeof instance !== "object" || !instance) return [];
		if (!Object.isFrozen(instance)) return [];
		const files = source();
		if (!files) return [];

		const seen = new Set<string>();
		const fields = new Map<string, string>();
		const found = chainOf(cls).flatMap((each, at) => {
			const one = classOf(
				files,
				each,
				at === 0 ? place?.file : undefined,
			);
			for (const [field, text] of one?.fields ?? [])
				if (!fields.has(field)) fields.set(field, text);
			return (one?.members ?? [])
				.filter(({ name: method, isOfConstructor }) => {
					const isFirst = !seen.has(method);
					seen.add(method);
					return isFirst && !isOfConstructor;
				})
				.flatMap(({ name: method, isRoute, changes }) =>
					changes
						.filter((change) => isRefused(instance, change))
						.map((change) => ({
							...change,
							method,
							isSure: isRoute || method === "bootstrap",
							field: change.object[0] ?? change.key,
						})),
				);
		});
		if (found.length === 0) return [];

		const isError = found.some(({ isSure }) => isSure);
		const where = [
			...new Set(
				found.map(({ method, text }) => `${text} in ${method}()`),
			),
		];
		const kept = [
			...new Set(found.flatMap(({ field }) => (field ? [field] : []))),
		];
		const base = written(cls.name).replace(/(.)Controller$/, "$1");
		const state = files.classes(`${base}State`).length
			? `${base}Kept`
			: `${base}State`;
		const own = "state" in instance ? "kept" : "state";
		const onlyFrozen = found.every(({ object }) => object.length > 0);
		return [
			{
				level: isError ? "error" : "warning",
				code: "EXP1010",
				summary: `${name} changes what every request shares, and ${found.some(({ method }) => method === "bootstrap") ? "the start" : "a request that does it"} fails: ${and(where)}.`,
				file: found[0].at,
				why: `${onlyFrozen ? "Object.freeze() keeps the field from changing" : "A controller is made once and frozen"}, so that no caller's data reaches the next. State belongs in a provider, and what is one request's in a local variable.`,
				fix:
					kept.length > 0
						? `With provideSingleton and inject of "@expressots/core", write above ${name}: @provideSingleton() class ${state} { ${kept.map((field) => fields.get(field) ?? `${field}?: unknown;`).join(" ")} } In ${name}, write private readonly ${own} = inject(${state}); in place of ${and(kept.map((field) => `"${field}"`))}, and ${and(kept.map((field) => `this.${own}.${field}`))} in place of ${and(kept.map((field) => `this.${field}`))}.`
						: `Keep it in a class with @provideSingleton(), and write in ${name}: private readonly ${own} = inject(${state});`,
			},
		];
	});
}

/** What v5 calls, and NestJS's names for it. */
const LIFE = ["bootstrap", "shutdown"] as const;
const OF_NESTJS = new Map<string, (typeof LIFE)[number]>([
	["onModuleInit", "bootstrap"],
	["onApplicationBootstrap", "bootstrap"],
	["onModuleDestroy", "shutdown"],
	["beforeApplicationShutdown", "shutdown"],
	["onApplicationShutdown", "shutdown"],
]);

/** The method someone meant; `shutdownPool` and `isShutdown` mean themselves. */
export function meantMethod(name: string): string | undefined {
	return LIFE.some((one) => name.includes(one))
		? undefined
		: (OF_NESTJS.get(name) ?? meantKey(name, LIFE));
}

/** Methods with nearly the name of a lifecycle method, or NestJS's. */
export function lifecycleMistakes(
	{ container }: Parts,
	source: Source,
): Array<Mistake> {
	const classes = new Map<AnyClass, boolean>();
	for (const { useClass } of container.records.values())
		if (useClass) classes.set(useClass, false);
	// Made once for the application: those are started and stopped.
	for (const instance of container.singletons.values())
		if (typeof instance === "object" && instance) {
			const cls = instance.constructor as AnyClass | undefined;
			if (typeof cls === "function" && cls !== (Object as unknown))
				classes.set(cls, true);
		}

	const said = new Set<unknown>();
	return [...classes].flatMap(([cls, isStarted]) =>
		chainOf(cls).flatMap((each): Array<Mistake> => {
			const prototype = (each.prototype ?? {}) as object;
			return Object.getOwnPropertyNames(prototype).flatMap(
				(method): Array<Mistake> => {
					const right = meantMethod(method);
					const value = Object.getOwnPropertyDescriptor(
						prototype,
						method,
					)?.value as unknown;
					if (
						!right ||
						typeof value !== "function" ||
						said.has(value) ||
						right in (cls.prototype as object)
					)
						return [];
					said.add(value);
					const files = source();
					// Not of a package, which may call it itself, nor called here.
					const at = files
						?.classes(written(each.name))
						.flatMap(({ members }) => members)
						.filter(({ name }) => name === method)
						.map((one) => one.at);
					if (
						!at?.length ||
						files?.search(new RegExp(`\\.${method}\\b`))
					)
						return [];
					const name = written(cls.name);
					return [
						{
							level: "warning",
							code: "EXP1016",
							summary: `Nothing calls ${method}() of ${written(each.name)}.`,
							file: at.length === 1 ? at[0] : undefined,
							why: `${OF_NESTJS.has(method) ? `${method}() is NestJS's name` : "v5 does not know this name"}. v5 calls bootstrap() at the start and shutdown() at the stop, of what is made once per application.`,
							fix: `Write "${right}()" in place of "${method}()"${isStarted ? "" : `, and mark ${name} with @provideSingleton()`}.`,
						},
					];
				},
			);
		}),
	);
}
