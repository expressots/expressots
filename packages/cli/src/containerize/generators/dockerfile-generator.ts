import fs from "fs";
import path from "path";
import { stdout } from "process";
import chalk from "chalk";
import { corepackSetup, packageManagerSetup } from "../../cicd/package-manager";
import { DEFAULT_NODE } from "../analyzers/node-version";
import type { ProjectAnalysis } from "../analyzers/project-analyzer";
import { getPresetConfig, type PresetConfig } from "../presets/preset-registry";
import { printBullet, printSection, printWarning } from "../../utils/cli-ui";
import {
	shouldCopyEnvFiles,
	getEnvFileForEnvironment,
	type BootstrapConfig,
} from "../analyzers/bootstrap-analyzer";
import {
	findHealthCheck,
	healthCheckInstruction,
} from "../analyzers/health-check";
import { detectBuild, type Build } from "../analyzers/entry-point";
import {
	copyInstruction,
	imageNameOf,
	isWritablePath,
	PATH_RULE,
	unusable,
	writablePath,
} from "../../utils/project-values";
import { writeProjectFile, type WrittenFile } from "../../utils/write-file";

type GeneratorOptions = {
	environment: string;
	preset: string;
	/** Write files that exist again. */
	force?: boolean;
	[key: string]: any;
};

/** The Dockerfile of an environment, which its compose file builds. */
export function dockerfileOf(environment: string): string {
	return environment === "production"
		? "Dockerfile"
		: `Dockerfile.${environment}`;
}

/** Docker reads it for that Dockerfile, in place of `.dockerignore`. */
const DEVELOPMENT_IGNORE = `${dockerfileOf("development")}.dockerignore`;

/** The Dockerfile that a pipeline builds and Kubernetes runs the image of. */
export function deployedDockerfile(environment: string): string {
	return dockerfileOf(environment === "staging" ? "staging" : "production");
}

export async function generateDockerfiles(
	options: GeneratorOptions,
	analysis?: ProjectAnalysis,
): Promise<Array<WrittenFile>> {
	const preset = getPresetConfig(options.preset);

	printSection(
		`📝 Generating Dockerfile${options.environment !== "all" ? `.${options.environment}` : "s"}`,
	);

	// The pipeline builds `Dockerfile`, and Kubernetes runs its image: beside
	// them, development needs it too.
	const needsProduction =
		options.environment === "development" &&
		(options.includeCi ||
			options.target === "kubernetes" ||
			options.target === "k8s");
	const environments =
		options.environment === "all" || needsProduction
			? ["development", "production"]
			: [options.environment];
	const { force } = options;
	// Before the first file, so that an error leaves none behind.
	// A Dockerfile that is kept needs nothing of it.
	const build = environments.some(
		(env) =>
			isProductionLikeEnv(env) &&
			(force || !fs.existsSync(dockerfileOf(env))),
	)
		? detectBuild()
		: undefined;
	if (build?.outDir === "." && preset.multiStage !== false) {
		throw new Error(
			`${unusable(".", build.place)} It is the project's own folder, and the image gets the build alone: name a folder for it, such as "dist".`,
		);
	}
	const { unusableEnvFiles = [], mainFile } = analysis?.bootstrapConfig ?? {};
	for (const file of unusableEnvFiles) {
		printWarning(
			`${unusable(file, `an env file in ${mainFile}`)} It is left out, so the application does not find it in the container. ${PATH_RULE}`,
			"containerize",
		);
	}
	const files: Array<WrittenFile> = [];

	for (const env of environments) {
		files.push(
			await writeProjectFile(
				dockerfileOf(env),
				() =>
					generateDockerfileContent(
						env,
						preset,
						analysis,
						isProductionLikeEnv(env) ? build : undefined,
					),
				{ force, uses: [".dockerignore", "docker-setup.js"] },
			),
		);
	}

	files.push(
		await writeProjectFile(
			".dockerignore",
			() => generateDockerignoreContent(analysis),
			{ force },
		),
	);

	// Not beside a Dockerfile.development that was kept: its build stays as it is.
	const unread = findUnreadInDevelopment(analysis?.bootstrapConfig);
	const development = files.find(
		({ name }) => name === dockerfileOf("development"),
	);
	if (unread.length > 0 && development && development.result !== "kept") {
		files.push(
			await writeProjectFile(
				DEVELOPMENT_IGNORE,
				() => generateDevelopmentIgnore(unread),
				{ force },
			),
		);
	}

	// Generate helper script for local dependencies ONLY if needed
	// This is a temporary solution for unpublished packages
	if (analysis?.hasLocalDependencies) {
		files.push(
			await writeProjectFile(
				"docker-setup.js",
				() =>
					generateDockerSetupScriptNode(
						analysis.packageManager ?? "npm",
					),
				{ force, note: " (for local dependencies)" },
			),
		);

		stdout.write("\n");
		printWarning(
			".docker-deps/ and package.docker.json are temporary solutions for local file dependencies. Once packages are published to npm, you can remove these and use a simpler Dockerfile.",
			"containerize",
		);
	}
	return files;
}

/**
 * Production-like environments share the multi-stage / prune /
 * baked-image Dockerfile shape. The only thing that differs is
 * `NODE_ENV` (which apps may inspect for behavior switches).
 */
function isProductionLikeEnv(env: string): boolean {
	return env === "production" || env === "staging";
}

function generateDockerfileContent(
	environment: string,
	preset: PresetConfig,
	analysis: ProjectAnalysis | undefined,
	build: Build | undefined,
): string {
	const nodeVersion = nodeVersionFor(preset, environment, analysis);
	const packageManager = analysis?.packageManager || "npm";
	const port = analysis?.port || 3000;

	if (!build) {
		return generateDevelopmentDockerfile(
			nodeVersion,
			packageManager,
			port,
			preset,
			analysis,
		);
	}

	return generateProductionDockerfile(
		nodeVersion,
		packageManager,
		port,
		preset,
		analysis,
		build,
		environment,
	);
}

