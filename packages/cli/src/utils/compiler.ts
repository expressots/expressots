import { existsSync } from "node:fs";
import path from "path";
import { RegisterOptions, Service } from "ts-node";
import { ExpressoConfig } from "@expressots/shared";
import { printError } from "./cli-ui";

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
 * Whether the TypeScript that ts-node finds for this folder lacks the
 * JavaScript API that ts-node needs: TypeScript 7 does not have it.
 */
function lacksApi(folder: string): boolean {
	const paths = [folder, path.dirname(require.resolve("ts-node"))];
	try {
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const ts = require(require.resolve("typescript", { paths }));
		return typeof ts.sys?.fileExists !== "function";
	} catch {
		return false;
	}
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

	async getService(): Promise<Service> {
		const tsnode = await import("ts-node");
		try {
			return tsnode.register(regOpt);
		} catch (error) {
			if (!lacksApi(process.cwd())) throw error;
			// The one the CLI brings only reads the config: the project's
			// tsconfig.json and types may be written for a newer compiler.
			return tsnode.register({
				...regOpt,
				compiler: require.resolve("typescript"),
				skipProject: true,
				transpileOnly: true,
			});
		}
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

	static async loadConfig(): Promise<ExpressoConfig> {
		const compiler: Service = await Compiler.Instance.getService();

		compiler.enabled(true);

		globalConfigObject = Compiler.interopRequireDefault(
			await Compiler.findConfig(process.cwd()),
		);

		compiler.enabled(false);

		return globalConfigObject.default;
	}
}

export default Compiler;
