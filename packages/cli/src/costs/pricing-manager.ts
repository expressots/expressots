/**
 * Pricing Manager - the prices of the first source that has some, in the order
 * of the settings. By default the only source is "local", the person's own
 * file, which is read on every run. "api" and "remote" are asked only when the
 * settings name them; a list from the network is kept for `cacheTTL` seconds.
 * Without a source that has prices, the callers use the built-in ones.
 */

import fs from "fs";
import path from "path";
import os from "os";
import chalk from "chalk";
import type {
	PricingData,
	PricingSource,
	CloudProvider,
	ProviderPricing,
	ResourceEstimate,
	CostEstimate,
	PricingCacheEntry,
} from "./types";
import { createAPIPricingSource } from "./sources/api-source";
import { createRemoteJSONPricingSource } from "./sources/remote-json-source";
import {
	createLocalJSONPricingSource,
	LocalJSONPricingSource,
} from "./sources/local-json-source";
import { getConfigManager } from "../config";

const CACHE_DIR = path.join(os.homedir(), ".expressots", "cache");
const CACHE_FILE = path.join(CACHE_DIR, "pricing.json");
const DEFAULT_TTL = 21600; // 6 hours in seconds
const FORMAT_DOCS = "https://doc.expresso-ts.com/docs/cli/pricing";

const MODELS = ["per-hour", "per-month", "usage"];
const PRICES = [
	"basePrice",
	"cpuPerHour",
	"memoryPerGbHour",
	"storagePerGb",
	"bandwidthPerGb",
	"freeBandwidth",
] as const;

/** What keeps a price list from being used, or `undefined`. */
function pricingFault(data: PricingData | null): string | undefined {
	if (!data?.version) return '"version" is missing';
	const providers = Object.entries(data.providers ?? {});
	if (providers.length === 0) return '"providers" has no provider';
	for (const [name, pricing] of providers) {
		if (typeof pricing?.serviceName !== "string") {
			return `${name}.serviceName is not a text`;
		}
		if (!MODELS.includes(pricing.model)) {
			return `${name}.model is none of ${MODELS.join(", ")}`;
		}
		const field = PRICES.find((key) => !Number.isFinite(pricing[key]));
		if (field) return `${name}.${field} is not a number`;
	}
	return undefined;
}

export interface PricingManagerConfig {
	sources?: ("api" | "remote" | "local")[];
	cacheTTL?: number;
	customLocalFile?: string;
}

export class PricingManager {
	private sources: PricingSource[] = [];
	private cacheTTL: number;
	private cachedData: PricingCacheEntry | null = null;
	private lastSource: string | null = null;
	private failures: { source: string; reason: string }[] = [];

	constructor(config?: PricingManagerConfig) {
		const globalConfig = getConfigManager().getPricingConfig();
		const sourcesToUse = config?.sources || globalConfig.sources;
		this.cacheTTL =
			config?.cacheTTL || globalConfig.cacheTTL || DEFAULT_TTL;

		// Initialize sources based on configuration
		for (const source of sourcesToUse) {
			switch (source) {
				case "api":
					this.sources.push(createAPIPricingSource());
					break;
				case "remote":
					this.sources.push(createRemoteJSONPricingSource());
					break;
				case "local":
					this.sources.push(
						createLocalJSONPricingSource(
							config?.customLocalFile ||
								globalConfig.customFile ||
								undefined,
						),
					);
					break;
			}
		}
	}

	/**
	 * Ensure cache directory exists
	 */
	private ensureCacheDir(): void {
		if (!fs.existsSync(CACHE_DIR)) {
			fs.mkdirSync(CACHE_DIR, { recursive: true });
		}
	}

	/**
	 * The list that is kept, from memory or from the disk. The person's own
	 * file is never kept; an entry of it is from an older CLI.
	 */
	private loadCache(): PricingCacheEntry | null {
		if (this.cachedData && this.isFresh(this.cachedData)) {
			return this.cachedData;
		}
		try {
			if (!fs.existsSync(CACHE_FILE)) {
				return null;
			}

			const content = fs.readFileSync(CACHE_FILE, "utf-8");
			const entry: PricingCacheEntry = JSON.parse(content);

			if (this.isFresh(entry) && this.validatePricing(entry.data)) {
				return entry;
			}

			return null; // Cache expired, or from a CLI that checked less
		} catch {
			return null;
		}
	}

	private isFresh(entry: PricingCacheEntry): boolean {
		return Date.now() < entry.timestamp + this.cacheTTL * 1000;
	}

