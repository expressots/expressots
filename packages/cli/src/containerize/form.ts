import fs from "fs";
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
import { getPresetConfig } from "./presets/preset-registry";
import { findRegistry, secretOptions } from "../utils/registry";
import { printOutcome, type WrittenFile } from "../utils/write-file";
import { findHealthCheck, printHealthCheck } from "./analyzers/health-check";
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

	printHealthCheck(
		files,
		analysis?.healthCheck ?? findHealthCheck(),
		"containerize",
	);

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
		printOutcome(files, "Container configuration", "containerize");
		printKeptWithSecrets(files, analysis?.packageManager ?? "npm");
		if (files.some(({ result }) => result !== "kept")) {
			printNextSteps(files, options.preset, analysis);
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

/** Whether an ignore file names a file of the root to leave it out: its last line counts. */
const leavesOut = (ignore: string, file: string): boolean =>
	ignore
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.replace(/^!?\/?(\*\*\/)?/, "") === file)
		.at(-1)
		?.startsWith("!") === false;

/** What a kept file still lets into the image, or does not know of the registry. */
function printKeptWithSecrets(
	files: Array<WrittenFile>,
	packageManager: string,
): void {
	const { secrets } = findRegistry(packageManager);
	for (const { name, result } of files) {
		if (result !== "kept" || !fs.existsSync(name)) continue;
		const ignores = name.endsWith(".dockerignore");
		if (!ignores && !/^(Dockerfile|docker-compose)/.test(name)) continue;
		const text = fs.readFileSync(name, "utf-8");
		const letsIn =
			(ignores && text.match(/^!.*\.env(?!\.example\s*$).*$/gm)) || [];
		if (letsIn.length > 0) {
			printWarning(
				`${name} was kept, and lets env files into the build: ${letsIn.map((line) => line.slice(1).trim()).join(", ")}. Delete these lines, or write it again with --force.`,
				"containerize",
			);
		}
		const kept = ignores
			? []
			: secrets.filter(({ env }) =>
					new RegExp(`^\\s*(ARG|ENV)\\s.*\\b${env}\\b`, "m").test(
						text,
					),
				);
		if (kept.length > 0) {
			printWarning(
				`${name} was kept, and names ${kept.map(({ env }) => env).join(" and ")} as ARG or ENV, which an image keeps. Take it from a secret, or write the file again with --force.`,
				"containerize",
			);
		}
		const missing = secrets
			.map(({ id, file }) => (ignores ? file : id))
			.filter(
				(word) =>
					word &&
					!(ignores ? leavesOut(text, word) : text.includes(word)),
			);
		if (missing.length > 0) {
			printWarning(
				`${name} was kept, and does not ${ignores ? `leave out ${missing.join(" and ")}, so the token in it comes into the image` : `have the secret ${missing.join(" and ")} for the registry`}. Write it again with --force.`,
				"containerize",
			);
		}
	}
}

function printNextSteps(
	files: Array<WrittenFile>,
	preset: string,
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
	const { secrets, withoutToken } = findRegistry(
		analysis?.packageManager ?? "npm",
	);
	const variables = secrets.filter(({ file }) => !file);
	const required = variables.filter(({ optional }) => !optional);
	const optional = variables.filter((secret) => secret.optional);
	if (required.length > 0) {
		printBullet(
			`Set ${required.map(({ env }) => env).join(" and ")} in the shell: the build reads it for the registry, and the image does not keep it`,
		);
	}
	if (optional.length > 0) {
		printBullet(
			`Optional: ${optional.map(({ env }) => env).join(" and ")}. The build reads it for the registry when it is set in the shell, and works without it`,
		);
	}
	if (withoutToken.length > 0) {
		printBullet(
			`If ${withoutToken.join(" or ")} asks for a token: name it as a variable beside the registry in the project's own settings, such as \${NPM_TOKEN}, and run this again with --force`,
		);
	}
	const options = `${secretOptions(secrets)}${dockerfile === "Dockerfile" ? "" : `-f ${dockerfile} `}`;
	const { platforms } = getPresetConfig(preset);
	printBullet(`Build: ${chalk.cyan(`docker build ${options}-t myapp .`)}`);
	if (platforms) {
		printBullet(
			`Build for each platform: ${chalk.cyan(`docker buildx build --platform ${platforms} ${options}-t registry/myapp --push .`)}`,
		);
	}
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
