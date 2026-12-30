import { Argv, CommandModule } from "yargs";
import chalk from "chalk";
import {
	estimateCosts,
	compareCosts,
	optimizeCosts,
	showPricing,
} from "./form";
import { getPricingManager } from "./pricing-manager";
import { printCostsWarning } from "./warning";
import { printError, printSection } from "../utils/cli-ui";
import { ProjectError } from "../utils/project-error";

type CommandModuleArgs = Record<string, never>;

export type CloudProvider =
	| "aws"
	| "gcp"
	| "azure"
	| "railway"
	| "render"
	| "fly"
	| "digitalocean"
	| "heroku";

const costsCommand = (): CommandModule<CommandModuleArgs, any> => {
	return {
		command: "costs <action>",
		describe: "Estimate and compare cloud deployment costs.",
		aliases: ["cost", "pricing"],
		builder: (yargs: Argv): Argv => {
			yargs.positional("action", {
				choices: [
					"estimate",
					"compare",
					"optimize",
					"pricing",
					"update",
					"info",
				] as const,
				describe: "Action to perform",
				type: "string",
				demandOption: true,
			});

			yargs.option("provider", {
				choices: [
					"aws",
					"gcp",
					"azure",
					"railway",
					"render",
					"fly",
					"digitalocean",
					"heroku",
				] as const,
				describe: "Cloud provider",
				type: "string",
				alias: "p",
			});

			yargs.option("service", {
				choices: [
					"ecs",
					"eks",
					"lambda",
					"cloudrun",
					"gke",
					"aci",
					"aks",
					"web-service",
				] as const,
				describe:
					"Has no effect: the prices have one service per provider",
				type: "string",
				alias: "s",
			});

			yargs.option("instances", {
				describe: "Number of instances/replicas",
				type: "number",
				alias: "i",
				default: 1,
			});

			yargs.option("cpu", {
				describe: "CPU cores/vCPUs per instance",
				type: "number",
				alias: "c",
				default: 1,
			});

			yargs.option("memory", {
				describe: "Memory in GB per instance",
				type: "number",
				alias: "m",
				default: 1,
			});

			yargs.option("storage", {
				describe: "Storage in GB",
				type: "number",
				default: 10,
			});

			yargs.option("bandwidth", {
				describe: "Expected bandwidth in GB/month",
				type: "number",
				default: 100,
			});

			yargs.option("region", {
				describe: "Has no effect: the prices have no regions",
				type: "string",
				alias: "r",
			});

			yargs.option("hours", {
				describe: "Expected running hours per month",
				type: "number",
				default: 720, // 24 * 30
			});

			yargs.option("format", {
				choices: ["text", "json", "markdown"] as const,
				describe:
					"Output format of estimate and compare (default: text)",
				type: "string",
			});

			yargs.option("output", {
				describe: "Write the report of estimate and compare to a file",
				type: "string",
				alias: "o",
			});

			return yargs;
		},
		handler: async (argv) => {
			const {
				action,
				provider,
				service,
				instances,
				cpu,
				memory,
				storage,
				bandwidth,
				region,
				hours,
				format,
				output,
			} = argv;

			const options = {
				provider: provider as CloudProvider | undefined,
				instances,
				cpu,
				memory,
				storage,
				bandwidth,
				hours,
				format: (format ?? "text") as "text" | "json" | "markdown",
				output,
			};

			// They stay accepted, so that scripts which name them go on.
			const noEffect = (option: string, why: string): void =>
				printCostsWarning(`--${option} has no effect: ${why}.`);
			if (region !== undefined) {
				noEffect("region", "the prices have no regions");
			}
			if (service !== undefined) {
				noEffect("service", "the prices have one service per provider");
			}
			if (action !== "estimate" && action !== "compare") {
				const why = `"costs ${action}" only prints text`;
				if (options.format !== "text") noEffect("format", why);
				if (output !== undefined) noEffect("output", why);
			}

			switch (action) {
				case "estimate":
					await estimateCosts(options);
					break;
				case "compare":
					await compareCosts(options);
					break;
				case "optimize":
					await optimizeCosts(options);
					break;
				case "pricing":
					await showPricing(options);
					break;
				case "update":
					await updatePricingData();
					break;
				case "info":
					await showPricingInfo();
					break;
				default:
					printError(`Unknown action: ${action}`, "costs");
					process.exit(1);
			}
		},
	};
};

/**
 * Ask the sources of the settings again, and check the person's own file
 */
async function updatePricingData(): Promise<void> {
	const manager = getPricingManager();
	const onlyOwn = manager.onlyOwnFile();
	printSection(
		onlyOwn
			? "🔎 Checking Your Own Prices..."
			: "🔄 Updating Pricing Data...",
	);

	manager.clearCache();
	const list = await manager.fetchPricing(true);
	const failures = manager.getFailures();

	if (!list) {
		const summary = !onlyOwn
			? "No prices were updated."
			: manager.describeBrokenOwnFile()
				? "Your own prices cannot be used."
				: "There is nothing to update: you have no prices of your own.";
		throw new ProjectError({
			summary: `${summary} The built-in prices stay in use.`,
			why:
				failures.join(". ") ||
				"None of the sources in the settings has prices.",
			fix: manager.describeOwnPrices(),
		});
	}

	if (manager.getLastSource() === "local") {
		for (const failure of failures) console.log(chalk.gray(`  ${failure}`));
		console.log(
			chalk.green(
				`✓ Nothing to update: ${manager.getOwnPath()} (v${list.version}) is valid, and is read on every run.`,
			),
		);
	} else {
		console.log(chalk.green(`✓ Pricing data updated`));
		console.log(chalk.gray(`  Source: ${manager.getLastSource()}`));
	}
	console.log();
}

/**
 * Show pricing system info
 */
async function showPricingInfo(): Promise<void> {
	const manager = getPricingManager();
	await manager.printStatus();

	const providers = await manager.getAvailableProviders();
	if (providers.length > 0) {
		console.log(chalk.bold("\nAvailable Providers:"));
		console.log(`  ${providers.join(", ")}`);
	}
	console.log();
}

export { costsCommand };
