import { existsSync } from "node:fs";
import path from "path";
import { RegisterOptions, Service } from "ts-node";
import { ExpressoConfig } from "@expressots/shared";
import { printError } from "./cli-ui";
import { projectApi } from "./project-api";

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

	async getService(): Promise<Service> {
		const tsnode = await import("ts-node");
		const compiler: Service = tsnode.register(regOpt);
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
			printError("No config file found!", "expressots.config.ts");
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
		const compiler: Service = await Compiler.Instance.getService();

		compiler.enabled(true);

		globalConfigObject = Compiler.interopRequireDefault(
			await Compiler.findConfig(process.cwd()),
		);

		compiler.enabled(false);

		const config: ExpressoConfig = globalConfigObject.default;
		return projectApi(config).api === "v5"
			? { ...config, preview: "v5" }
			: config;
	}
}

export default Compiler;
