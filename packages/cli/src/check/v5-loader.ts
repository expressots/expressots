/**
 * The v5 check loader: run by `tsx` (or Bun) inside the project, it
 * imports the module that creates the application, reads it, and writes
 * the outcome to the file `EXPRESSOTS_CHECK_RESULT` names.
 *
 * `main.ts` is never run: nothing listens, Studio does not start, and the
 * providers' `bootstrap()` is not called. `createApp()` validates the
 * wiring when it is called, so importing the app is the check; a wiring
 * mistake is the FrameworkError it throws, with its EXP code.
 *
 * Usage: v5-loader <app file> <check|inspect|openapi>
 *
 * Plain Node only: this file runs in the user's project. What reads its
 * source files, with TypeScript, is loaded when something has to be looked up.
 */

import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
	findSecret,
	markComputedDefaults,
	type DescribedRoute,
} from "./v5-schemas";
import { explainFailure } from "./v5-failure";
import {
	describeMistake,
	failureOf,
	statusMistakes,
	wiringMistakes,
	type Mistake,
} from "./v5-mistakes";
import type { ProjectSource } from "./v5-source";

/** The fields of an app's `describe()` this file reads. */
interface Described {
	modules: Array<{
		controllers: Array<string>;
		providers: Array<unknown>;
		imports: Array<unknown>;
	}>;
	/** The provider named in `authenticate`, if any. */
	authenticator?: string;
	routes: Array<{
		method: string;
		path: string;
		guards: Array<string>;
		controller: string;
		handler?: string;
		status?: number;
		public: boolean;
		source?: { file: string };
	}>;
	providers: Array<unknown>;
	/** `listener` is the name of the class with `@onEvent()`. */
	listeners?: Array<{ listener: string }>;
}

interface AppLike {
	describe(options?: { schemas?: unknown }): Described;
	handler: unknown;
}

function isApp(value: unknown): value is AppLike {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { describe?: unknown }).describe === "function" &&
		"handler" in value
	);
}

interface Failure {
	name: string;
	summary: string;
	message: string;
	code?: string;
	requestedBy?: string;
	dependencyChain?: Array<string>;
	why?: string;
	fix?: string;
	half?: "v4" | "v5" | "both";
}

/**
 * Which half of a project on both versions an error of the app file is in:
 * that of the first ExpressoTS code on the way to it. Without any, as for a
 * syntax error, both halves load what failed.
 */
export function halfOf(error: unknown): "v4" | "v5" | "both" {
	const stack = error instanceof Error ? (error.stack ?? "") : "";
	for (const line of stack.split("\n")) {
		const [, name, inside] =
			/[\\/](core|core-v5|compat|adapter-express|micro)[\\/]lib[\\/](.*)/.exec(
				line,
			) ?? [];
		if (!name) continue;
		// The error's own class, which both halves throw.
		if (/^(cjs|esm)[\\/]diagnostics[\\/]/.test(inside)) continue;
		return name === "micro" ||
			(name.startsWith("core") && /^(cjs|esm)[\\/]next[\\/]/.test(inside))
			? "v5"
			: "v4";
	}
	return "both";
}

/** An error as `check` reports it: a FrameworkError keeps its details. */
export function describeFailure(error: unknown): Failure {
	if (!(error instanceof Error)) {
		const text = String(error);
		return { name: "Error", summary: text.split("\n")[0], message: text };
	}
	const carried = error as Error & {
		code?: unknown;
		details?: {
			requestedBy?: string;
			dependencyChain?: Array<string>;
			why?: string;
			fix?: string;
		};
	};
	const details = carried.details ?? {};
	return {
		name: error.name,
		summary: error.message.split("\n")[0],
		message: error.message,
		...(typeof carried.code === "string" && { code: carried.code }),
		...(details.requestedBy && { requestedBy: details.requestedBy }),
		...(details.dependencyChain?.length && {
			dependencyChain: [...details.dependencyChain],
		}),
		...(details.why && { why: details.why }),
		...(details.fix && { fix: details.fix }),
	};
}

function loaderError(summary: string): Failure {
	return { name: "CheckError", summary, message: summary };
}

