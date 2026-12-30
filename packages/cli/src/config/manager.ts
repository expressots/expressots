/**
 * Global configuration manager for ExpressoTS CLI
 * Manages user preferences stored in ~/.expressots/config.json
 */

import fs from "fs";
import path from "path";
import os from "os";
import chalk from "chalk";

/** On stderr: a command that prints JSON has stdout for itself. */
function printWarning(message: string): void {
	console.error(chalk.yellow(`Warning: ${message}`));
}

const CONFIG_DIR = path.join(os.homedir(), ".expressots");
const CONFIG_FILE = path.join(CONFIG_DIR, "config.json");

export interface PricingConfig {
	sources: ("api" | "remote" | "local")[];
	cacheTTL: number;
	customFile: string | null;
}

export interface GlobalConfig {
	pricing: PricingConfig;
}

const DEFAULT_CONFIG: GlobalConfig = {
	pricing: {
		sources: ["local"],
		cacheTTL: 21600, // 6 hours
		customFile: null,
	},
};

/**
 * The defaults until 5.0.0, as `expressots templates` of CLI 4 wrote them
 * into the file: nobody chose them, so they count as the defaults of today.
 */
const OLD_DEFAULT_PRICING = JSON.stringify({
	sources: ["api", "remote", "local"],
	cacheTTL: 21600,
	customFile: null,
});

/**
 * Returns a deep clone of the default config so callers can mutate
 * their copy without poisoning the module-level constant. A previous
 * implementation used `{ ...DEFAULT_CONFIG }` which kept the inner
 * `pricing` object shared, so `setPricingCacheTTL`
 * mutated the defaults and broke `reset()`.
 */
function freshDefaults(): GlobalConfig {
	return {
		pricing: {
			...DEFAULT_CONFIG.pricing,
			sources: [...DEFAULT_CONFIG.pricing.sources],
		},
	};
}

export class ConfigManager {
	private config: GlobalConfig;
	private configPath: string;

	constructor() {
		this.configPath = CONFIG_FILE;
		this.config = this.load();
	}

	/**
	 * Ensure config directory exists
	 */
	private ensureConfigDir(): void {
		if (!fs.existsSync(CONFIG_DIR)) {
			fs.mkdirSync(CONFIG_DIR, { recursive: true });
		}
	}

	/**
	 * Load configuration from file
	 */
	private load(): GlobalConfig {
		if (!fs.existsSync(this.configPath)) {
			return freshDefaults();
		}

		let content: string;
		try {
			content = fs.readFileSync(this.configPath, "utf-8");
		} catch (err) {
			printWarning(
				`Could not read ${this.configPath}: ${(err as Error).message}. Falling back to defaults.`,
			);
			return freshDefaults();
		}

		try {
			const loaded = JSON.parse(content);
			if (
				loaded === null ||
				typeof loaded !== "object" ||
				Array.isArray(loaded)
			) {
				printWarning(
					`${this.configPath} is not a JSON object. Falling back to defaults.`,
				);
				return freshDefaults();
			}
			return this.mergeWithDefaults(loaded);
		} catch (err) {
			printWarning(
				`${this.configPath} is not valid JSON: ${(err as Error).message}. Falling back to defaults.`,
			);
			return freshDefaults();
		}
	}

	/**
	 * Merge loaded config with defaults
	 */
	private mergeWithDefaults(loaded: Partial<GlobalConfig>): GlobalConfig {
		if (JSON.stringify(loaded.pricing) === OLD_DEFAULT_PRICING) {
			return freshDefaults();
		}
		return {
			pricing: {
				...DEFAULT_CONFIG.pricing,
				...loaded.pricing,
			},
		};
	}

	/**
	 * Save configuration to file
	 */
	save(): void {
		this.ensureConfigDir();
		fs.writeFileSync(
			this.configPath,
			JSON.stringify(this.config, null, 2),
			"utf-8",
		);
	}

	/**
	 * Get full configuration
	 */
	getConfig(): GlobalConfig {
		return { ...this.config };
	}

	/**
	 * Get pricing configuration
	 */
	getPricingConfig(): PricingConfig {
		return { ...this.config.pricing };
	}

	/**
	 * Set pricing sources
	 */
	setPricingSources(sources: ("api" | "remote" | "local")[]): void {
		this.config.pricing.sources = sources;
		this.save();
	}

	/**
	 * Set custom pricing file
	 */
	setCustomPricingFile(filePath: string | null): void {
		this.config.pricing.customFile = filePath;
		this.save();
	}

	/**
	 * Set pricing cache TTL
	 */
	setPricingCacheTTL(ttl: number): void {
		this.config.pricing.cacheTTL = ttl;
		this.save();
	}

	/**
	 * Reset all configuration to defaults
	 */
	reset(): void {
		this.config = freshDefaults();
		this.save();
	}

	/**
	 * Get config file path
	 */
	getConfigPath(): string {
		return this.configPath;
	}

	/**
	 * Get config directory path
	 */
	getConfigDir(): string {
		return CONFIG_DIR;
	}
}

// Singleton instance
let configInstance: ConfigManager | null = null;

export function getConfigManager(): ConfigManager {
	if (!configInstance) {
		configInstance = new ConfigManager();
	}
	return configInstance;
}

export function resetConfigManager(): void {
	configInstance = null;
}
