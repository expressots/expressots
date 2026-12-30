import fs from "fs";
import type { ProjectAnalysis } from "../analyzers/project-analyzer";
import { getPresetConfig, type PresetConfig } from "../presets/preset-registry";
import { dockerfileOf } from "./dockerfile-generator";
import {
	developmentEnvFiles,
	shouldCopyEnvFiles,
	getEnvFileForEnvironment,
	type BootstrapConfig,
} from "../analyzers/bootstrap-analyzer";
import {
	findRequiredVariables,
	type RequiredVariables,
} from "../analyzers/required-variables";
import { printBullet, printSection, printWarning } from "../../utils/cli-ui";
import { isPlainPath } from "../../utils/project-values";
import { findRegistry, type BuildSecret } from "../../utils/registry";
import { writeProjectFile, type WrittenFile } from "../../utils/write-file";

type GeneratorOptions = {
	environment: string;
	preset: string;
	/** Write files that exist again. */
	force?: boolean;
	[key: string]: any;
};

export async function generateDockerCompose(
	options: GeneratorOptions,
	analysis?: ProjectAnalysis,
): Promise<Array<WrittenFile>> {
	printSection(`📝 Generating docker-compose.yml`);

	const environments =
		options.environment === "all"
			? ["development", "production"]
			: [options.environment];
	const preset = getPresetConfig(options.preset);
	const required = findRequiredVariables();
	const files: Array<WrittenFile> = [];
	const asked = new Set<string>();
	const kept: Array<string> = [];

	for (const env of environments) {
		const given = new Set([
			...Object.keys(variablesOf(env, analysis)),
			...variablesIn(envFilesOf(env, analysis?.bootstrapConfig)),
		]);
		const missing = required.names.filter((name) => !given.has(name));
		missing.forEach((name) => asked.add(name));
		const filename = composeFileOf(env);

		const file = await writeProjectFile(
			filename,
			() => generateDockerComposeContent(env, preset, missing, analysis),
			{ force: options.force, uses: [dockerfileOf(env)] },
		);
		files.push(file);
		if (file.result === "kept") kept.push(env);
		else if (analysis?.hasDatabase && env !== "development") {
			printDatabasePassword(filename);
		}
	}
	printRequiredVariables(files, [...asked], required);
	for (const env of kept) printLinesToChange(composeFileOf(env), env);
	return files;
}

const composeFileOf = (environment: string): string =>
	environment === "production"
		? "docker-compose.yml"
		: `docker-compose.${environment}.yml`;

/** Say how to choose the password of the database, and how to change it. */
function printDatabasePassword(filename: string): void {
	const compose = `docker compose${filename === "docker-compose.yml" ? "" : ` -f ${filename}`}`;
	printBullet(
		`Database password: set POSTGRES_PASSWORD in the shell or in .env. Use letters and digits only, as it is a part of DATABASE_URL: openssl rand -hex 24`,
	);
	printBullet(
		`A database that exists keeps the password it was first started with. To give it the new one: ${compose} up -d db, then ${compose} exec db psql -U postgres -c "ALTER USER postgres PASSWORD 'the new one'"`,
	);
}