/** The application a module exports, or why there is not exactly one. */
export function findApp(
	exported: Record<string, unknown>,
	file: string,
): AppLike | Failure {
	// A CommonJS module imported with import() puts its exports under
	// `default`, so its named exports are looked for there too.
	const nested =
		typeof exported.default === "object" &&
		exported.default !== null &&
		!isApp(exported.default)
			? Object.entries(exported.default as Record<string, unknown>)
			: [];
	const apps = [...Object.entries(exported), ...nested].filter(([, value]) =>
		isApp(value),
	);
	// `export default app` and `export const app` may name the same value.
	const distinct = [...new Set(apps.map(([, value]) => value))];
	if (distinct.length === 1) return distinct[0] as AppLike;
	if (distinct.length === 0) {
		return loaderError(
			`${file} exports no application. Export what createApp() returns: export const app = createApp(...).`,
		);
	}
	return loaderError(
		`${file} exports ${distinct.length} applications (${[...new Set(apps.map(([name]) => name))].join(", ")}). Export one, or name another file with --app.`,
	);
}

/**
 * What a project on both versions has to be told: the file also exports
 * v4's application, whose routes `serve()` answers and nothing here reads.
 * Its class is known by what it extends, so no v4 package is loaded.
 */
export function notCovered(
	exported: Record<string, unknown>,
): string | undefined {
	const extendsAppExpress = (value: unknown): boolean => {
		for (
			let at =
				typeof value === "function" && Object.getPrototypeOf(value);
			at;
			at = Object.getPrototypeOf(at)
		)
			if (at.name === "AppExpress") return true;
		return false;
	};
	const nested = exported.default;
	const v4 = Object.entries({
		...(typeof nested === "object" ? nested : {}),
		...exported,
	}).find(([, value]) => extendsAppExpress(value));
	if (!v4) return undefined;
	const { name } = v4[1] as { name: string };
	return `Not covered: the routes and providers of ${name || v4[0]}, which are still on v4. This is the v5 half alone.`;
}

/**
 * The one development warning `createApp()` prints, as data: routes that
 * change something and have no guard, in an application that authenticates.
 * v5 keeps no list of its warnings, which would cost every Worker bytes, so
 * the condition of `createApp()` is applied to `describe()` here.
 */
export function unguardedWarning(
	{ authenticator, routes }: Pick<Described, "authenticator" | "routes">,
	env: Record<string, string | undefined>,
): { summary: string; why: string; fix: string } | undefined {
	if (
		!authenticator ||
		env.NODE_ENV === "production" ||
		env.EXPRESSOTS_DEV_WARNINGS === "off"
	)
		return undefined;
	const open = routes
		.filter(
			(route) =>
				route.method !== "GET" &&
				!route.public &&
				route.guards.length === 0,
		)
		.map(({ method, path }) => `${method} ${path}`);
	if (open.length === 0) return undefined;
	return {
		summary: `These routes change data and no guard protects them: ${open.join(", ")}.`,
		why: "The application authenticates its callers, and these routes answer anyone.",
		fix: "Add guards to the route, the controller or createApp(), or mark the route { public: true }.",
	};
}

/** The controllers with a route, each once: two may share a name. */
function controllerFiles(
	routes: Described["routes"],
): Array<{ name: string; file: string }> {
	const found = new Map<string, { name: string; file: string }>();
	for (const { controller: name, source } of routes) {
		const file = source?.file ?? "";
		found.set(`${name}\n${file}`, { name, file });
	}
	return [...found.values()];
}

/** Write the outcome where the CLI reads it, and give the exit status. */
function report(result: Record<string, unknown>): number {
	const resultFile = process.env.EXPRESSOTS_CHECK_RESULT;
	const json = JSON.stringify(result);
	if (resultFile) writeFileSync(resultFile, json);
	else process.stdout.write(`${json}\n`);
	return result.ok ? 0 : 1;
}

/**
 * `jsonSchemaOf` of the `@expressots/core` the application uses: looked up
 * from the app file, as its own imports are, then from the project folder.
 * It keeps no state, so the CommonJS build serves an ESM application too.
 * `undefined` when that core is too old to have it.
 */
export function projectConverter(file: string): unknown {
	const load = createRequire(resolve(file));
	const core = load(
		load.resolve("@expressots/core/next", {
			paths: [dirname(resolve(file)), process.cwd()],
		}),
	) as { jsonSchemaOf?: unknown };
	return core.jsonSchemaOf;
}

/**
 * `describe({ schemas: jsonSchemaOf })`, fit to publish: what `openapi` writes a
 * document from. Described twice, a moment apart, to find the defaults a
 * schema computes; a secret from the environment stops it.
 */