/** The first Node version that keeps compiled code on disk. */
const COMPILE_CACHE_NODE = 22;

/** The Node version of an image, with a warning where the preset needs more. */
function nodeVersionFor(
	preset: PresetConfig,
	environment: string,
	analysis?: ProjectAnalysis,
): string {
	const version = analysis?.nodeVersion || DEFAULT_NODE;
	if (
		!preset.compileCache ||
		!isProductionLikeEnv(environment) ||
		Number(version) >= COMPILE_CACHE_NODE
	) {
		return version;
	}
	printWarning(
		`The fast-startup preset needs Node ${COMPILE_CACHE_NODE}, and engines.node in package.json asks for ${version}: this image starts no faster than the standard one.`,
		"containerize",
	);
	return version;
}

function generateDevelopmentDockerfile(
	nodeVersion: string,
	packageManager: string,
	port: number,
	preset: PresetConfig,
	analysis?: ProjectAnalysis,
): string {
	// Bun projects use the official oven/bun image so `bun run dev` works
	// without a separate `npm install -g bun` step.
	const baseImage =
		packageManager === "bun"
			? "oven/bun:1-alpine"
			: resolveBaseImage(preset, nodeVersion);
	const hasLocalDeps = analysis?.hasLocalDependencies ?? false;
	const localDepCopies = hasLocalDeps
		? generateLocalDependencyCopies(packageManager)
		: "";

	// Bootstrap config analysis for env files
	const bootstrapConfig = analysis?.bootstrapConfig;
	const copyEnvFiles = bootstrapConfig && shouldCopyEnvFiles(bootstrapConfig);
	const envFileCopies = copyEnvFiles
		? generateEnvFileCopies(bootstrapConfig!, "development")
		: "";
	const envFileNote = copyEnvFiles
		? "\n# Note: Environment files are copied based on bootstrap configuration"
		: "";

	// Package file handling - use package.docker.json for local deps
	const packageCopySection = hasLocalDeps
		? `# Copy package files (use Docker-modified version for local dependencies)
COPY package.docker.json ./package.json`
		: `# Copy package files
COPY package*.json ./`;

	// Install command - lockfile-based installs can't resolve `file:`
	// paths recorded by the host, so for local deps we drop down to the
	// loose install for whichever PM is in use.
	const installCommand = hasLocalDeps
		? `# Install dependencies (lockfile-free install for local file dependencies)
${getLocalDepsInstallCommand(packageManager)}`
		: getInstallCommand(
				packageManager,
				false,
				analysis?.yarnBerry ?? false,
			);

	// Make the package manager available. Bun needs no setup: the base
	// image is oven/bun, and the CLI build step runs `bunx tsc` (no
	// Node/npm required).
	const pmSetup =
		packageManager === "bun"
			? ""
			: getPackageManagerSetup(
					packageManager,
					analysis?.yarnBerry ?? false,
				);

	// Lockfile COPY is omitted for local file deps: the host lockfile
	// pins `file:` paths that don't exist inside the container.
	const lockfileCopy = hasLocalDeps
		? ""
		: getLockfileCopyLine(packageManager, analysis);

	const nativeDepsSetup = getNativeDepsSetup(
		analysis,
		isAlpineImage(baseImage),
	);

	return `# Development Dockerfile
# Generated by ExpressoTS CLI${hasLocalDeps ? "\n# Note: This project uses local file dependencies" : ""}${envFileNote}

FROM ${baseImage}

# Set working directory
WORKDIR /app
${nativeDepsSetup ? `\n${nativeDepsSetup}\n` : ""}${pmSetup ? `\n${pmSetup}\n` : ""}
${packageCopySection}
${lockfileCopy}
${localDepCopies}

${installCommand}

# Copy source code
COPY . .
${envFileCopies}

# Expose port and debug port
EXPOSE ${port}
EXPOSE 9229

# Set environment
ENV NODE_ENV=development
ENV PORT=${port}

# Start with hot reload
${getCmdScript(packageManager, "dev")}
`;
}

/**
 * Generate COPY commands for environment files based on bootstrap config
 */
function generateEnvFileCopies(
	bootstrapConfig: import("../analyzers/bootstrap-analyzer").BootstrapConfig,
	environment: string,
): string {
	const copies: string[] = [];
	const envFile = getEnvFileForEnvironment(bootstrapConfig, environment);

	// Only copy files that exist
	if (bootstrapConfig.existingEnvFiles.includes(envFile)) {
		copies.push(`\n# Copy environment file for ${environment}`);
		copies.push(copyInstruction(envFile, `./${envFile}`));
	}

	// Also copy .env if it exists (base configuration)
	if (
		bootstrapConfig.existingEnvFiles.includes(".env") &&
		envFile !== ".env"
	) {
		copies.push(`COPY .env ./.env`);
	}

	return copies.length > 0 ? copies.join("\n") : "";
}

