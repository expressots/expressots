/**
 * What stopped a v5 application, said by its class or token. An error of the
 * project's own code reaches the loader as it was thrown: `Cannot read
 * properties of undefined` names neither the class nor the reason, and the
 * stack does. FrameworkErrors say it themselves, but for a few.
 *
 * Loaded only when an application does not start.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddPackageArgs } from "../utils/package-manager-commands";
import { packageManagerOf } from "../utils/project-packages";
import { RANGE_5 } from "../utils/version";
import {
	meantKey,
	noWay,
	WAYS,
	withParameters,
	type Mistake,
} from "./v5-mistakes";
import type * as Habits from "./v5-habits";
import type { ProjectSource } from "./v5-source";

export interface Frame {
	/** `new UserService`, `Object.useFactory`, or empty. */
	call: string;
	file: string;
	line: number;
	column: number;
}

/** The calls of a stack trace, the innermost first. */
export function framesOf(stack: string): Array<Frame> {
	return stack.split("\n").flatMap((text) => {
		const [, call = "", file, line, column] =
			/^\s+at (?:(.*?) \()?((?:file:\/\/)?[^()]+?):(\d+):(\d+)\)?$/.exec(
				text,
			) ?? [];
		if (!file) return [];
		return {
			call,
			file: file.startsWith("file://") ? fileURLToPath(file) : file,
			line: Number(line),
			column: Number(column),
		};
	});
}

/** Not of a package, a linked core included, whose real path has no node_modules. */
const isOfProject = ({ file }: Frame): boolean =>
	!/[\\/]node_modules[\\/]|[\\/]lib[\\/](cjs|esm)[\\/]|^node:/.test(file);
/** Where core creates a provider. */
const isCreating = ({ call, file }: Frame): boolean =>
	/[\\/]next[\\/]container\.[cm]?[jt]s$/.test(file) && /resolve$/.test(call);

function readJson(file: string): Record<string, unknown> | undefined {
	try {
		return JSON.parse(readFileSync(file, "utf8")) as Record<
			string,
			unknown
		>;
	} catch {
		return undefined;
	}
}

/**
 * What an import of v5's API from another package throws. Any other error
 * comes from an application that did get v5, as in a project on both versions.
 */
const LACKS_AN_EXPORT =
	/is not a (?:function|constructor)|does not provide an export|not defined by "exports"|Cannot find (?:module|package) '@expressots\/(?:core|micro)|Class extends value undefined/;

/** The package.json of the package that a file in this folder loads. */
function installedFor(folder: string, name: string): string | undefined {
	for (let at = folder; ; at = dirname(at)) {
		const file = join(at, "node_modules", name, "package.json");
		if (existsSync(file)) return file;
		if (dirname(at) === at) return undefined;
	}
}

/**
 * EXP4022 for micro, which `check` and `upgrade` say. The CLI of 4.6 wrote
 * `npm:@expressots/compat` for it, so it is wrong in package.json as well.
 */
export function compatInPlaceOfMicro(
	folder: string,
	root: string,
): Mistake | undefined {
	const installed = installedFor(folder, "@expressots/micro");
	if (!installed) return undefined;
	const { name, version } = readJson(installed) ?? {};
	if (name !== "@expressots/compat") return undefined;
	const manager = packageManagerOf(root);
	return {
		level: "error",
		code: "EXP4022",
		summary: `@expressots/compat ${String(version)} is installed under the name of @expressots/micro.`,
		file: relative(root, installed).replace(/\\/g, "/"),
		why: "It has the API of v4, so nothing that imports from @expressots/micro works. An install that does not name the package can keep it.",
		// The two are released together, as one version.
		fix: `Run ${manager} ${getAddPackageArgs(manager).join(" ")} "@expressots/micro@^${String(version)}".`,
	};
}

/**
 * EXP4022: v4's API is installed under the name of core. A project that
 * writes `npm:@expressots/compat` itself wants that, and has v5 under another
 * name.
 */