async function describeSchemas(
	app: AppLike,
	file: string,
): Promise<Described | Failure> {
	const schemas = projectConverter(file);
	if (!schemas)
		return loaderError(
			"This project's @expressots/core cannot describe its schemas.\n  Fix: upgrade @expressots/core to the version of this CLI.",
		);
	const first = app.describe({ schemas });
	await new Promise((done) => setTimeout(done, 10));
	const second = app.describe({ schemas });
	const routes = first.routes as Array<
		Described["routes"][0] & DescribedRoute
	>;
	markComputedDefaults(routes, second.routes);
	const found = findSecret(routes, process.env);
	if (!found) return first;
	return loaderError(
		`${found.place} holds the value of ${found.variable}, and the document would publish it.\n  Fix: read ${found.variable} where it is used, not in the schema.`,
	);
}

/**
 * The source files beside the application, read once and when they are first
 * needed; `undefined` where they cannot be, as without TypeScript.
 */
function sourceBeside(file: string): () => ProjectSource | undefined {
	let read: { source?: ProjectSource } | undefined;
	return () => {
		if (!read) {
			read = {};
			try {
				/* eslint-disable @typescript-eslint/no-require-imports */
				const { loadTypeScript } =
					require("../upgrade/typescript") as typeof import("../upgrade/typescript");
				const { ProjectSource: Source } =
					require("./v5-source") as typeof import("./v5-source");
				/* eslint-enable @typescript-eslint/no-require-imports */
				loadTypeScript(process.cwd());
				read.source = new Source(dirname(resolve(file)), process.cwd());
			} catch {
				// The check says what it can without them.
			}
		}
		return read.source;
	};
}

/** What the application does wrong and `createApp()` let pass. */
function findMistakes(
	app: AppLike,
	description: Described,
	file: string,
): Array<Mistake> {
	const found = [
		...wiringMistakes(app, sourceBeside(file), description.listeners),
		...statusMistakes(description.routes),
	];
	// With --json the output is held back, and the result has them.
	for (const mistake of found)
		if (mistake.level === "warning")
			console.warn(`Warning: ${describeMistake(mistake)}`);
	return found;
}

/** The outcome for an error, named by its class or token where that is known. */
function failed(error: unknown, file: string): Record<string, unknown> {
	const plain = describeFailure(error);
	const half = halfOf(error);
	try {
		const mistake = explainFailure(error, file, sourceBeside(file));
		if (mistake)
			return {
				ok: false,
				error: { ...failureOf([mistake]), half },
			};
	} catch {
		// The error itself is the answer then.
	}
	return { ok: false, error: { ...plain, half } };
}

async function main(): Promise<number> {
	const [file = "src/app.ts", mode = "check"] = process.argv.slice(2);
	const started = performance.now();
	// The check is for development, and createApp() prints its warning. It
	// takes an unset NODE_ENV for production, and would then print nothing.
	if (mode === "check") process.env.NODE_ENV ||= "development";
	let result: Record<string, unknown>;

	try {
		const exported = (await import(
			pathToFileURL(resolve(file)).href
		)) as Record<string, unknown>;
		const found = findApp(exported, file);
		if (!isApp(found)) {
			result = { ok: false, error: found };
		} else {
			const description =
				mode === "openapi"
					? await describeSchemas(found, file)
					: found.describe();
			if (!("routes" in description))
				return report({ ok: false, error: description });
			const mistakes =
				mode === "check" ? findMistakes(found, description, file) : [];
			const errors = mistakes.filter(({ level }) => level === "error");
			if (errors.length > 0) {
				return report({
					ok: false,
					error: { ...failureOf(errors), half: "v5" },
				});
			}
			const rest = notCovered(exported);
			const files = controllerFiles(description.routes);
			const unguarded = unguardedWarning(description, process.env);
			const warnings = [
				...mistakes.map(({ level: _, ...warning }) => warning),
				...(unguarded ? [unguarded] : []),
			];
			result = {
				ok: true,
				// A module that only combines others (createApp([...]) makes
				// one) is not counted.
				modules: description.modules.filter(
					(m) =>
						m.controllers.length > 0 ||
						m.providers.length > 0 ||
						m.imports.length === 0,
				).length,
				controllers: files.length,
				routes: description.routes.length,
				public: description.routes.filter((route) => route.public)
					.length,
				providers: description.providers.length,
				durationMs: Math.round(performance.now() - started),
				...(rest && { notCovered: rest }),
				...(mode === "check"
					? {
							listed: {
								names: description.modules.flatMap(
									(m) => m.controllers,
								),
								files,
							},
							...(warnings.length > 0 && { warnings }),
						}
					: { description }),
			};
		}
	} catch (error) {
		result = failed(error, file);
	}

	return report(result);
}

// Run only as a program, not when a test imports the helpers above.
if (require.main === module) {
	main().then(
		(status) => process.exit(status),
		(error: unknown) => {
			process.stderr.write(`${String(error)}\n`);
			process.exit(1);
		},
	);
}
