import { isPlainPath } from "../../utils/project-values";
import { printBullet, printWarning } from "../../utils/cli-ui";
import type { WrittenFile } from "../../utils/write-file";
import {
	optionOf,
	partsAt,
	readProjectLayout,
	readSource,
	textOf,
	type SourceText,
} from "./source-reader";

/**
 * What a platform asks to see that the application runs: a health route, or,
 * without one that is sure to answer, whether the port accepts connections.
 * A check on a path that answers 404 stops an application that works.
 */
export type HealthCheck =
	| {
			/** The whole path, with the prefix of the application. */
			path: string;
			reason?: undefined;
	  }
	| {
			path?: undefined;
			/** Why no path is asked, as a sentence. */
			reason: string;
	  };

/** The last part of a health route's path, the best one first. */
const NAMES = [
	"health",
	"healthz",
	"healthcheck",
	"health-check",
	"livez",
	"live",
	"readyz",
	"ready",
];

interface Route {
	file: string;
	/** Its path, `undefined` where a part of it is not written in the source. */
	path?: string;
	/** Why a check cannot ask it. */
	problem?: string;
}

const join = (...parts: Array<string>): string =>
	`/${parts.join("/").split("/").filter(Boolean).join("/")}`;

/** Whether text outside of strings names what asks who is calling. */
const asksForCaller = (text: string): boolean =>
	/guard|auth|role|permission/i.test(
		text.replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, ""),
	);

/** The parts of each call in the source that `name`, a pattern, matches. */
function callsOf(name: string, source: Array<SourceText>) {
	return source.flatMap(({ file, text }) =>
		[...text.matchAll(new RegExp(`${name}\\s*(?:<[^()]*>)?\\(`, "g"))].map(
			(match) => ({
				file,
				...partsAt(text, match.index! + match[0].length - 1),
			}),
		),
	);
}

/** The one prefix of an application, from the expressions that set it. */
function prefixOf(
	set: Array<{ file: string; value: string | undefined }>,
	source: Array<SourceText>,
): { prefix?: string; problem?: string } {
	const named = set.filter(({ value }) => value !== undefined);
	const texts = named.map(({ value }) => textOf(value!, source));
	const unknown = texts.indexOf(undefined);
	if (unknown !== -1) {
		return {
			problem: `the prefix in ${named[unknown].file} is worked out when the application runs`,
		};
	}
	if (new Set(texts).size > 1) {
		return { problem: "the project sets more than one prefix" };
	}
	return { prefix: texts[0] ?? "" };
}

/** A decorator with its arguments, brackets three deep in them. */
const DECORATOR = String.raw`(?:@[\w.]+\s*(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*)?)`;
const DECORATORS_BEFORE = new RegExp(`${DECORATOR}+$`);
const DECORATORS_AFTER = new RegExp(`^\\s*${DECORATOR}*`);

/** The routes of the controller classes, v4's and v5's. */
function classRoutes(source: Array<SourceText>): Array<Route> {
	const v4 = prefixOf(
		callsOf("\\.setGlobalRoutePrefix", source).map(({ file, parts }) => ({
			file,
			value: parts[0],
		})),
		source,
	);
	const apps = callsOf("\\bcreateApp", source);
	const v5 = prefixOf(
		apps.map(({ file, parts: [, options = "{}"] }) => ({
			file,
			// Options that are not written in the call may have a prefix.
			value: options.startsWith("{")
				? optionOf(options, "prefix")
				: "options.prefix",
		})),
		source,
	);
	const appGuards = apps.some(
		({ parts: [, options = "{}"] }) =>
			!options.startsWith("{") ||
			!/^\[\s*\]$/.test(optionOf(options, "guards") ?? "[]"),
	);

	return source.flatMap(({ file, text }) => {
		// v4's controller comes from adapter-express, never from core.
		const isV5 =
			/\{[^}]*\bcontroller\b[^}]*\}\s*from\s*["']@expressots\/core["']/.test(
				text,
			) || text.includes("@expressots/core/next");
		const { prefix, problem } = isV5 ? v5 : v4;
		const starts = [...text.matchAll(/@controller\s*\(/g)];
		return starts.flatMap((start, index) => {
			const { parts, end } = partsAt(
				text,
				start.index! + start[0].length - 1,
			);
			const body = text.slice(end, starts[index + 1]?.index);
			const [head = "", name] =
				/^[\s\S]*?\bclass\s+(\w+)/.exec(body) ?? [];
			const onClass =
				(DECORATORS_BEFORE.exec(text.slice(0, start.index))?.[0] ??
					"") + head;
			const base = textOf(parts[0] ?? '"/"', source);
			// Its own class is one mention; a module that has it is another.
			const isListed =
				!name ||
				source.reduce(
					(count, other) =>
						count +
						other.text.split(new RegExp(`\\b${name}\\b`)).length -
						1,
					0,
				) > 1;

			return [...body.matchAll(/@(?:Get|GET)\s*\(/g)].map(
				(get): Route => {
					const route = partsAt(body, get.index! + get[0].length - 1);
					const own = textOf(route.parts[0] ?? '"/"', source);
					const onMethod =
						(DECORATORS_BEFORE.exec(
							body.slice(0, get.index),
						)?.[0] ?? "") +
						route.parts.slice(1).join() +
						(DECORATORS_AFTER.exec(body.slice(route.end))?.[0] ??
							"");
					const version = isV5
						? ""
						: versionOf(onMethod) || versionOf(onClass);
					const guarded = isV5
						? /\bguards\b/.test(onMethod + parts.slice(1).join()) ||
							(appGuards &&
								!/\bpublic\s*:\s*true\b/.test(onMethod))
						: asksForCaller(
								onMethod + onClass + parts.slice(1).join(),
							);

					return {
						file,
						path:
							base === undefined || own === undefined
								? undefined
								: join(prefix ?? "", version, base, own),
						problem: !isListed
							? `no module has its controller, ${name}`
							: guarded
								? "it has guards, and a health check has no credentials"
								: problem,
					};
				},
			);
		});
	});
}

