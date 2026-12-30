/**
 * What `createApp()` keeps of an application, as far as `check` reads it, and
 * how a class of it is found in the source files. Plain Node only.
 */

import type { ProjectSource, SourceClass } from "./v5-source";

export type AnyClass = abstract new (...args: Array<never>) => unknown;

export interface Place {
	file: string;
	line: number;
}

/** A provider's record: what a module listed, as it was written. */
export interface Provider {
	token?: { name?: string };
	scope?: string;
	useClass?: AnyClass;
	useFactory?: unknown;
	useValue?: unknown;
}

/** A schema of any library (https://standardschema.dev). */
export interface Schema {
	"~standard": {
		vendor?: string;
		validate(value: unknown): unknown;
		jsonSchema?: { input(options: object): Record<string, unknown> };
	};
}

export interface Route {
	/** Of the handler: its method, or its key in `routes`. */
	name: string;
	method: string;
	path: string;
	options: { params?: Schema; body?: Schema };
}

export interface Controller {
	name: string;
	prefix: string;
	provider: Provider;
	routes: ReadonlyArray<Route>;
	source?: Place;
}

export interface Module {
	name: string;
	controllers: ReadonlyArray<Controller>;
	providers: ReadonlyArray<Provider>;
	imports: ReadonlyArray<Module>;
	source?: Place;
}

/** What `createApp()` keeps under `expressots.next.parts`. */
export interface Parts {
	container: {
		records: ReadonlyMap<unknown, Provider>;
		singletons: ReadonlyMap<unknown, unknown>;
	};
	root: Module | ReadonlyArray<Module>;
	options?: { prefix?: string };
}

/** The parts of an application, or `undefined` for a core that keeps them elsewhere. */
export function partsOf(app: object): Parts | undefined {
	const parts = (
		app as Record<symbol, (() => Parts | undefined) | undefined>
	)[Symbol.for("expressots.next.parts")]?.();
	return parts?.container?.records && parts.root ? parts : undefined;
}

export const placeOf = (source: Place | undefined): string | undefined =>
	source && `${source.file}:${source.line}`;
export const nameOf = (part: { name?: string } | undefined): string =>
	part?.name || "(anonymous)";

/** A name as a regular expression takes it literally. */
export const escaped = (name: string): string =>
	name.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");

/** The parents of a class, itself first. */
export function chainOf(cls: AnyClass): Array<AnyClass> {
	const chain: Array<AnyClass> = [];
	for (
		let at = cls;
		typeof at === "function" && at !== Function.prototype;
		at = Object.getPrototypeOf(at) as AnyClass
	)
		chain.push(at);
	return chain;
}

/**
 * The class in the source files. esbuild calls a class that names itself
 * `_Users`. `undefined` where two of one name cannot be told apart.
 */
export function sourceOf(
	source: ProjectSource,
	cls: AnyClass,
	differs: (one: SourceClass) => unknown,
	text?: RegExp,
): SourceClass | undefined {
	if (!cls.name) return undefined;
	let found = source.classes(cls.name, text);
	if (found.length === 0 && cls.name.startsWith("_"))
		found = source.classes(cls.name.slice(1), text);
	const same = found.filter((one) => one.length === cls.length);
	return new Set(same.map((one) => Boolean(differs(one)))).size === 1
		? same[0]
		: undefined;
}