	/**
	 * Save pricing data to cache
	 */
	private saveCache(entry: PricingCacheEntry): void {
		try {
			this.ensureCacheDir();
			fs.writeFileSync(
				CACHE_FILE,
				JSON.stringify(entry, null, 2),
				"utf-8",
			);
		} catch {
			// Silently fail - cache is optional
		}
	}

	/**
	 * Fetch pricing data from sources with cascading fallback
	 */
	async fetchPricing(
		forceRefresh: boolean = false,
	): Promise<PricingData | null> {
		const kept = forceRefresh ? null : this.loadCache();

		// Try each source in order
		this.failures = [];
		for (const source of this.sources) {
			if (source.name !== "local" && source.name === kept?.source) {
				this.cachedData = kept;
				this.lastSource = `${source.name} (cache)`;
				return kept.data;
			}
			try {
				const data = await source.fetch();
				const fault = source.failure ?? pricingFault(data);
				if (data && !fault) {
					this.lastSource = source.name;
					if (source.name !== "local") {
						this.cachedData = {
							data,
							timestamp: Date.now(),
							source: source.name,
						};
						this.saveCache(this.cachedData);
					}
					return data;
				}
				const reason =
					source.failure ??
					(data &&
						`The list of "${source.name}" is not valid: ${fault}`);
				if (reason) this.failures.push({ source: source.name, reason });
			} catch (error) {
				// Continue to next source
				this.failures.push({
					source: source.name,
					reason: `"${source.name}" failed: ${(error as Error).message}`,
				});
			}
		}

		this.lastSource = null;
		return null;
	}

	/**
	 * Validate pricing data structure
	 */
	validatePricing(data: PricingData): boolean {
		return pricingFault(data) === undefined;
	}

	/**
	 * Why each source that was asked in the last fetch gave no prices
	 */
	getFailures(): string[] {
		return this.failures.map(({ reason }) => reason);
	}

	/**
	 * The person's own price list, unless the settings leave it out
	 */
	private ownFile(): LocalJSONPricingSource | undefined {
		return this.sources.find(
			(source) => source instanceof LocalJSONPricingSource,
		);
	}

	/**
	 * Where the person's own price list is, unless the settings leave it out
	 */
	getOwnPath(): string | undefined {
		return this.ownFile()?.getPath();
	}

	/**
	 * What is wrong with the person's own price list, if it is there and the
	 * last fetch could not use it
	 */
	describeBrokenOwnFile(): string | undefined {
		const own = this.ownFile();
		const failure = this.failures.find(({ source }) => source === "local");
		return own?.exists() && failure ? failure.reason : undefined;
	}

	/**
	 * Whether the person's own price list is the only source
	 */
	onlyOwnFile(): boolean {
		return this.sources.every(({ name }) => name === "local");
	}

	/**
	 * How to get prices other than the built-in ones
	 */
	describeOwnPrices(): string {
		const path = this.getOwnPath();
		if (this.describeBrokenOwnFile()) {
			return `Correct ${path}. The format: ${FORMAT_DOCS}`;
		}
		return path
			? `Put your own prices in ${path}, and check them with "expressots costs update". The format: ${FORMAT_DOCS}`
			: `Add "local" to "sources" in ${getConfigManager().getConfigPath()}, and put your own prices in a file. How: ${FORMAT_DOCS}`;
	}

	/**
	 * Get pricing for a specific provider
	 */
	async getProviderPricing(
		provider: CloudProvider,
	): Promise<ProviderPricing | null> {
		const pricing = await this.fetchPricing();
		if (!pricing) {
			return null;
		}

		return pricing.providers[provider] || null;
	}

	/**
	 * Get all provider pricing
	 */
	async getAllPricing(): Promise<Record<
		CloudProvider,
		ProviderPricing
	> | null> {
		const pricing = await this.fetchPricing();
		if (!pricing) {
			return null;
		}

		return pricing.providers;
	}