function generateProductionDockerfile(
	nodeVersion: string,
	packageManager: string,
	port: number,
	preset: PresetConfig,
	analysis: ProjectAnalysis | undefined,
	build: Build,
	environment: string = "production",
): string {
	const runtimeImage = resolveBaseImage(preset, nodeVersion);
	// Bun projects use the official oven/bun image for the builder stage
	// so we don't need to `npm install -g bun`. The production stage
	// still uses a Node image since the runtime CMD is `node dist/...`.
	const builderImage =
		packageManager === "bun" ? "oven/bun:1-alpine" : runtimeImage;
	const isAlpine = isAlpineImage(runtimeImage);
	const isMultiStage = preset.multiStage !== false;
	const hasLocalDeps = analysis?.hasLocalDependencies ?? false;

	if (!isMultiStage) {
		return generateSingleStageDockerfile(
			runtimeImage,
			packageManager,
			port,
			preset,
			analysis,
			build,
			environment,
		);
	}

	// Generate local dependency copy commands (only if using local file: deps)
	const localDepCopies = hasLocalDeps
		? generateLocalDependencyCopies(packageManager)
		: "";

	// Package file handling - only use package.docker.json for local deps.
	// When local deps are present we deliberately do NOT copy the host
	// lockfile: it still references the original `file:` paths from the
	// host (e.g. `file:../expressots/...tgz`) which won't resolve inside
	// the container. npm install will recreate the lockfile from the
	// rewritten package.docker.json.
	const packageCopySection = hasLocalDeps
		? `# Copy package files (use Docker-modified version for local dependencies)
# Lockfile is intentionally omitted: the host lockfile references file:../
# paths that don't exist inside the container.
COPY package.docker.json ./package.json`
		: `# Copy package files
COPY package*.json ./`;

	// Lockfile COPY is omitted for local file deps (host lockfile pins
	// `file:` paths that don't resolve inside the container).
	const lockfileCopy = hasLocalDeps
		? ""
		: getLockfileCopyLine(packageManager, analysis);

	// Skip prune for local dependencies as lockfile paths won't resolve.
	// Otherwise use the package-manager-specific prune equivalent.
	// The build of several platforms runs once, on the machine's own. What it
	// makes is JavaScript; the dependencies may have programs, so each
	// platform installs its own.
	const installsPerPlatform = preset.platforms !== undefined;
	const pruneCommand = hasLocalDeps
		? `# Skip prune for local file dependencies (lockfile paths are from host)
# Once packages are published, you can re-enable the prune step.`
		: `# Prune devDependencies after build
${getPruneCommand(packageManager, analysis?.yarnBerry ?? false)}`;

	// Make the package manager available in the builder stage. Bun needs
	// no setup: the builder is oven/bun, and the CLI build step runs
	// `bunx tsc` (no Node/npm required).
	const pmSetup =
		packageManager === "bun"
			? ""
			: getPackageManagerSetup(
					packageManager,
					analysis?.yarnBerry ?? false,
				);

	// Native addons (e.g. better-sqlite3, bcrypt, sharp) need a C/C++
	// toolchain to compile via node-gyp. Match the builder distro.
	const nativeDepsSetup = getNativeDepsSetup(
		analysis,
		isAlpineImage(builderImage),
	);

	const manifests = `WORKDIR /app
${nativeDepsSetup ? `\n${nativeDepsSetup}\n` : ""}
${pmSetup}
${localDepCopies}

${packageCopySection}
${lockfileCopy}
`;
	const dependenciesStage = installsPerPlatform
		? `
# ============================================
# Dependencies of the image's own platform
# ============================================
FROM ${builderImage} AS dependencies

${manifests}
${hasLocalDeps ? getLocalDepsInstallCommand(packageManager) : getInstallCommand(packageManager, true, analysis?.yarnBerry ?? false)}
`
		: "";

	// Where the app must not change its files, they belong to root. The user
	// is a number there: Kubernetes cannot tell that a name is not root.
	const user = preset.locked ? "1001:1001" : "nodejs";
	const owner =
		preset.security?.enabled && !preset.locked
			? "--chown=nodejs:nodejs "
			: "";

	// Multi-stage build (default for production)
	return `# Production Dockerfile (Multi-stage)
# Generated by ExpressoTS CLI
# Preset: ${preset.name}${hasLocalDeps ? "\n# Note: This project uses local file dependencies (temporary until published)" : ""}

# ============================================
# Stage 1: Builder
# ============================================
FROM ${installsPerPlatform ? "--platform=$BUILDPLATFORM " : ""}${builderImage} AS builder

${manifests}
# Install ALL dependencies (including devDependencies for build)
${hasLocalDeps ? getLocalDepsInstallCommand(packageManager) : getInstallCommand(packageManager, false, analysis?.yarnBerry ?? false)}

# Copy source code
COPY . .

# Build application
${getRunScriptCommand(packageManager, "build")}

${installsPerPlatform ? "" : `${pruneCommand}\n`}${
		preset.trimDependencies
			? `
# Remove type declarations and source maps, which nothing reads at run time
RUN find node_modules -type f \\( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' \\) -delete
`
			: ""
	}${dependenciesStage}${preset.nodeOnly ? getNodeOnlyStage(runtimeImage) : ""}
# ============================================
# Stage 2: Production
# ============================================
FROM ${preset.nodeOnly ? "scratch\nCOPY --from=runtime / /" : `${runtimeImage}\n\n${WITHOUT_NPM}`}
${
	preset.locked && isAlpine
		? `
# Take the fixes that came after the base image
RUN apk upgrade --no-cache
`
		: ""
}${
		preset.security?.enabled
			? `
# Create non-root user for security
${getNonRootUserSetup(isAlpine)}
`
			: ""
	}
WORKDIR /app

# Copy necessary files${preset.locked ? ". They belong to root, so the app cannot change them" : ""}
${copyInstruction(`/app/${build.outDir}`, `./${build.outDir}`, `--from=builder ${owner}`)}
COPY --from=${installsPerPlatform ? "dependencies" : "builder"} ${owner}/app/node_modules ./node_modules
COPY --from=builder ${owner}/app/package*.json ./
${
	preset.compileCache
		? `
# Load the dependencies once: Node keeps their compiled code for each start.
# One that does not load without the app is skipped.
RUN mkdir .compile-cache && chown ${user} .compile-cache
ENV NODE_COMPILE_CACHE=/app/.compile-cache
`
		: ""
}${
		preset.security?.enabled
			? `
# Switch to non-root user
USER ${user}
`
			: ""
	}${preset.compileCache ? `RUN node -e "${WARM_UP}" || true\n` : ""}
# Expose port
EXPOSE ${port}

# Set environment variables
ENV NODE_ENV=${environment}
ENV PORT=${port}

${
	analysis?.hasDatabase
		? `# Database connection will be provided via environment variables
# Example: DATABASE_URL=postgresql://user:pass@host:5432/db
`
		: ""
}
${
	analysis?.hasRedis
		? `# Redis connection will be provided via environment variables
# Example: REDIS_URL=redis://host:6379
`
		: ""
}

${
	preset.healthCheck?.enabled
		? `# Health check
${healthCheckInstruction(analysis?.healthCheck ?? findHealthCheck(), port)}`
		: ""
}

# Start application
CMD ["node", ${JSON.stringify(build.entryPoint)}]
`;
}

/**
 * Loads each dependency as the project's own files do, which decides what a
 * package gives them. It stands in double quotes, in a shell.
 */
const WARM_UP =
	"const { type, dependencies = {} } = require('./package.json'); " +
	"const load = type === 'module' ? (name) => import(name) : async (name) => require(name); " +
	"Promise.allSettled(Object.keys(dependencies).map(load)).then(() => process.exit())";

/** npm, Yarn and Corepack in an official Node image. */
const NPM = `/usr/local/lib/node_modules /opt/yarn* \\
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn*`;

/** Takes npm out of an image in which nothing calls it: the app runs on node. */
const WITHOUT_NPM = `# The app starts with node alone. Take npm, Yarn and Corepack out: a weakness
# in them would be one of the image
RUN rm -rf ${NPM}`;

/**
 * The runtime image without what only a build needs. The last stage copies it
 * as one layer: a file that a layer removes still counts in the one below.
 */
function getNodeOnlyStage(runtimeImage: string): string {
	return `
# ============================================
# Node without npm, Yarn and Corepack
# ============================================
FROM ${runtimeImage} AS runtime
RUN rm -rf /usr/local/include /usr/local/share ${NPM}
`;
}

function generateSingleStageDockerfile(
	baseImage: string,
	packageManager: string,
	port: number,
	preset: PresetConfig,
	analysis: ProjectAnalysis | undefined,
	{ entryPoint }: Build,
	environment: string = "production",
): string {
	const hasLocalDeps = analysis?.hasLocalDependencies ?? false;
	const localDepCopies = hasLocalDeps
		? generateLocalDependencyCopies(packageManager)
		: "";

	// Package file handling
	const packageCopySection = hasLocalDeps
		? `# Copy package files (use Docker-modified version for local dependencies)
COPY package.docker.json ./package.json`
		: `# Copy package files
COPY package*.json ./`;

	// Lockfile COPY is omitted for local file deps (see multi-stage note).
	const lockfileCopy = hasLocalDeps
		? ""
		: getLockfileCopyLine(packageManager, analysis);

	// Make the package manager available in the image. Single-stage uses
	// a Node base image (the runtime CMD is `node`), so Bun is installed
	// globally via npm here (unlike multi-stage which uses oven/bun).
	const pmSetup = getPackageManagerSetup(
		packageManager,
		analysis?.yarnBerry ?? false,
	);

	const nativeDepsSetup = getNativeDepsSetup(
		analysis,
		isAlpineImage(baseImage),
	);

	// Single-stage shares one layer for build + runtime, so we must
	// install ALL dependencies (devDependencies like `typescript` and
	// `@expressots/cli` are needed by the build step), build, then prune
	// devDependencies to keep the final image lean.
	const installCommand = hasLocalDeps
		? getLocalDepsInstallCommand(packageManager)
		: getInstallCommand(
				packageManager,
				false,
				analysis?.yarnBerry ?? false,
			);
	const pruneCommand = hasLocalDeps
		? `# Skip prune for local file dependencies (lockfile paths are from host)
# Once packages are published, you can re-enable the prune step.`
		: `# Prune devDependencies after build
${getPruneCommand(packageManager, analysis?.yarnBerry ?? false)}`;

	return `# Production Dockerfile (Single-stage)
# Generated by ExpressoTS CLI${hasLocalDeps ? "\n# Note: This project uses local file dependencies (temporary until published)" : ""}

FROM ${baseImage}

WORKDIR /app
${nativeDepsSetup ? `\n${nativeDepsSetup}\n` : ""}${pmSetup ? `\n${pmSetup}\n` : ""}${localDepCopies}

${packageCopySection}
${lockfileCopy}

# Install ALL dependencies (including devDependencies for build)
${installCommand}

# Copy source code
COPY . .

# Build application
${getRunScriptCommand(packageManager, "build")}

${pruneCommand}

${WITHOUT_NPM}

# Expose port
EXPOSE ${port}

# Set environment
ENV NODE_ENV=${environment}
ENV PORT=${port}

# Start application
CMD ["node", ${JSON.stringify(entryPoint)}]
`;
}

/**
 * Returns the Dockerfile RUN command that installs dependencies using
 * the detected package manager. Uses the strict/frozen variant for
 * each PM so the lockfile is the source of truth (reproducible builds).
 *
 * @param productionOnly when true, omits devDependencies (used by the
 *   single-stage production Dockerfile).
 * @param yarnBerry when true, uses Yarn Berry (v2+) flags (`--immutable`,
 *   `yarn workspaces focus`) instead of Yarn Classic flags.
 */
function getInstallCommand(
	packageManager: string,
	productionOnly: boolean,
	yarnBerry: boolean = false,
): string {
	switch (packageManager) {
		case "pnpm":
			return productionOnly
				? `RUN pnpm install --prod --frozen-lockfile`
				: `RUN pnpm install --frozen-lockfile`;
		case "yarn":
			if (yarnBerry) {
				return productionOnly
					? `RUN yarn workspaces focus --production --all`
					: `RUN yarn install --immutable`;
			}
			return productionOnly
				? `RUN yarn install --production --frozen-lockfile`
				: `RUN yarn install --frozen-lockfile`;
		case "bun":
			return productionOnly
				? `RUN bun install --frozen-lockfile --production`
				: `RUN bun install --frozen-lockfile`;
		default:
			return productionOnly ? `RUN npm ci --omit=dev` : `RUN npm ci`;
	}
}

/**
 * Install dependencies in dev mode for a project that uses local
 * `file:` deps. We can't use the lockfile-based commands (`npm ci`,
 * `pnpm install --frozen-lockfile`) because the lockfile pins paths
 * from the host that don't exist inside the container, so we fall
 * back to the looser install command for whichever PM is detected.
 */
function getLocalDepsInstallCommand(packageManager: string): string {
	switch (packageManager) {
		case "pnpm":
			return `RUN pnpm install --no-frozen-lockfile`;
		case "yarn":
			return `RUN yarn install --no-immutable`;
		case "bun":
			return `RUN bun install --no-save`;
		default:
			return `RUN npm install`;
	}
}

/**
 * Returns the Dockerfile RUN command that runs an npm-style script
 * (e.g. `build`) using the detected package manager.
 */
function getRunScriptCommand(
	packageManager: string,
	scriptName: string,
): string {
	switch (packageManager) {
		case "pnpm":
			return `RUN pnpm run ${scriptName}`;
		case "yarn":
			return `RUN yarn ${scriptName}`;
		case "bun":
			return `RUN bun run ${scriptName}`;
		default:
			return `RUN npm run ${scriptName}`;
	}
}

/**
 * Returns the Dockerfile CMD instruction that runs an npm-style
 * script (e.g. `dev`) using the detected package manager.
 */
function getCmdScript(packageManager: string, scriptName: string): string {
	switch (packageManager) {
		case "pnpm":
			return `CMD ["pnpm", "run", "${scriptName}"]`;
		case "yarn":
			return `CMD ["yarn", "${scriptName}"]`;
		case "bun":
			return `CMD ["bun", "run", "${scriptName}"]`;
		default:
			return `CMD ["npm", "run", "${scriptName}"]`;
	}
}

/**
 * Returns the Dockerfile RUN command for reducing a multi-stage build
 * to production-only dependencies. Uses modern, frozen-lockfile aware
 * flags for each package manager (e.g. `npm ci --omit=dev` instead of
 * the deprecated `npm prune --production`).
 *
 * @param yarnBerry when true, uses `yarn workspaces focus` (Berry) in
 *   place of the Classic `yarn install --production`.
 */
function getPruneCommand(
	packageManager: string,
	yarnBerry: boolean = false,
): string {
	switch (packageManager) {
		case "pnpm":
			return `RUN pnpm install --prod --frozen-lockfile`;
		case "yarn":
			return yarnBerry
				? `RUN yarn workspaces focus --production --all`
				: `RUN yarn install --production --frozen-lockfile --ignore-scripts --prefer-offline`;
		case "bun":
			return `RUN bun install --frozen-lockfile --production`;
		default:
			return `RUN npm ci --omit=dev`;
	}
}

/**
 * Returns the COPY instruction(s) needed to bring the lockfile (and any
 * package-manager-specific config files) into the image before
 * installing. Emitting the lockfile is what makes the frozen installs
 * in {@link getInstallCommand} reproducible.
 */
function getLockfileCopyLine(
	packageManager: string,
	analysis?: ProjectAnalysis,
): string {
	let lines: string[];
	switch (packageManager) {
		case "pnpm": {
			lines = ["COPY pnpm-lock.yaml ./"];
			if (analysis?.hasPnpmWorkspace) {
				lines.push("COPY pnpm-workspace.yaml ./");
			}
			break;
		}
		case "yarn": {
			lines = ["COPY yarn.lock ./"];
			if (analysis?.yarnBerry) {
				// Yarn Berry keeps its config (and, when pinned via
				// `yarnPath`, its release binary) inside the repo. Both
				// are required for `yarn install` to succeed. As patterns:
				// a project that names its Yarn in package.json may have
				// neither in the repository, and COPY stops for a missing
				// name but not for a pattern that matches nothing.
				lines.push("COPY .yarnrc.ym[l] ./");
				lines.push("COPY .yar[n]/ ./.yarn/");
			}
			break;
		}
		case "bun":
			// Covers the text-based `bun.lock` (default since Bun v1.2)
			// and the legacy binary `bun.lockb`. The trailing glob keeps
			// the build working even if no lockfile is committed.
			lines = ["COPY bun.lock* ./"];
			break;
		default:
			lines = ["COPY package-lock.json* ./"];
			break;
	}

	// In a monorepo, copy each workspace package's manifest before the
	// install so a frozen install can resolve the full dependency graph
	// (and Docker can cache the install layer independent of source).
	lines.push(...getWorkspaceManifestCopyLines(analysis));

	return lines.join("\n");
}

/**
 * Returns `COPY <dir>/package.json ./<dir>/` lines for each detected
 * workspace package, so monorepo manifests land in the image before
 * dependencies are installed. Empty for single-package projects.
 */
function getWorkspaceManifestCopyLines(analysis?: ProjectAnalysis): string[] {
	if (!analysis?.workspacePackagePaths?.length) return [];
	return analysis.workspacePackagePaths.map((dir) => {
		const normalized = dir.replace(/^\.\//, "").replace(/\/+$/, "");
		writablePath(
			normalized,
			`a folder of ${analysis.hasPnpmWorkspace ? "packages in pnpm-workspace.yaml" : "workspaces in package.json"}`,
		);
		return copyInstruction(
			`${normalized}/package.json`,
			`./${normalized}/`,
		);
	});
}

/**
 * Returns the commands that install the C/C++ toolchain required by
 * native addons (node-gyp). Only emitted when the project actually has
 * native dependencies; the resulting layer is discarded anyway in
 * multi-stage builds (only the builder stage needs it).
 *
 * The package set (`python3 make g++`) is the canonical node-gyp
 * toolchain. The install command is distro-aware: Alpine images use
 * `apk`, Debian-based images use `apt-get`.
 */
function getNativeDepsSetup(
	analysis: ProjectAnalysis | undefined,
	isAlpine: boolean = true,
): string {
	if (!analysis?.hasNativeDependencies) return "";
	const comment = "# Install build tools for native addons (node-gyp)";
	if (isAlpine) {
		return `${comment}\nRUN apk add --no-cache python3 make g++`;
	}
	return (
		`${comment}\n` +
		"RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*"
	);
}

/**
 * Resolve the base image for a preset. An explicit `preset.baseImage`
 * wins (custom/community presets); otherwise combine the preset's distro
 * variant with the project's resolved Node major version to produce a
 * valid tag (`node:<major>-alpine` or `node:<major>` for Debian).
 */
function resolveBaseImage(
	preset: { baseImage?: string; baseVariant?: "alpine" | "debian" },
	nodeVersion: string,
): string {
	if (preset.baseImage) return preset.baseImage;
	const variant = preset.baseVariant ?? "alpine";
	return variant === "debian"
		? `node:${nodeVersion}`
		: `node:${nodeVersion}-alpine`;
}

/**
 * Whether a base image is Alpine-based. Used to pick the right package
 * manager (`apk` vs `apt-get`) and user-creation syntax (`adduser -S`
 * vs `useradd`). The official `oven/bun:*-alpine` images also match.
 */
function isAlpineImage(baseImage: string): boolean {
	return baseImage.includes("alpine");
}

/**
 * Returns the RUN instruction that creates a non-root `nodejs` user.
 * Alpine ships BusyBox `adduser`/`addgroup`; Debian uses
 * `useradd`/`groupadd`.
 */
function getNonRootUserSetup(isAlpine: boolean): string {
	if (isAlpine) {
		return `RUN addgroup -g 1001 -S nodejs && \\
    adduser -S nodejs -u 1001`;
	}
	return `RUN groupadd -g 1001 nodejs && \\
    useradd -m -u 1001 -g nodejs nodejs`;
}

/**
 * Returns the Dockerfile setup line(s) required to make the package
 * manager available in the image. Every official Node image has npm, and
 * npm installs the others: Node 25 dropped Corepack, Node 26 Yarn Classic.
 * For Bun-first projects the official `oven/bun` image is a better base.
 */
function getPackageManagerSetup(
	packageManager: string,
	yarnBerry: boolean = false,
): string {
	if (packageManager === "yarn" && yarnBerry)
		return `# Enable Yarn Berry via Corepack, which Node 25 and later do not have\nRUN ${corepackSetup()}`;
	const setup = packageManagerSetup(packageManager);
	switch (packageManager) {
		case "pnpm":
			return `# Install pnpm\nRUN ${setup}`;
		case "yarn":
			return `# Install Yarn, which Node 26 and later do not have\nRUN ${setup}`;
		case "bun":
			return `# Install Bun (the Node base image does not ship Bun).\n# Tip: for Bun-first projects, use the official oven/bun image as the base.\nRUN ${setup}`;
		default:
			return "";
	}
}

function generateLocalDependencyCopies(packageManager: string): string {
	return `
# Copy local dependencies, which the setup script puts in the project
# Run it first: ${getRunScriptShellInvocation(packageManager, "docker:setup")}
COPY .docker-deps/ ./.docker-deps/`;
}

/**
 * Returns the shell invocation a developer would type to run an
 * npm-style script (used in informational comments / generated
 * package.json scripts, NOT inside Dockerfile RUN/CMD).
 */
function getRunScriptShellInvocation(
	packageManager: string,
	scriptName: string,
): string {
	switch (packageManager) {
		case "pnpm":
			return `pnpm run ${scriptName}`;
		case "yarn":
			return `yarn ${scriptName}`;
		case "bun":
			return `bun run ${scriptName}`;
		default:
			return `npm run ${scriptName}`;
	}
}

/** The env files of `bootstrap()` that a container of development does not read. */
function findUnreadInDevelopment(config?: BootstrapConfig): Array<string> {
	if (!config?.readInDevelopment || !shouldCopyEnvFiles(config)) return [];
	const withLocal = (file: string): Array<string> => {
		const name = path.posix.normalize(file);
		return [name, `${name}.local`];
	};
	const read = new Set([
		...withLocal(".env"),
		...config.readInDevelopment.flatMap((environment) =>
			withLocal(getEnvFileForEnvironment(config, environment)),
		),
	]);
	const named = Object.values(config.envFiles)
		.filter((file) => isWritablePath(file) && !path.isAbsolute(file))
		.flatMap(withLocal);
	return [...new Set(named)].filter(
		(name) => !read.has(name) && !name.startsWith("../"),
	);
}

/** `.dockerignore` as it is in the project, without the env files `unread`. */
function generateDevelopmentIgnore(unread: Array<string>): string {
	return `# Docker reads this file, and not .dockerignore, for the development image.
# It is a copy of that file, and the last lines leave out what development does not read.

${fs.readFileSync(".dockerignore", "utf-8").trimEnd()}

# Env files that development does not read
${unread.join("\n")}
`;
}

function generateDockerignoreContent(analysis?: ProjectAnalysis): string {
	// Bootstrap config determines which env files should NOT be ignored
	const bootstrapConfig = analysis?.bootstrapConfig;
	const copyEnvFiles = bootstrapConfig && shouldCopyEnvFiles(bootstrapConfig);

	// Build env file exclusions based on bootstrap config
	let envFileSection = `# Environment files
.env
.env.*
!.env.example`;

	if (copyEnvFiles && bootstrapConfig) {
		// Don't ignore env files that need to be copied
		const envExclusions = bootstrapConfig.existingEnvFiles
			.filter((f) => f !== ".env.example")
			.map((f) => `!${f}`)
			.join("\n");

		if (envExclusions) {
			envFileSection = `# Environment files (some included based on bootstrap config)
.env
.env.*
!.env.example
${envExclusions}`;
		}
	}

	return `# Generated by ExpressoTS CLI

# Dependencies
node_modules/
npm-debug.log
yarn-error.log
pnpm-debug.log
.pnpm-store/
.bun/
bun-debug.log${analysis?.bunLockfileType === "text" ? "\nbun.lockb" : ""}

# Build outputs
dist/
build/
*.tsbuildinfo

${envFileSection}

# IDE
.vscode/
.idea/
*.swp
*.swo
*~

# OS
.DS_Store
Thumbs.db

# What Studio records on this machine
.studio/

# Testing
coverage/
.nyc_output/

# Git
.git/
.gitignore

# Docker
Dockerfile*
docker-compose*.yml
.dockerignore
docker-setup.js

# Documentation
README.md
docs/
*.md

# CI/CD
.github/
.gitlab-ci.yml
azure-pipelines.yml

# Misc
.editorconfig
.prettierrc
.eslintrc*
jest.config.*${analysis?.hasLocalDependencies ? "\n\n# Local dependencies (included via setup script)\n!.docker-deps/" : ""}
`;
}

/**
 * Returns the package.json field a given package manager reads for
 * forcing transitive dependency versions, plus the JS snippet that
 * writes the collected `overrides` map into it.
 *
 *   - npm / bun → top-level `overrides`
 *   - yarn (classic + Berry) → top-level `resolutions`
 *   - pnpm → nested `pnpm.overrides`
 */
function getOverridesApplyCode(packageManager: string): {
	label: string;
	code: string;
} {
	switch (packageManager) {
		case "yarn":
			return {
				label: "resolutions",
				code: "pkg.resolutions = Object.assign({}, pkg.resolutions || {}, overrides);",
			};
		case "pnpm":
			return {
				label: "pnpm.overrides",
				code: "pkg.pnpm = pkg.pnpm || {};\n  pkg.pnpm.overrides = Object.assign({}, pkg.pnpm.overrides || {}, overrides);",
			};
		default:
			return {
				label: "overrides",
				code: "pkg.overrides = Object.assign({}, pkg.overrides || {}, overrides);",
			};
	}
}

function generateDockerSetupScriptNode(packageManager: string): string {
	const { label: overridesLabel, code: overridesApplyCode } =
		getOverridesApplyCode(packageManager);
	return `#!/usr/bin/env node
// Docker setup script for local dependencies
// Generated by ExpressoTS CLI
//
// Puts every \`file:\` dependency of package.json in .docker-deps, and writes a
// package.docker.json that names them there. Run it again after a change.

// Neither require nor import: this file runs in a CommonJS and in an ES module project.
const load = (name) => process.getBuiltinModule(name);
const fs = load('node:fs');
const os = load('node:os');
const path = load('node:path');
const { execFileSync, spawnSync } = load('node:child_process');

const depsDir = '.docker-deps';

// What git ignores in a package's folder, but the built files that its
// package.json names to run: they are often ignored too.
const BUILT = /\\.([cm]?js|d\\.[cm]?ts|map|node|wasm)$/;
const ignoredByGit = (folder, own) => {
  if (own.files) return []; // npm packs these alone
  const git = spawnSync(
    'git',
    ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'],
    { cwd: folder, encoding: 'utf-8', maxBuffer: 2 ** 28, env: { ...process.env, LC_ALL: 'C' } },
  );
  if (git.error || git.status !== 0) {
    if (!/not a git repository/.test(git.stderr)) {
      console.log('    All files are packed: git could not say which it ignores. ' + (git.error?.message || git.stderr));
    }
    return [];
  }
  const ignored = git.stdout.split('\\0').filter(Boolean);
  if (ignored.includes('./')) return []; // the folder itself: git says nothing of its files

  const runs = [];
  const add = (value) => {
    if (typeof value === 'string') runs.push(path.posix.normalize(value));
    else if (value) Object.values(value).forEach(add);
  };
  [own.main || 'index.js', own.module, own.browser, own.types, own.typings, own.bin, own.exports, own.imports].forEach(add);

  // The whole of an ignored folder with one of them in it; and where they are
  // ignored one by one, the built files beside and below them.
  const folders = ignored.filter((entry) => entry.endsWith('/') && runs.some((file) => (file + '/').startsWith(entry)));
  for (const file of runs) {
    const isIgnored = file.includes('*') || ignored.includes(file) || ignored.includes(file + '.js');
    if (isIgnored) folders.push(path.posix.dirname(file) + '/');
  }
  const isKept = (entry) =>
    folders.some((kept) => {
      const isIn = kept === './' || entry.startsWith(kept);
      return isIn && (ignored.includes(kept) || BUILT.test(entry));
    });
  return ignored.filter((entry) => !isKept(entry));
};

// A folder is packed, so that it installs as a published package does. Its
// .gitignore is left out: npm would leave the built files out for it.
const LEFT_OUT = /^(node_modules|\\.git|\\.gitignore|\\.env(\\..*)?)$/;
const packFolder = (name, folder, target) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'docker-setup-'));
  try {
    const copy = path.join(temp, 'package');
    const own = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf-8'));
    const ignored = ignoredByGit(folder, own).filter((entry) => !LEFT_OUT.test(path.basename(entry)));
    if (ignored.length > 0) {
      console.log('    Left out, as git ignores them: ' + ignored.slice(0, 5).join(', ') + (ignored.length > 5 ? ' and ' + (ignored.length - 5) + ' more' : ''));
      console.log('    A package that needs one of them names it in "files" of its package.json.');
    }
    const leftOut = new Set(ignored.map((entry) => path.join(folder, entry.replace(/\\/$/, ''))));
    fs.cpSync(folder, copy, {
      recursive: true,
      dereference: true,
      filter: (file) => file === folder || !(LEFT_OUT.test(path.basename(file)) || leftOut.has(file)),
    });
    // npm packs nothing without them, which a private package may lack.
    fs.writeFileSync(path.join(copy, 'package.json'), JSON.stringify({ name, version: '0.0.0', ...own }));
    execFileSync('npm', ['pack', '--ignore-scripts', '--loglevel=error', '--pack-destination', '..'], {
      cwd: copy,
      stdio: ['ignore', 'ignore', 'inherit'],
      shell: process.platform === 'win32',
    });
    const packed = fs.readdirSync(temp).find((name) => name.endsWith('.tgz'));
    fs.copyFileSync(path.join(temp, packed), target);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
};

console.log('Setting up local dependencies for Docker build...');
fs.mkdirSync(depsDir, { recursive: true });
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf-8'));

// Published tarballs of local packages have their own \`file:../...\` paths in
// them. Without ${overridesLabel}, the package manager would look for those
// in the container, where they are not.
const overrides = {};

for (const group of [pkg.dependencies, pkg.devDependencies]) {
  for (const [name, version] of Object.entries(group || {})) {
    if (typeof version !== 'string' || !version.startsWith('file:')) continue;
    const source = path.resolve(version.slice('file:'.length));
    try {
      const isFolder = fs.statSync(source).isDirectory();
      const file = isFolder
        ? name.replace(/^@/, '').replace(/\\//g, '-') + '.tgz'
        : path.basename(source);
      console.log('  Copying ' + file + '...');
      if (isFolder) packFolder(name, source, path.join(depsDir, file));
      else fs.copyFileSync(source, path.join(depsDir, file));
      group[name] = overrides[name] = 'file:' + depsDir + '/' + file;
    } catch (err) {
      console.error('  Failed to copy ' + name + ' from ' + source + ':', err.message);
      process.exit(1);
    }
  }
}

if (Object.keys(overrides).length > 0) {
  ${overridesApplyCode}
  console.log('  Added ${overridesLabel} for ' + Object.keys(overrides).length + ' transitive file: deps');
}

fs.writeFileSync('package.docker.json', JSON.stringify(pkg, null, 2) + '\\n', 'utf-8');

console.log('Local dependencies setup complete.');
`;
}

/**
 * Add the scripts of a project with local packages to its package.json. One
 * that exists with another command stays, unless `force`.
 */
export function addDockerScripts(
	packageManager: string,
	force?: boolean,
): Array<WrittenFile> {
	const file = path.join(process.cwd(), "package.json");
	const text = fs.readFileSync(file, "utf-8");
	const packageJson = JSON.parse(text);

	const wanted: Record<string, string> = {
		"docker:setup": "node docker-setup.js",
	};
	// These are for the production image.
	if (fs.existsSync(path.join(process.cwd(), "Dockerfile"))) {
		const imageName = imageNameOf(packageJson.name ?? "", "expressots-app");
		const setup = getRunScriptShellInvocation(
			packageManager,
			"docker:setup",
		);
		wanted["docker:build"] = `${setup} && docker build -t ${imageName} .`;
		wanted["docker:run"] = `docker run -p 3000:3000 ${imageName}`;
	}

	const scripts = (packageJson.scripts ??= {});
	const changes: Array<WrittenFile> = [];
	for (const [script, command] of Object.entries(wanted)) {
		const exists = scripts[script] !== undefined;
		if (scripts[script] === command) continue;

		const name = `package.json script ${script}`;
		if (exists && !force) {
			printBullet(chalk.gray(`Kept ${name}, which exists`));
			changes.push({ name, result: "kept" });
			continue;
		}
		scripts[script] = command;
		printBullet(
			chalk.green(`✓ ${exists ? "Replaced" : "Created"} ${name}`),
		);
		changes.push({ name, result: exists ? "replaced" : "created" });
	}

	if (changes.some(({ result }) => result !== "kept")) {
		// The rest of the file stays as it is formatted.
		const indent = /^[ \t]+(?=")/m.exec(text)?.[0] ?? 2;
		const end = /\s*$/.exec(text)![0];
		const json = JSON.stringify(packageJson, null, indent) + end;
		fs.writeFileSync(
			file,
			text.includes("\r\n") ? json.replace(/\r?\n/g, "\r\n") : json,
			"utf-8",
		);
	}
	return changes;
}