export function compatInPlaceOfCore(
	appFile: string,
	root: string,
): Mistake | undefined {
	const installed = installedFor(
		dirname(resolve(appFile)),
		"@expressots/core",
	);
	if (!installed) return undefined;
	const { name, version } = readJson(installed) ?? {};
	if (name !== "@expressots/compat") return undefined;
	const own = readJson(join(root, "package.json")) ?? {};
	const declared = ["dependencies", "devDependencies"]
		.map(
			(key) => (own[key] as Record<string, string>)?.["@expressots/core"],
		)
		.find(Boolean);
	if (declared?.startsWith("npm:@expressots/compat")) return undefined;
	const manager = packageManagerOf(root);
	return {
		level: "error",
		code: "EXP4022",
		summary: `@expressots/compat ${String(version)} is installed under the name of @expressots/core.`,
		file: relative(root, installed).replace(/\\/g, "/"),
		why: "It has the API of v4, and this project is on v5. An install keeps what was there under that name before.",
		fix: `Run ${manager} ${getAddPackageArgs(manager).join(" ")} "@expressots/core@${RANGE_5}".`,
	};
}

/** The same for an application that ended without a report: from its output. */
export function explainOutput(
	output: string,
	root: string,
): Mistake | undefined {
	return LACKS_AN_EXPORT.test(output)
		? compatInPlaceOfMicro(root, root)
		: undefined;
}

/** What a FrameworkError leaves out, or `undefined` where it says it all. */
function betterSaid(
	error: Error & { code: string },
	frames: Array<Frame>,
	at: (frame: Frame) => string,
	source: ProjectSource | undefined,
): Mistake | undefined {
	const { code, message } = error;
	// The second text is that of core since 5.0, which knows no file.
	const [, module] =
		/^(?:createModule\(\) of )?(.+) has (?:no option "\d+"|a second list)/.exec(
			message,
		) ?? [];
	if (code === "EXP4006" && module) {
		const place = frames.find(isOfProject);
		return {
			level: "error",
			code,
			summary: `createModule() of ${module} was given a second list.`,
			file: place && at(place),
			why: "One list takes controllers and providers alike. What comes after it is { name }.",
			fix: "Write them in one list: createModule([UserController, UserService]).",
		};
	}
	const [, owner] = /^(.+) cannot take entry \d+/.exec(message) ?? [];
	if (code === "EXP4006" && owner) {
		const place = frames.find(isOfProject);
		const entry =
			place &&
			source?.entryAt(place.file, place.line, place.column, WAYS);
		if (!entry) return undefined;
		const others = entry.keys.filter(
			(key) => key !== "scope" && !WAYS.some((way) => way === key),
		);
		// `token` is what core itself calls it.
		const meant = others.find(
			(key) => key === "token" || meantKey(key, ["provide"]),
		);
		const way = WAYS.find((one) => entry.keys.includes(one))!;
		return {
			level: "error",
			code,
			summary: `An entry of ${owner} has no "provide".`,
			file: entry.at,
			why: meant
				? `"${meant}" is no key of a provider. Its keys are provide, ${WAYS.join(", ")} and scope.`
				: `Nothing says which inject() its ${way} is for.`,
			fix: meant
				? `Write "provide" in place of "${meant}".`
				: `Write { provide: TOKEN, ${way}: ... }, with the class or the token that inject() gets.`,
		};
	}
	const instance = (name: string, file?: string): Mistake => ({
		level: "error",
		code: "EXP1007",
		summary: `createApp() was given an instance of ${name} as authenticate.`,
		file,
		why: "createApp() creates the authenticator itself, so that inject() works in it.",
		fix: `Write authenticate: ${name}, without new.`,
	});
	if (code === "EXP1007" && message.includes("authenticate")) {
		const found = source?.search(/\bauthenticate:\s*new\s+([\w$.]+)/);
		return found && instance(found.match[1], found.at);
	}
	if (code === "EXP1005") {
		const user = frames.filter(isOfProject);
		const made = user.findIndex(({ call }) => call.startsWith("new "));
		const place = user[made + 1];
		if (made < 0 || !place) return undefined;
		const [, name] =
			/\bauthenticate:\s*new\s+([\w$.]+)/.exec(
				source?.line(place.file, place.line) ?? "",
			) ?? [];
		return name ? instance(name, at(place)) : undefined;
	}
	return undefined;
}

/**
 * The mistake behind an error that `createApp()` or the import of the
 * application threw, or `undefined` where the error says all there is.
 */
