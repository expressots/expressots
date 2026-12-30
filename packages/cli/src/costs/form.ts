import fs from "fs";
import chalk from "chalk";
import { stripVTControlCharacters } from "node:util";
import type { CloudProvider } from "./cli";
import { printCostsWarning } from "./warning";
import { getPricing, type ProviderPricing } from "./providers";
import { getPricingManager } from "./pricing-manager";
import { ProjectError } from "../utils/project-error";

export interface CostOptions {
	provider?: CloudProvider;
	instances: number;
	cpu: number;
	memory: number;
	storage: number;
	bandwidth: number;
	hours: number;
	format: "text" | "json" | "markdown";
	output?: string;
}

export interface CostEstimate {
	provider: string;
	service: string;
	monthlyCost: number;
	breakdown: CostBreakdown;
	currency: string;
	/** The source of the prices: `local`, `remote` or `built-in`. */
	priceSource: string;
}

type Resources = Pick<
	CostOptions,
	"instances" | "cpu" | "memory" | "storage" | "bandwidth" | "hours"
>;

/** The prices in use, and the line that says where they come from. */
interface Prices {
	of(provider: CloudProvider): { pricing: ProviderPricing; source: string };
	describe(providers: CloudProvider[]): string;
}

export interface CostBreakdown {
	compute: number;
	memory?: number;
	storage: number;
	bandwidth: number;
	other: number;
}

const BUILT_IN = "built-in";

const PROVIDERS: CloudProvider[] = [
	"aws",
	"gcp",
	"azure",
	"railway",
	"render",
	"fly",
	"digitalocean",
	"heroku",
];

/**
 * The prices of every action: those of the first source that has some, and
 * the built-in ones for the providers it does not have.
 */
