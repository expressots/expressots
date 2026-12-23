import { stdout } from "process";
import chalk from "chalk";
import {
	printBullet,
	printError,
	printKeyValue,
	printSection,
	printSuccess,
	printWarning,
} from "../utils/cli-ui";
import {
	analyzeProject,
	type ProjectAnalysis,
} from "./analyzers/project-analyzer";
import {
	addDockerScripts,
	generateDockerfiles,
} from "./generators/dockerfile-generator";
import { generateKubernetesConfigs } from "./generators/kubernetes-generator";
import { generateDockerCompose } from "./generators/docker-compose-generator";
import {
	generateCIConfig,
	type CIPlatform,
	type CIStrategy,
} from "./generators/ci-generator";
import type { WrittenFile } from "./generators/write-file";
import { shouldCopyEnvFiles } from "./analyzers/bootstrap-analyzer";

type ContainerizeOptions = {
	target: string;
	environment: string;
	preset: string;
	analyze: boolean;
	skipCompose: boolean;
	includeCi: boolean;
	ciPlatform?: CIPlatform;
	ciStrategy?: CIStrategy;
	includeSecurityScans?: boolean;
	includeE2E?: boolean;
	/** Write files that exist again. Without it they stay as they are. */
	force?: boolean;
};

/**
 * Write the container files of a target and its environment. `package.json` is
 * the developer's, and stays as it is.
 */
export const writeContainerFiles = async (
	options: ContainerizeOptions,
): Promise<{ files: Array<WrittenFile>; analysis?: ProjectAnalysis }> => {
	printSection("🐳 ExpressoTS Containerization");

	// Step 1: Analyze project (if enabled)
	let analysis: ProjectAnalysis | undefined;
	if (options.analyze) {
		printSection("📊 Project Analysis");
		analysis = await analyzeProject();

		printKeyValue("Node version", analysis.nodeVersion);
		printKeyValue("Package manager", analysis.packageManager);
		printKeyValue("Dependencies", String(analysis.dependencies.length));
		printKeyValue("Controllers", String(analysis.controllers.length));

		if (analysis.hasLocalDependencies) {
			stdout.write("\n");
			printWarning(
				`Detected ${analysis.localDependencyPaths.length} local file dependencies`,
				"containerize",
			);
			printBullet(
				chalk.gray(
					"These will be copied into the Docker image. For production,",
				),
			);
			printBullet(
				chalk.gray("consider publishing to npm registry instead."),
			);
		}

		printBootstrapAnalysis(analysis);
	}

	// Step 2: Generate based on target. Compose names the Dockerfile it builds
	// by its path, so that one is written with it.
	const files = await generateDockerfiles(options, analysis);
	if (options.target === "kubernetes" || options.target === "k8s") {
		files.push(...(await generateKubernetesConfigs(options, analysis)));
	} else if (options.target === "compose" || !options.skipCompose) {
		files.push(...(await generateDockerCompose(options, analysis)));
	}

	// Step 3: Generate CI/CD config (if requested)
	if (options.includeCi) {
		files.push(...(await generateCIConfig(options, analysis)));
	}

	return { files, analysis };
};

export const containerizeProject = async (
	options: ContainerizeOptions,
): Promise<void> => {
	try {
		const { files, analysis } = await writeContainerFiles(options);
		if (analysis?.hasLocalDependencies) {
			files.push(
				...addDockerScripts(analysis.packageManager, options.force),
			);
		}
		printOutcome(files);
		if (files.some(({ result }) => result !== "kept")) {
			printNextSteps(files, analysis);
		}
		stdout.write("\n");
	} catch (error) {
		printError(
			`Containerization failed: ${error instanceof Error ? error.message : String(error)}`,
			"containerize",
		);
		throw error;
	}
};

/** Say what was written and what was kept, and how to write that again. */
function printOutcome(files: Array<WrittenFile>): void {
	const names = (result: WrittenFile["result"]): string =>
		files
			.filter((file) => file.result === result)
			.map(({ name }) => name)
			.join(", ");
	const [created, replaced, kept] = [
		names("created"),
		names("replaced"),
		names("kept"),
	];

	stdout.write("\n");
	printSuccess(
		created || replaced
			? "Container configuration written"
			: "Nothing to write: every file exists",
		"containerize",
	);

	printSection("📋 Summary");
	if (created) printBullet(`Created: ${created}`);
	if (replaced) printBullet(`Replaced: ${replaced}`);
	if (!kept) return;

	printBullet(`Kept as they were: ${kept}`);
	for (const old of files.filter(({ result }) => result === "kept")) {
		const partners = files
			.filter(
				(file) =>
					file.result === "created" &&
					(file.uses?.includes(old.name) ||
						old.uses?.includes(file.name)),
			)
			.map(({ name }) => name);
		if (partners.length === 0) continue;
		printWarning(
			`${old.name} was kept and may not fit the new ${partners.join(", ")}: compare the ports, stages and file names in them.`,
			"containerize",
		);
	}
	printWarning(
		"Files were kept. To write them again, and lose the changes in them, add --force.",
		"containerize",
	);
}