/** What `@Version()` of v4 puts in front of a path. */
function versionOf(decorators: string): string {
	const version = /@Version\s*\(\s*["'`]?([\w.]+)/.exec(decorators)?.[1];
	return version ? version.replace(/^v?/, "v") : "";
}

/** The routes of `micro()` and `createMicroAPI()`: `app.get("/health", …)`. */
function microRoutes(source: Array<SourceText>): Array<Route> {
	const apps = callsOf("\\b(?:micro|createMicroAPI)", source);
	if (apps.length === 0) return [];
	const names = new Set(
		source.flatMap(({ text }) =>
			[
				...text.matchAll(
					/\b(\w+)\s*(?::[^=;]+)?=\s*(?:await\s+)?(?:micro|createMicroAPI)\s*[<(]/g,
				),
			].map(([, name]) => name),
		),
	);
	const { prefix, problem } = prefixOf(
		[
			...apps.map(({ file, parts: [options = "{}"] }) => ({
				file,
				value: options.startsWith("{")
					? optionOf(options, "globalPrefix")
					: "options.globalPrefix",
			})),
			...callsOf("\\.setGlobalRoutePrefix", source).map(
				({ file, parts }) => ({ file, value: parts[0] }),
			),
		],
		source,
	);

	return source.flatMap(({ file, text }) =>
		[...text.matchAll(/(\w+|\))(?:\s*\.Route)?\s*\.get\s*\(/g)].flatMap(
			(get): Array<Route> => {
				const { parts } = partsAt(text, get.index! + get[0].length - 1);
				// A chain of calls has no name to know it by.
				const isRoute =
					parts.length > 1 &&
					(names.has(get[1]) ||
						(get[1] === ")" &&
							/=>|\bfunction\b/.test(parts.at(-1)!)));
				if (!isRoute) return [];
				const own = textOf(parts[0], source);
				return [
					{
						file,
						path:
							own === undefined
								? undefined
								: join(prefix ?? "", own),
						problem: asksForCaller(parts.slice(1, -1).join())
							? "it has guards, and a health check has no credentials"
							: problem,
					},
				];
			},
		),
	);
}

/**
 * Find the health route of the project in `cwd` from its source, which is
 * read and never run.
 */
export function findHealthCheck(cwd: string = process.cwd()): HealthCheck {
	const source = readSource(cwd);
	const rank = ({ path }: Route): number =>
		NAMES.indexOf(path?.split("/").at(-1) ?? "");
	const routes = [...classRoutes(source), ...microRoutes(source)]
		.filter((route) => rank(route) !== -1)
		.sort((a, b) => rank(a) - rank(b) || a.path!.length - b.path!.length);

	const problemOf = ({ path, problem }: Route): string | undefined =>
		problem ??
		(isPlainPath(path!) ? undefined : "its path has a parameter");

	const usable = routes.find((route) => !problemOf(route));
	if (usable) return { path: usable.path! };
	const [first] = routes;
	return {
		reason: first
			? `The health route in ${first.file} cannot be asked: ${problemOf(first)}.`
			: `No health route, such as GET /health, was found in ${readProjectLayout(cwd).sourceRoot}/.`,
	};
}

/** The files that say how a platform sees that the application runs. */
const HAS_CHECK =
	/(^|\/)(Dockerfile(\.staging)?|deployment\.yaml|railway\.json|render\.yaml|fly\.toml)$/;

/** Say which health check was written, if one of the files that have it was. */
export function printHealthCheck(
	files: Array<WrittenFile>,
	{ path, reason }: HealthCheck,
	component: string,
): void {
	const written = files.some(
		({ name, result }) => result !== "kept" && HAS_CHECK.test(name),
	);
	if (!written) return;
	if (path) {
		printBullet(`Health check: GET ${path}, a route of the project`);
		return;
	}
	printWarning(
		`${reason} ${NO_PATH} For a check that asks the application, add a route that is open to everyone, such as GET /health, and run this again with --force.`,
		component,
	);
}

/** What the files do where no path is known to answer. */
export const NO_PATH =
	"No path is asked, as one that answers 404 would stop the application: the check only sees that it runs, or that its port is open.";

/** The HEALTHCHECK instruction of a Dockerfile, for an image with Node. */
export function healthCheckInstruction(
	{ path }: HealthCheck,
	port: number,
): string {
	const ask = path
		? `require('http').get('http://localhost:${port}${path}', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})`
		: `require('net').connect(${port}, 'localhost').on('connect', () => process.exit(0)).on('error', () => process.exit(1))`;
	return `HEALTHCHECK --interval=30s --timeout=3s --start-period=40s \\
  CMD node -e "${ask}"
`;
}

/** What a Kubernetes probe asks; its lines are `indent` spaces deep. */
export function kubernetesProbe(
	{ path }: HealthCheck,
	port: number,
	indent: number,
): string {
	return [
		path ? "httpGet:" : "tcpSocket:",
		...(path ? [`  path: ${path}`] : []),
		`  port: ${port}`,
	].join(`\n${" ".repeat(indent)}`);
}