async function loadPrices(): Promise<Prices> {
	const manager = getPricingManager();
	const list = await manager.fetchPricing();
	const broken = manager.describeBrokenOwnFile();
	if (broken) {
		printCostsWarning(`${broken}\n  Fix: ${manager.describeOwnPrices()}`);
	}

	// Without "(cache)": the same prices have the same name every time.
	const name = manager.getLastSource()?.replace(/ \(.*$/, "") ?? BUILT_IN;
	const listed = (provider: CloudProvider): ProviderPricing | undefined =>
		list?.providers[provider];

	return {
		of: (provider) => {
			const pricing = listed(provider);
			return pricing
				? { pricing, source: name }
				: { pricing: getPricing(provider), source: BUILT_IN };
		},
		describe: (providers) => {
			const others = providers.filter((provider) => !listed(provider));
			if (!list || others.length === providers.length) {
				return `Prices: ${BUILT_IN}`;
			}
			return (
				`Prices: ${name} (v${list.version})` +
				(others.length > 0
					? `, ${BUILT_IN} for ${others.join(", ")}`
					: "")
			);
		},
	};
}

/** Print a report, or write it to the file of `--output`. */
function emit(report: string, output: string | undefined): void {
	if (output === undefined) {
		console.log(report);
		return;
	}
	try {
		fs.writeFileSync(
			output,
			`${stripVTControlCharacters(report)}\n`,
			"utf-8",
		);
	} catch (error) {
		throw new ProjectError({
			summary: `The report was not written to "${output}".`,
			why: (error as Error).message,
			fix: "Give --output a file in a folder that exists and can be written to.",
		});
	}
	console.log(chalk.green(`✓ Saved to ${output}`));
}

/**
 * Estimate costs for a specific provider, or for all without one
 */
export async function estimateCosts(options: CostOptions): Promise<void> {
	const lines = [
		chalk.cyan("\n💰 ExpressoTS Cost Estimator\n"),
		chalk.bold("Resource Configuration:"),
		`  Instances: ${options.instances}`,
		`  CPU: ${options.cpu} vCPU`,
		`  Memory: ${options.memory} GB`,
		`  Storage: ${options.storage} GB`,
		`  Bandwidth: ${options.bandwidth} GB/month`,
		`  Running Hours: ${options.hours}/month`,
		"",
	];
	const prices = await loadPrices();

	if (!options.provider) {
		emit(
			compareReport(options, prices, `${lines.join("\n")}\n`),
			options.output,
		);
		return;
	}

	const estimate = calculateEstimate(options.provider, options, prices);
	const source = prices.describe([options.provider]);
	if (options.format === "json") {
		emit(JSON.stringify(estimate, null, 2), options.output);
	} else if (options.format === "markdown") {
		emit(
			generateMarkdownReport([estimate], options, source),
			options.output,
		);
	} else {
		lines.push(...describeEstimate(estimate), source, "");
		emit(lines.join("\n"), options.output);
	}
}

/**
 * Compare costs across all providers
 */
export async function compareCosts(options: CostOptions): Promise<void> {
	emit(compareReport(options, await loadPrices()), options.output);
}

/** The estimate of every provider, the cheapest first. */
function rankProviders(
	options: CostOptions,
	prices: Prices,
): Array<{ id: CloudProvider; estimate: CostEstimate }> {
	return PROVIDERS.map((id) => ({
		id,
		estimate: calculateEstimate(id, options, prices),
	})).sort((a, b) => a.estimate.monthlyCost - b.estimate.monthlyCost);
}

function compareReport(
	options: CostOptions,
	prices: Prices,
	textBefore = "",
): string {
	const ranked = rankProviders(options, prices);
	const source = prices.describe(PROVIDERS);
	const estimates = ranked.map(({ estimate }) => estimate);
	const cheapestOf = (...ids: CloudProvider[]): CostEstimate | undefined =>
		ranked.find(({ id }) => ids.includes(id))?.estimate;

	if (options.format === "json") return JSON.stringify(estimates, null, 2);
	if (options.format === "markdown") {
		return generateMarkdownReport(estimates, options, source);
	}

	// Text format
	const lines = [
		chalk.cyan("\n📊 Cost Comparison Across Providers\n"),
		chalk.bold("Monthly Cost Estimates:"),
		"-".repeat(60),
		"Provider".padEnd(20) +
			"Service".padEnd(15) +
			"Monthly Cost".padEnd(15) +
			"Rank",
		"-".repeat(60),
	];

	let rank = 1;
	const cheapest = estimates[0].monthlyCost;

	for (const est of estimates) {
		const costDiff = est.monthlyCost - cheapest;
		const diffStr =
			costDiff > 0
				? chalk.gray(`+$${costDiff.toFixed(2)}`)
				: chalk.green("Best");

		const providerColor =
			rank === 1 ? chalk.green : rank <= 3 ? chalk.yellow : chalk.white;

		lines.push(
			providerColor(est.provider.padEnd(20)) +
				est.service.padEnd(15) +
				chalk.cyan(`$${est.monthlyCost.toFixed(2)}`.padEnd(15)) +
				diffStr,
		);
		rank++;
	}

	lines.push("-".repeat(60));
	lines.push("");

	// Show recommendations
	lines.push(chalk.bold("💡 Recommendations:"));
	lines.push(
		`  Cheapest: ${chalk.green(estimates[0].provider)} at $${estimates[0].monthlyCost.toFixed(2)}/month`,
	);

	if (estimates.length > 1) {
		const savingsVsHeroku = cheapestOf("heroku");
		if (savingsVsHeroku && savingsVsHeroku.monthlyCost > cheapest) {
			const savings = savingsVsHeroku.monthlyCost - cheapest;
			lines.push(
				`  Save ${chalk.yellow(`$${savings.toFixed(2)}/month`)} vs Heroku by switching to ${estimates[0].provider}`,
			);
		}
	}

	// PaaS vs Cloud recommendation
	const cheapestPaaS = cheapestOf(
		"railway",
		"render",
		"fly",
		"digitalocean",
		"heroku",
	);
	const cheapestCloud = cheapestOf("aws", "gcp", "azure");

	if (cheapestPaaS && cheapestCloud) {
		if (cheapestPaaS.monthlyCost < cheapestCloud.monthlyCost) {
			lines.push(
				`  For simplicity: Use ${chalk.cyan(cheapestPaaS.provider)} (PaaS)`,
			);
		} else {
			lines.push(
				`  For control: Use ${chalk.cyan(cheapestCloud.provider)} (IaaS) - ${chalk.gray("requires more setup")}`,
			);
		}
	}

	lines.push("", source, "");
	return textBefore + lines.join("\n");
}

/**
 * Suggest cost optimizations
 */
export async function optimizeCosts(options: CostOptions): Promise<void> {
	console.log(chalk.cyan("\n⚡ Cost Optimization Suggestions\n"));

	const recommendations: {
		priority: string;
		title: string;
		savings: string;
		description: string;
	}[] = [];

	// Check current resource usage
	if (options.cpu > 1 && options.memory <= 2) {
		recommendations.push({
			priority: "HIGH",
			title: "Right-size CPU allocation",
			savings: "20-40%",
			description:
				"Your memory is low compared to CPU. Consider a smaller instance type.",
		});
	}

	if (options.instances > 1 && options.hours < 720) {
		recommendations.push({
			priority: "HIGH",
			title: "Use auto-scaling",
			savings: "30-50%",
			description:
				"With variable hours, auto-scaling can reduce costs during low-traffic periods.",
		});
	}

	if (options.storage > 50) {
		recommendations.push({
			priority: "MEDIUM",
			title: "Optimize storage",
			savings: "10-20%",
			description:
				"Consider using object storage (S3/GCS) for static files instead of block storage.",
		});
	}

	// Provider-specific recommendations
	if (options.provider === "heroku") {
		const prices = await loadPrices();
		const [cheapest] = rankProviders(options, prices);
		const heroku = calculateEstimate("heroku", options, prices);
		const saved = heroku.monthlyCost - cheapest.estimate.monthlyCost;
		if (saved > 0) {
			recommendations.push({
				priority: "HIGH",
				title: "Migrate from Heroku",
				savings: `$${saved.toFixed(2)}/month`,
				description:
					`${cheapest.estimate.provider} costs $${cheapest.estimate.monthlyCost.toFixed(2)}/month for these resources, Heroku $${heroku.monthlyCost.toFixed(2)}. ` +
					prices.describe(["heroku", cheapest.id]),
			});
		}
	}

	// General recommendations
	recommendations.push({
		priority: "MEDIUM",
		title: "Use reserved/committed instances",
		savings: "20-40%",
		description:
			"If your workload is predictable, commit to 1-3 year reserved instances.",
	});

	recommendations.push({
		priority: "LOW",
		title: "Enable spot/preemptible instances",
		savings: "50-80%",
		description:
			"For fault-tolerant workloads, use spot instances for significant savings.",
	});

	// Print recommendations
	for (const rec of recommendations) {
		const color =
			rec.priority === "HIGH"
				? chalk.red
				: rec.priority === "MEDIUM"
					? chalk.yellow
					: chalk.gray;

		console.log(`${color(`[${rec.priority}]`)} ${chalk.bold(rec.title)}`);
		console.log(`  Potential Savings: ${chalk.green(rec.savings)}`);
		console.log(`  ${chalk.gray(rec.description)}`);
		console.log();
	}

	// Summary
	console.log(chalk.bold("📊 Quick Wins:"));
	console.log("  1. Right-size your instances based on actual usage");
	console.log("  2. Use auto-scaling for variable workloads");
	console.log(
		"  3. Consider PaaS alternatives for simplicity + cost savings",
	);
	console.log();
}

/**
 * Show pricing information for a provider
 */
export async function showPricing(options: CostOptions): Promise<void> {
	console.log(chalk.cyan("\n📋 Cloud Provider Pricing Information\n"));

	const prices = await loadPrices();
	const providers = options.provider ? [options.provider] : PROVIDERS;
	console.log(chalk.gray(`  ${prices.describe(providers)}\n`));

	for (const provider of providers) {
		printProviderPricing(provider, prices.of(provider).pricing);
		console.log();
	}

	console.log(
		chalk.gray(
			"Note: Prices are estimates and may vary by region. Check provider websites for current pricing.",
		),
	);
	console.log(chalk.gray(getPricingManager().describeOwnPrices()));
	console.log();
}

/**
 * Calculate cost estimate for a provider
 */
function calculateEstimate(
	provider: CloudProvider,
	resources: Resources,
	prices: Prices,
): CostEstimate {
	const { pricing, source } = prices.of(provider);

	// Calculate based on provider pricing model
	const hoursRatio = resources.hours / 720; // Ratio of running hours

	let computeCost = 0;
	let memoryCost = 0;
	let otherCost = 0;
	const storageCost = resources.storage * pricing.storagePerGb;
	const bandwidthCost =
		Math.max(0, resources.bandwidth - pricing.freeBandwidth) *
		pricing.bandwidthPerGb;

	// Provider-specific calculations
	if (pricing.model === "per-hour" || pricing.model === "usage") {
		computeCost =
			resources.instances *
			resources.cpu *
			pricing.cpuPerHour *
			resources.hours;
		memoryCost =
			resources.instances *
			resources.memory *
			pricing.memoryPerGbHour *
			resources.hours;
	} else if (pricing.model === "per-month") {
		computeCost = resources.instances * pricing.basePrice * hoursRatio;
	}

	const usage = computeCost + memoryCost + storageCost + bandwidthCost;
	if (pricing.model === "usage") {
		// The plan's price, less the usage that the plan includes
		otherCost =
			pricing.basePrice - Math.min(usage, pricing.freeCredits ?? 0);
	}
	const totalCost = usage + otherCost;

	return {
		provider: provider.charAt(0).toUpperCase() + provider.slice(1),
		service: pricing.serviceName,
		monthlyCost: Math.round(totalCost * 100) / 100,
		breakdown: {
			compute: Math.round(computeCost * 100) / 100,
			memory: Math.round(memoryCost * 100) / 100,
			storage: Math.round(storageCost * 100) / 100,
			bandwidth: Math.round(bandwidthCost * 100) / 100,
			other: Math.round(otherCost * 100) / 100,
		},
		currency: "USD",
		priceSource: source,
	};
}

/**
 * The lines of a single estimate
 */
function describeEstimate({
	provider,
	service,
	breakdown,
	monthlyCost,
}: CostEstimate): string[] {
	return [
		chalk.bold(`${provider} - ${service}`),
		"-".repeat(40),
		`  Compute:   $${breakdown.compute.toFixed(2)}`,
		...(breakdown.memory
			? [`  Memory:    $${breakdown.memory.toFixed(2)}`]
			: []),
		`  Storage:   $${breakdown.storage.toFixed(2)}`,
		`  Bandwidth: $${breakdown.bandwidth.toFixed(2)}`,
		...(breakdown.other
			? [`  Base fee:  $${breakdown.other.toFixed(2)}`]
			: []),
		"-".repeat(40),
		chalk.bold.cyan(`  Total:     $${monthlyCost.toFixed(2)}/month`),
		"",
	];
}

/**
 * Print provider pricing info
 */
function printProviderPricing(
	provider: string,
	pricing: ProviderPricing,
): void {
	console.log(
		chalk.bold(`${provider.toUpperCase()} - ${pricing.serviceName}`),
	);
	console.log(`  Model: ${pricing.model}`);
	console.log(`  Base Price: $${pricing.basePrice}/month`);
	console.log(`  CPU: $${pricing.cpuPerHour}/hour`);
	console.log(`  Memory: $${pricing.memoryPerGbHour}/GB-hour`);
	console.log(`  Storage: $${pricing.storagePerGb}/GB-month`);
	console.log(
		`  Bandwidth: $${pricing.bandwidthPerGb}/GB (${pricing.freeBandwidth}GB free)`,
	);
}

/**
 * Generate markdown report
 */
function generateMarkdownReport(
	estimates: CostEstimate[],
	resources: Resources,
	source: string,
): string {
	const single = estimates.length === 1;
	let md = `# Cloud Cost ${single ? "Estimate" : "Comparison"} Report

Generated by ExpressoTS CLI

## Resource Configuration

| Resource | Value |
|----------|-------|
| Instances | ${resources.instances} |
| CPU | ${resources.cpu} vCPU |
| Memory | ${resources.memory} GB |
| Storage | ${resources.storage} GB |
| Bandwidth | ${resources.bandwidth} GB/month |
| Hours | ${resources.hours}/month |

## Cost ${single ? "Estimate" : "Comparison"}

| Provider | Service | Monthly Cost | Breakdown |
|----------|---------|--------------|-----------|
`;

	for (const est of estimates) {
		const breakdown = `Compute: $${est.breakdown.compute}, Storage: $${est.breakdown.storage}`;
		md += `| ${est.provider} | ${est.service} | **$${est.monthlyCost.toFixed(2)}** | ${breakdown} |\n`;
	}

	md += `\n${source}\n`;

	// Advice on which provider to take is for a comparison.
	if (!single) {
		md += `
## Recommendations

1. **Cheapest Option**: ${estimates[0].provider} at $${estimates[0].monthlyCost.toFixed(2)}/month
2. Consider PaaS for simplicity (Railway, Render, Fly.io)
3. Use auto-scaling for variable workloads
4. Right-size instances based on actual usage
`;
	}

	return `${md}
---
*Prices are estimates. Check provider websites for current pricing.*`;
}