function printNextSteps(
	files: Array<WrittenFile>,
	analysis?: ProjectAnalysis,
): void {
	const names = files.map(({ name }) => name);
	const find = (production: string, start: string): string | undefined =>
		names.includes(production)
			? production
			: names.find((name) => name.startsWith(start));
	const dockerfile = find("Dockerfile", "Dockerfile.");
	const compose = find("docker-compose.yml", "docker-compose.");

	printSection("📖 Next steps");
	printBullet("Review the files, and edit them to fit your needs");
	if (analysis?.hasLocalDependencies) {
		printBullet(
			`Run setup: ${chalk.cyan("node docker-setup.js")}, which copies local dependencies to .docker-deps/ for the build`,
		);
	}
	printBullet(
		`Build: ${chalk.cyan(`docker build ${dockerfile === "Dockerfile" ? "" : `-f ${dockerfile} `}-t myapp .`)}`,
	);
	if (compose) {
		printBullet(
			`Run: ${chalk.cyan(`docker compose ${compose === "docker-compose.yml" ? "" : `-f ${compose} `}up`)}`,
		);
	}
	if (dockerfile === "Dockerfile") {
		printBullet(`Optimize: ${chalk.cyan("expressots profile container")}`);
	}
}

/**
 * Print bootstrap configuration analysis and recommendations
 */
function printBootstrapAnalysis(analysis: ProjectAnalysis): void {
	const bootstrapConfig = analysis.bootstrapConfig;

	if (!bootstrapConfig.hasEnvFileConfig) {
		return; // No env file config, nothing to warn about
	}

	printSection("📋 Bootstrap Configuration");

	// Show detected env file config
	if (bootstrapConfig.skipFileLoading || bootstrapConfig.ciMode) {
		printSuccess("Container-ready configuration detected", "bootstrap");
		printBullet(
			chalk.gray(
				`Using ${bootstrapConfig.skipFileLoading ? "skipFileLoading" : "ciMode"} mode`,
			),
		);
		return;
	}

	// Check if env files are needed
	const copyEnvFiles = shouldCopyEnvFiles(bootstrapConfig);

	if (copyEnvFiles) {
		printWarning("Environment file configuration detected", "bootstrap");

		if (bootstrapConfig.existingEnvFiles.length > 0) {
			printBullet(chalk.bold("Existing env files:"));
			bootstrapConfig.existingEnvFiles.forEach((file) => {
				printBullet(chalk.green(`  ✓ ${file}`));
			});
		}

		if (bootstrapConfig.missingEnvFiles.length > 0) {
			printBullet(chalk.bold("Missing env files:"));
			bootstrapConfig.missingEnvFiles.forEach((file) => {
				printBullet(chalk.red(`  ✗ ${file}`));
			});
		}

		if (bootstrapConfig.requiredVariables.length > 0) {
			printBullet(chalk.bold("Required variables:"));
			bootstrapConfig.requiredVariables.forEach((varName) => {
				printBullet(chalk.yellow(`  • ${varName}`));
			});
		}
	}

	// Show recommendations
	if (bootstrapConfig.recommendations.length > 0) {
		printSection("💡 Recommendations");
		bootstrapConfig.recommendations.forEach((rec) => {
			printBullet(rec);
		});
	}

	// Special warning for missing required env files
	if (!bootstrapConfig.isContainerReady) {
		stdout.write("\n");
		printError("Container may fail to start!", "bootstrap");
		printBullet(
			chalk.gray(
				"The bootstrap configuration requires env files that are missing.",
			),
		);
		printBullet(chalk.gray("Options:"));
		printBullet(
			chalk.gray("  1. Create the missing env files before building"),
		);
		printBullet(
			chalk.gray("  2. Update bootstrap to use skipFileLoading: true"),
		);
		printBullet(
			chalk.gray("  3. Set environment variables in docker-compose.yml"),
		);
	}
}
