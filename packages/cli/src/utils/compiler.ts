import { existsSync } from "node:fs";
import path from "path";
import type { RegisterOptions, Service } from "ts-node";
import type TS from "typescript";
import { ExpressoConfig } from "@expressots/shared";
import { printError } from "./cli-ui";
import { projectApi } from "./project-api";
import {
	ProjectError,
	printRefusal,
	refusalText,
	type Refusal,
} from "./project-error";
import { installLine, packagesMissing } from "./project-packages";

/**
 * The config object
 */
let globalConfigObject: any = null;

/**
 * The ts-node register options
 */
const regOpt: RegisterOptions = {
	compilerOptions: {
		module: "commonjs",
	},
	moduleTypes: {
		"**": "cjs",
	},
};

/**
 * The TypeScript that reads the config. ts-node needs the JavaScript API,
 * which TypeScript 7 does not have, and takes whatever it finds. So this looks
 * first: the project's own where it has the API, else the one the CLI brings.
 * That one leaves the project's tsconfig.json and types alone: they may be
 * written for a newer compiler.
 */
export function compilerFor(folder: string): RegisterOptions {
	let without: { version?: string; file: string } | undefined;
	for (const paths of [[folder], undefined]) {
		let file: string;
		try {
			file = require.resolve("typescript", paths && { paths });
		} catch {
			continue;
		}
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const ts = require(file) as Partial<typeof TS>;
		if (typeof ts.sys?.fileExists === "function")
			return {
				...regOpt,
				compiler: file,
				...(!paths && { skipProject: true, transpileOnly: true }),
			};
		without = { version: ts.version, file };
	}
	throw new ProjectError({
		summary: `expressots.config.ts cannot be read with TypeScript ${without?.version ?? "of an unknown version"}.`,
		why: `It has no compiler API for tools, and the CLI got no other: ${without?.file ?? "none is installed"}. An override of typescript for every package does that.`,
		fix: `take typescript out of "overrides" or "resolutions" in package.json, or out of pnpm-workspace.yaml, then: ${installLine(folder)}`,
	});
}

/** What to say where there is no config here or above. */
function noConfig(cwd: string): Refusal {
	const summary = `No expressots.config.ts in ${cwd} or above it.`;
	return projectApi(undefined, cwd).api === "unknown"
		? {
				summary,
				why: "This is not a folder of an ExpressoTS project.",
				fix: "go to the folder of your project with cd, or create one: expressots new my-app",
			}
		: {
				summary,
				why: "The CLI reads from it where the source files are.",
				fix: `create it beside package.json, with this line: export default { entryPoint: "main", sourceRoot: "src", scaffoldPattern: "kebab-case", opinionated: true };`,
			};
}

/**
 * Singleton compiler class
 */
class Compiler {
	private static instance: Compiler;

	private constructor() {}

	static get Instance(): Compiler {
		if (!Compiler.instance) {
			Compiler.instance = new Compiler();
		}
		return Compiler.instance;
	}

	async getService(folder: string = process.cwd()): Promise<Service> {
		const tsnode = await import("ts-node");
		const compiler: Service = tsnode.register(compilerFor(folder));
		return compiler;
	}

	private static interopRequireDefault(obj: any): { default: any } {
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const module = require(obj);
		return module && module.__esModule ? module : { default: module };
	}

	private static async findConfig(dir: string): Promise<string> {
		const configPath = path.join(dir, "expressots.config.ts");
		const exists = existsSync(configPath);

		if (exists) return configPath;

		const parentDir = path.join(dir, "..");

		if (parentDir === dir) {
			printRefusal(refusalText(noConfig(process.cwd())));
			process.exit(1);
		}

		return Compiler.findConfig(parentDir);
	}

	/**
	 * The project's config, or `undefined` when there is no
	 * `expressots.config.ts` here or above: for commands that work without
	 * one, such as `inspect`.
	 */
	static async loadConfigIfPresent(): Promise<ExpressoConfig | undefined> {
		let dir = process.cwd();
		for (;;) {
			if (existsSync(path.join(dir, "expressots.config.ts"))) {
				return Compiler.loadConfig();
			}
			const parent = path.dirname(dir);
			if (parent === dir) return undefined;
			dir = parent;
		}
	}

	/**
	 * The project's config. `preview: "v5"` is there for every v5 project,
	 * also where only its packages say so: `check` goes by it.
	 */
	static async loadConfig(): Promise<ExpressoConfig> {
		const file = await Compiler.findConfig(process.cwd());
		const folder = path.dirname(file);
		const compiler: Service = await Compiler.Instance.getService(folder);

		compiler.enabled(true);
		try {
			globalConfigObject = Compiler.interopRequireDefault(file);
		} catch (error) {
			// v4's config imports a package.
			const missing = packagesMissing(folder);
			throw missing ? new ProjectError(missing) : error;
		} finally {
			compiler.enabled(false);
		}

		const config: ExpressoConfig = globalConfigObject.default;
		return projectApi(config).api === "v5"
			? { ...config, preview: "v5" }
			: config;
	}
}

export default Compiler;
