import fs from "node:fs";
import path from "node:path";

/** The packages that say which API a project is written in. */
const ADAPTER = "@expressots/adapter-express";
const CORE = "@expressots/core";
const COMPAT = "@expressots/compat";

/** What v5 code is imported from: core's root from 5.0 on, `/next` in 4.6. */
export type V5Import = "@expressots/core" | "@expressots/core/next";

export type ProjectApi =
	| { api: "v5"; coreImport: V5Import }
	| { api: "v4" }
	| { api: "unknown"; why: string; fix: string };

type Manifest = {
	name?: string;
	version?: string;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	exports?: Record<string, unknown>;
};

function readManifest(file: string): Manifest | undefined {
	try {
		return JSON.parse(fs.readFileSync(file, "utf8")) as Manifest;
	} catch {
		return undefined;
	}
}

/** The folder and every folder above it. */
function upwards(dir: string): Array<string> {
	const parent = path.dirname(dir);
	return parent === dir ? [dir] : [dir, ...upwards(parent)];
}

/** The nearest package.json that lists either package, as a workspace may. */
function listed(
	cwd: string,
): { folder: string; packages: Record<string, string> } | undefined {
	for (const dir of upwards(cwd)) {
		const manifest = readManifest(path.join(dir, "package.json"));
		const all = {
			...manifest?.peerDependencies,
			...manifest?.devDependencies,
			...manifest?.dependencies,
		};
		if (all[ADAPTER] !== undefined || all[CORE] !== undefined)
			return { folder: dir, packages: all };
	}
	return undefined;
}

/** Whether a project has v4's adapter, and with it an application on v4. */
export function hasV4Adapter(cwd: string = process.cwd()): boolean {
	return listed(cwd)?.packages[ADAPTER] !== undefined;
}

/**
 * Whether an installed core has v5 at its root. The entry points decide where
 * the version does not: a build of the 5.0 sources has 4.6's number until the
 * release. v4's core has `/di`, and v5's has `/next` without it.
 */
function isV5Core({ version, exports: entries }: Manifest): boolean {
	return (
		Number.parseInt(version ?? "", 10) >= 5 ||
		(entries?.["./next"] !== undefined && entries["./di"] === undefined)
	);
}

/**
 * Whether package.json asks for compat under the name of core, or `undefined`
 * where only the installed package can tell, as for `file:core.tgz`. What is
 * installed does not decide: after `expressots upgrade` npm can keep compat
 * in the place of core 5 (EXP4022).
 */
function asksForCompat(range: string, folder: string): boolean | undefined {
	const [, address] = /^(?:file|link|portal):(.*)$/.exec(range) ?? [];
	if (address !== undefined) {
		const name = readManifest(
			path.resolve(folder, address, "package.json"),
		)?.name;
		if (name) return name === COMPAT;
	}
	// An alias, or the name of a tarball: expressots-compat-5.0.0.tgz.
	const [, named] =
		/(?:^(?:npm|workspace):@expressots\/|\bexpressots-)(compat|core)\b[^/\\]*$/.exec(
			range,
		) ?? [];
	if (named) return named === "compat";
	// A range, a tag, `workspace:*`: that is the package with core's name.
	return /^(?:workspace:|(?:npm:)?[^:/\\]*$)/.test(range) &&
		!/\.tgz$/.test(range)
		? false
		: undefined;
}

/** The package behind the name `@expressots/core`, and its major version. */
function coreOf(
	cwd: string,
	{ range = "", folder = cwd }: { range?: string; folder?: string },
): { compat: boolean; major?: number } {
	const asked = asksForCompat(range, folder);
	for (const dir of upwards(cwd)) {
		const installed = readManifest(
			path.join(dir, "node_modules", CORE, "package.json"),
		);
		if (!installed) continue;
		const compat = installed.name === COMPAT;
		// Another package than package.json asks for says nothing.
		if (asked !== undefined && asked !== compat) break;
		return {
			compat,
			major: isV5Core(installed)
				? 5
				: Number.parseInt(installed.version ?? "", 10),
		};
	}
	// Not installed yet: "^5.0.0", "npm:@expressots/compat@^5.0.0", "latest".
	return {
		compat: asked ?? false,
		major: Number.parseInt(
			/^(?:.*@)?[\^~>=v\s]*(\d+)/.exec(range)?.[1] ?? "",
			10,
		),
	};
}

/**
 * Whether a project is written in v4's API or in v5's. Everything in the CLI
 * that has to know asks here.
 *
 * `preview: "v5"` in `expressots.config.ts` wins: a project on its way from
 * v4 has both. Then `@expressots/adapter-express` means v4, and
 * `@expressots/core` without it v5, unless that name stands for v4's core
 * (4.x, or an alias of `@expressots/compat`). There package.json decides, and
 * the installed package only where that does not say it.
 */
export function projectApi(
	config: { preview?: string } | undefined,
	cwd: string = process.cwd(),
): ProjectApi {
	const found = listed(cwd);
	const packages = found?.packages;
	const says = config?.preview === "v5";
	if (!says && !packages)
		return {
			api: "unknown",
			why: `No package.json here or above lists ${CORE} or ${ADAPTER}, so this may be a v4 or a v5 project.`,
			fix: `Install ${CORE} for v5; a v4 project also has ${ADAPTER}.`,
		};
	if (!says && packages?.[ADAPTER] !== undefined) return { api: "v4" };

	const { compat, major = NaN } = coreOf(cwd, {
		range: packages?.[CORE],
		folder: found?.folder,
	});
	if (!says && (compat || major < 5)) return { api: "v4" };
	// `/next` is v5 in 4.6, in 5.x and in compat: right where the version is
	// not known.
	return {
		api: "v5",
		coreImport: !compat && major >= 5 ? CORE : `${CORE}/next`,
	};
}