export function explainFailure(
	error: unknown,
	appFile: string,
	source: () => ProjectSource | undefined,
	root = process.cwd(),
): Mistake | undefined {
	if (!(error instanceof Error)) return undefined;
	const compat =
		LACKS_AN_EXPORT.test(error.message) &&
		(compatInPlaceOfCore(appFile, root) ??
			compatInPlaceOfMicro(dirname(resolve(appFile)), root));
	if (compat) return compat;

	const frames = framesOf(error.stack ?? "");
	const at = ({ file, line }: Frame): string =>
		`${relative(root, file).replace(/\\/g, "/")}:${line}`;
	// eslint-disable-next-line @typescript-eslint/no-require-imports
	const { explainHabit } = require("./v5-habits") as typeof Habits;
	const habit = explainHabit(error, appFile, frames, root);
	if (habit) return habit;
	const { code } = error as { code?: unknown };
	// What core cannot create it refuses itself, and knows no file. Read as the
	// TypeError that a core before that threw there, it leads to the file.
	if (
		(code === "EXP4006" || code === "EXP1016") &&
		error.message.includes("it has no class.")
	) {
		const older = new TypeError(
			`record.${code === "EXP4006" ? "useClass is not a constructor" : "useFactory is not a function"}`,
		);
		const lines = (error.stack ?? "").split("\n");
		older.stack = lines
			.slice(lines.findIndex((line) => framesOf(line).some(isCreating)))
			.join("\n");
		return explainFailure(older, appFile, source, root);
	}
	if (typeof code === "string" && /^EXP\d/.test(code))
		return betterSaid(
			error as Error & { code: string },
			frames,
			at,
			source(),
		);

	const creating = frames.findIndex(isCreating);
	if (creating < 0) return undefined;
	const files = source();
	if (creating === 0) {
		// The source shows no function in a list, or `habit` had named it.
		if (/useClass|new record/.test(error.message)) {
			const place = frames.find(isOfProject);
			return {
				level: "error",
				code: "EXP4006",
				summary:
					"createApp() was given a function in place of a class.",
				file: place && at(place),
				why: "It stands in guards or interceptors, or after useClass. What is no object with check() or intercept() is created with new, and a function cannot be.",
				fix: 'Write { name: "isAllowed", check: isAllowed } in place of a function isAllowed in guards, { intercept: timing } in interceptors, and { provide: TOKEN, useFactory: create } for one that makes a provider.',
			};
		}
		if (!/useFactory/.test(error.message)) return undefined;
		const malformed = (files?.providers() ?? []).filter(
			({ keys, hasSpread }) =>
				!hasSpread && !WAYS.some((way) => keys.includes(way)),
		);
		const asked = frames.find(isOfProject);
		const line = asked && files?.line(asked.file, asked.line);
		const one =
			malformed.find(({ token }) => line?.includes(`inject(${token})`)) ??
			(malformed.length === 1 || !line?.includes("inject(")
				? // One with a scope is created at the start.
					(malformed.find(({ keys }) => keys.includes("scope")) ??
					malformed[0])
				: undefined);
		return one && noWay(one.token, "A module", one.keys, one.at);
	}

	const made = frames[creating - 1];
	const thrown = frames.find(isOfProject) ?? made;
	const [first] = error.message.split("\n");
	if (made.call.startsWith("new ")) {
		const name = made.call.slice(4).replace(/^_/, "");
		// The class, then the parents whose constructor it has.
		for (let i = creating - 1; i >= 0; i--) {
			const parent = frames[i].call.replace(/^new _?/, "");
			if (parent === frames[i].call) break;
			const found = files
				?.classes(parent)
				.find(({ at: place }) =>
					place.startsWith(
						`${relative(root, frames[i].file).replace(/\\/g, "/")}:`,
					),
				);
			if (found?.params?.length) return withParameters(name, found);
			if (!found || found.params) break;
		}
		return {
			level: "error",
			summary: `${name} cannot be created: ${first}`,
			file: at(thrown),
			why: "Its constructor or a field of it throws, and createApp() needs it.",
			fix: `Correct ${at(thrown)}. What connects to something belongs in "async bootstrap(): Promise<void> { ... }" of ${name}, which runs at the start and not in check.`,
		};
	}
	const provider = files?.providerAt(made.file, made.line, made.column);
	if (!provider) return undefined;
	return {
		level: "error",
		summary: `The factory of ${provider.token} throws: ${first}`,
		file: at(thrown),
		why: `createApp() calls it to give inject(${provider.token}) its value.`,
		fix: `Correct ${at(thrown)}. What connects to something belongs in "async bootstrap(): Promise<void> { ... }" of a class, which runs at the start and not in check.`,
	};
}