/** A port of PostgreSQL, Redis or the debugger that the machine publishes. */
const PUBLISHED =
	/^-\s*["']?(?:[\d.]+:|\[[\da-f:]+\]:)?(?:[\d-]+|\$\{[^}]*\}):(5432|6379|9229)(?:\/tcp)?["']?\s*(?:#.*)?$/;
const LOOPBACK = /^-\s*["']?(?:127\.0\.0\.1|\[::1\]):/;
const WRITTEN_PASSWORD =
	/\bPOSTGRES_PASSWORD["']?\s*[=:]\s*["']?password["']?\s*(?:#.*)?$|:\/\/postgres:password@/;

/** Name the lines of a kept file that a new one has in another way. */
function printLinesToChange(filename: string, environment: string): void {
	const isDev = environment === "development";
	let content: string;
	try {
		content = fs.readFileSync(filename, "utf-8");
	} catch {
		// Such as a link that leads nowhere: it is kept, and has no lines to name
		return;
	}
	const lines = content
		.split(/\r?\n/)
		.map((text, index) => ({ text: text.trim(), number: index + 1 }));
	const changes = lines.flatMap(({ text, number }) => {
		const port = !LOOPBACK.test(text) && PUBLISHED.exec(text)?.[1];
		if (port) {
			return `line ${number}, ${text}: ${
				isDev
					? `write - "127.0.0.1:${port}:${port}", for this machine alone`
					: "remove it, and a ports: that is then empty; the application needs no published port to reach it"
			}`;
		}
		return !isDev && WRITTEN_PASSWORD.test(text)
			? `line ${number}: write \${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD} in place of the password`
			: [];
	});
	if (changes.length === 0) return;
	printWarning(
		`${filename} was kept. Change these lines in it, or write it again with --force:`,
		"containerize",
	);
	changes.forEach((change) => printBullet(change));
	if (!isDev) printDatabasePassword(filename);
}

/** Say what a written file asks for, and what its author has to add. */
function printRequiredVariables(
	files: Array<WrittenFile>,
	asked: Array<string>,
	{ unread }: RequiredVariables,
): void {
	const written = files
		.filter(({ result }) => result !== "kept")
		.map(({ name }) => name);
	if (written.length === 0) return;
	if (asked.length > 0) {
		printBullet(
			`Required variables: ${asked.join(", ")}. Set them in the shell or in .env, which Compose reads`,
		);
	}
	if (unread.length > 0) {
		printWarning(
			`The source does not say whether the application needs: ${unread.join("; ")}. Add the variables that it needs under "environment" in ${written.join(" and ")}.`,
			"containerize",
		);
	}
}

/**
 * The password of the database, which its URL has too. Development starts
 * without one that is set.
 */
const databasePassword = (environment: string): string =>
	environment === "development"
		? "${POSTGRES_PASSWORD:-password}"
		: "${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}";

/** The variables of the application that the file itself has a value for. */
function variablesOf(
	environment: string,
	analysis?: ProjectAnalysis,
): Record<string, string> {
	return {
		NODE_ENV: environment,
		PORT: String(analysis?.port || 3000),
		...(analysis?.hasDatabase && {
			DATABASE_URL: `postgresql://postgres:${databasePassword(environment)}@db:5432/expressots`,
		}),
		...(analysis?.hasRedis && { REDIS_URL: "redis://redis:6379" }),
	};
}

/** The env files that Compose gives the application, if its bootstrap reads them. */
function envFilesOf(
	environment: string,
	bootstrapConfig?: BootstrapConfig,
): Array<string> {
	if (environment === "development")
		return developmentEnvFiles(bootstrapConfig);
	if (!bootstrapConfig || !shouldCopyEnvFiles(bootstrapConfig)) return [];
	const { existingEnvFiles } = bootstrapConfig;
	const envFile = getEnvFileForEnvironment(bootstrapConfig, environment);
	if (!existingEnvFiles.includes(envFile)) return [];
	return [
		...new Set([
			envFile,
			...existingEnvFiles.filter((file) => file === ".env"),
		]),
	];
}

/** A path in YAML, with quotes where it may be read as something else. */
const yamlPath = (file: string, rest = ""): string =>
	isPlainPath(file) && /^(\.\/)?\.?[a-z]/i.test(file)
		? file + rest
		: JSON.stringify(file + rest);

/** The variables that have a value in one of these env files. */
function variablesIn(files: Array<string>): Set<string> {
	return new Set(
		files.flatMap((file) =>
			[
				...fs
					.readFileSync(file, "utf-8")
					.matchAll(
						/^[ \t]*(?:export[ \t]+)?(\w+)[ \t]*=[ \t]*(?!["']{2})[^\s#]/gm,
					),
			].map(([, name]) => name),
		),
	);
}

function generateDockerComposeContent(
	environment: string,
	preset: PresetConfig,
	missing: Array<string>,
	analysis?: ProjectAnalysis,
): string {
	const port = analysis?.port || 3000;
	const hasDatabase = analysis?.hasDatabase || false;
	const hasRedis = analysis?.hasRedis || false;

	const { secrets } = findRegistry(analysis?.packageManager ?? "npm");

	const services: string[] = [];

	// App service
	const appService = generateAppService(
		environment,
		port,
		hasDatabase,
		hasRedis,
		variablesOf(environment, analysis),
		missing,
		envFilesOf(environment, analysis?.bootstrapConfig),
		analysis?.bootstrapConfig &&
			getEnvFileForEnvironment(analysis.bootstrapConfig, environment),
		secrets,
		preset.locked,
	);
	services.push(appService);

	// Database service
	if (hasDatabase) {
		services.push(generateDatabaseService(environment));
	}

	// Redis service
	if (hasRedis) {
		services.push(generateRedisService(environment));
	}

	return `# Docker Compose configuration
# Generated by ExpressoTS CLI
# Environment: ${environment}

services:
${services.join("\n\n")}

${
	hasDatabase || hasRedis
		? `
volumes:
${hasDatabase ? "  postgres_data:\n    driver: local\n" : ""}${hasRedis ? "  redis_data:\n    driver: local\n" : ""}
`
		: ""
}
${generateNetworkConfig()}
${secrets.length > 0 ? `\n# For the build alone. Compose reads a variable from the shell or from .env\nsecrets:${secrets.map(({ id, env, file, optional }) => `\n  ${id}:\n    ${file ? `file: ${file}` : `environment: ${env}${optional ? " # optional" : ""}`}`).join("")}\n` : ""}`;
}

function generateAppService(
	environment: string,
	port: number,
	hasDatabase: boolean,
	hasRedis: boolean,
	variables: Record<string, string>,
	missing: Array<string>,
	envFiles: Array<string>,
	/** The one that bootstrap() stops without. */
	mainEnvFile: string | undefined,
	secrets: Array<BuildSecret>,
	locked?: boolean,
): string {
	const isDev = environment === "development";

	let service = `  app:
    build:
      context: .
      dockerfile: ${dockerfileOf(environment)}${isDev ? "\n      args:\n        # On Linux, for ./src: export USER_ID=$(id -u), unless it prints 1000\n        USER_ID: ${USER_ID:-1000}" : ""}${secrets.length > 0 ? `\n      secrets:${secrets.map(({ id }) => `\n        - ${id}`).join("")}` : ""}
    container_name: expressots-app-${environment}
    ports:
      - "${port}:${port}"${isDev ? `\n      - "127.0.0.1:9229:9229"  # Debug port` : ""}`;

	if (envFiles.length > 0) {
		service += `\n    env_file:${envFiles.map((file) => (isDev && file.endsWith(".local") ? `\n      - path: ${yamlPath(file)}\n        required: false` : `\n      - ${yamlPath(file)}`)).join("")}`;
	}

	// These win over the ones of env_file. In development, one that is not set
	// is left to the application, so that `down` and `logs` work without it.
	const environmentLines = [
		...Object.entries(variables).map(
			([name, value]) => `${name}: ${value}`,
		),
		...missing.map(
			(name) => `${name}: \${${name}${isDev ? ":-" : `:?set ${name}`}}`,
		),
	];
	service += `\n    environment:${environmentLines.map((line) => `\n      ${line}`).join("")}`;

	// Volumes (for dev with hot reload)
	if (isDev) {
		service += `\n    volumes:
      - ./src:/app/src`;
		// bootstrap() reads this one itself, and the image has none
		if (mainEnvFile && envFiles.includes(mainEnvFile)) {
			service += `\n      - ${yamlPath(`./${mainEnvFile}`, `:/app/${mainEnvFile}:ro`)}`;
		}
	}

	// Dependencies
	if (hasDatabase || hasRedis) {
		service += `\n    depends_on:`;
		if (hasDatabase) service += `\n      - db`;
		if (hasRedis) service += `\n      - redis`;
	}

	service += `\n    networks:
      - expressots-network`;

	// Restart policy
	if (!isDev) {
		service += `\n    restart: unless-stopped
    # The app ends its open requests first, for up to 10 seconds
    stop_grace_period: 15s`;
	}

	if (locked && !isDev) {
		service += `
    # The app can write to /tmp alone, and gain no rights
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true`;
	}

	return service;
}

/**
 * In development, tools on this machine reach a service by its port. Else the
 * application alone does, by the network of the file.
 */
const localPort = (environment: string, port: number): string =>
	environment === "development"
		? `\n    ports:\n      - "127.0.0.1:${port}:${port}"`
		: "";

function generateDatabaseService(environment: string): string {
	return `  db:
    image: postgres:16-alpine
    container_name: expressots-db-${environment}
    environment:
      POSTGRES_USER: postgres
      # Letters and digits only, as it is a part of DATABASE_URL:
      # openssl rand -hex 24
      POSTGRES_PASSWORD: ${databasePassword(environment)}
      POSTGRES_DB: expressots${localPort(environment, 5432)}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    networks:
      - expressots-network
    ${environment !== "development" ? "restart: unless-stopped" : ""}`;
}

function generateRedisService(environment: string): string {
	return `  redis:
    image: redis:7-alpine
    container_name: expressots-redis-${environment}${localPort(environment, 6379)}
    volumes:
      - redis_data:/data
    networks:
      - expressots-network
    ${environment !== "development" ? "restart: unless-stopped" : ""}`;
}

function generateNetworkConfig(): string {
	return `networks:
  expressots-network:
    driver: bridge
`;
}