	/**
	 * Calculate monthly cost for a provider
	 */
	async calculateMonthlyCost(
		provider: CloudProvider,
		resources: ResourceEstimate,
	): Promise<CostEstimate | null> {
		const pricing = await this.getProviderPricing(provider);
		if (!pricing) {
			return null;
		}

		const hoursRatio = resources.hours / 720;
		let computeCost = 0;
		let baseCost = 0;

		switch (pricing.model) {
			case "per-hour":
				computeCost =
					resources.instances *
					(resources.cpu * pricing.cpuPerHour * resources.hours +
						resources.memory *
							pricing.memoryPerGbHour *
							resources.hours);
				break;
			case "per-month":
				baseCost = resources.instances * pricing.basePrice * hoursRatio;
				break;
			case "usage":
				baseCost = pricing.basePrice;
				computeCost =
					resources.instances *
					(resources.cpu * pricing.cpuPerHour * resources.hours +
						resources.memory *
							pricing.memoryPerGbHour *
							resources.hours);
				break;
		}

		// Storage cost
		const storageCost = resources.storage * pricing.storagePerGb;

		// Bandwidth cost (above free tier)
		const billableBandwidth = Math.max(
			0,
			resources.bandwidth - pricing.freeBandwidth,
		);
		const bandwidthCost = billableBandwidth * pricing.bandwidthPerGb;

		const totalCost = computeCost + storageCost + bandwidthCost + baseCost;

		return {
			provider,
			monthlyCost: Math.round(totalCost * 100) / 100,
			breakdown: {
				compute: Math.round(computeCost * 100) / 100,
				storage: Math.round(storageCost * 100) / 100,
				bandwidth: Math.round(bandwidthCost * 100) / 100,
				base: Math.round(baseCost * 100) / 100,
			},
			currency: "USD",
			notes: pricing.notes,
		};
	}

	/**
	 * Compare costs across all providers
	 */
	async compareCosts(resources: ResourceEstimate): Promise<CostEstimate[]> {
		const pricing = await this.fetchPricing();
		if (!pricing) {
			return [];
		}

		const estimates: CostEstimate[] = [];

		for (const provider of Object.keys(
			pricing.providers,
		) as CloudProvider[]) {
			const estimate = await this.calculateMonthlyCost(
				provider,
				resources,
			);
			if (estimate) {
				estimates.push(estimate);
			}
		}

		// Sort by cost (ascending)
		return estimates.sort((a, b) => a.monthlyCost - b.monthlyCost);
	}

	/**
	 * Update cached pricing
	 */
	async updateCache(): Promise<boolean> {
		const data = await this.fetchPricing(true);
		return data !== null;
	}

	/**
	 * Clear pricing cache
	 */
	clearCache(): void {
		this.cachedData = null;
		try {
			if (fs.existsSync(CACHE_FILE)) {
				fs.unlinkSync(CACHE_FILE);
			}
		} catch {
			// Ignore errors
		}
	}

	/**
	 * Get the source of the last fetch
	 */
	getLastSource(): string | null {
		return this.lastSource;
	}

	/**
	 * Get pricing info (version, last updated, source)
	 */
	async getInfo(): Promise<{
		version: string;
		updated: string;
		source: string | null;
		cacheAge: number | null;
	} | null> {
		const pricing = await this.fetchPricing();
		if (!pricing) {
			return null;
		}

		let cacheAge: number | null = null;
		if (this.cachedData && this.lastSource !== "local") {
			cacheAge = Math.floor(
				(Date.now() - this.cachedData.timestamp) / 1000,
			);
		}

		return {
			version: pricing.version,
			updated: pricing.updated,
			source: this.lastSource,
			cacheAge,
		};
	}

	/**
	 * Print pricing status (for CLI output)
	 */
	async printStatus(): Promise<void> {
		const info = await this.getInfo();

		console.log(chalk.bold("\nPricing System Status:\n"));

		if (info) {
			console.log(`  Version:     ${chalk.green(info.version)}`);
			console.log(`  Last Update: ${chalk.cyan(info.updated)}`);
			console.log(
				`  Source:      ${chalk.yellow(info.source || "Unknown")}`,
			);
			if (info.cacheAge !== null) {
				const hours = Math.floor(info.cacheAge / 3600);
				const minutes = Math.floor((info.cacheAge % 3600) / 60);
				console.log(`  Cache Age:   ${hours}h ${minutes}m`);
			}
		} else {
			console.log("  Source:      built-in");
			console.log(chalk.gray(`  ${this.describeOwnPrices()}`));
		}
	}

	/**
	 * Get list of available providers
	 */
	async getAvailableProviders(): Promise<CloudProvider[]> {
		const pricing = await this.fetchPricing();
		if (!pricing) {
			return [];
		}

		return Object.keys(pricing.providers) as CloudProvider[];
	}
}

// Singleton instance
let pricingManagerInstance: PricingManager | null = null;

export function getPricingManager(
	config?: PricingManagerConfig,
): PricingManager {
	if (!pricingManagerInstance) {
		pricingManagerInstance = new PricingManager(config);
	}
	return pricingManagerInstance;
}

export function resetPricingManager(): void {
	pricingManagerInstance = null;
}
