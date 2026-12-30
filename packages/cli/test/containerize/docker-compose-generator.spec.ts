/**
 * Docker Compose generator tests.
 *
 * Same isolation pattern as the Dockerfile suite: tmp cwd + bypass
 * the remote template fetch via a mock so we exclusively test the
 * embedded fallback content.
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { generateDockerCompose } from "../../src/containerize/generators/docker-compose-generator";
import type { ProjectAnalysis } from "../../src/containerize/analyzers/project-analyzer";

let tmpDir: string;
let originalCwd: string;
let logSpy: jest.SpyInstance;

beforeEach(() => {
	originalCwd = process.cwd();
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-compose-"));
	process.chdir(tmpDir);
	logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
	logSpy.mockRestore();
	process.chdir(originalCwd);
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

function makeAnalysis(
	overrides: Partial<ProjectAnalysis> = {},
): ProjectAnalysis {
	return {
		nodeVersion: "22",
		packageManager: "npm",
		dependencies: [],
		devDependencies: [],
		controllers: [],
		hasDatabase: false,
		hasRedis: false,
		hasCors: false,
		estimatedMemory: "256Mi",
		estimatedCpu: "250m",
		healthCheck: { path: "/health" },
		port: 3000,
		hasLocalDependencies: false,
		localDependencyPaths: [],
		yarnBerry: false,
		hasPnpmWorkspace: false,
		hasWorkspaces: false,
		workspacePackagePaths: [],
		bunLockfileType: undefined,
		hasNativeDependencies: false,
		bootstrapConfig: {
			hasEnvFileConfig: false,
			skipFileLoading: false,
			ciMode: undefined,
			envFiles: {},
			requiredVariables: [],
			autoCreateTemplate: false,
			currentEnvironment: undefined,
			existingEnvFiles: [],
			missingEnvFiles: [],
			isContainerReady: true,
			recommendations: [],
		} as ProjectAnalysis["bootstrapConfig"],
		...overrides,
	};
}

describe("generateDockerCompose", () => {
	test("production compose references the production Dockerfile", async () => {
		await generateDockerCompose(
			{ environment: "production", preset: "standard" },
			makeAnalysis(),
		);
		const compose = fs.readFileSync(
			path.join(tmpDir, "docker-compose.yml"),
			"utf-8",
		);
		expect(compose).toMatch(/dockerfile: Dockerfile\b/);
		expect(compose).toContain("NODE_ENV: production");
		expect(compose).toContain("expressots-app-production");
	});

	test("development compose mounts source for hot reload and references Dockerfile.development", async () => {
		await generateDockerCompose(
			{ environment: "development", preset: "standard" },
			makeAnalysis(),
		);
		const compose = fs.readFileSync(
			path.join(tmpDir, "docker-compose.development.yml"),
			"utf-8",
		);
		expect(compose).toContain("dockerfile: Dockerfile.development");
		expect(compose).toContain("./src:/app/src");
		// Compose would keep the old packages in it after a rebuild
		expect(compose).not.toContain("/app/node_modules");
		expect(compose).toContain("9229:9229");
		expect(compose).toContain("NODE_ENV: development");
	});

	test("environment=development produces no production compose file", async () => {
		await generateDockerCompose(
			{ environment: "development", preset: "standard" },
			makeAnalysis(),
		);
		expect(
			fs.existsSync(path.join(tmpDir, "docker-compose.development.yml")),
		).toBe(true);
		expect(fs.existsSync(path.join(tmpDir, "docker-compose.yml"))).toBe(
			false,
		);
	});

	test("port mapping uses analyzed port", async () => {
		await generateDockerCompose(
			{ environment: "production", preset: "standard" },
			makeAnalysis({ port: 4321 }),
		);
		const compose = fs.readFileSync(
			path.join(tmpDir, "docker-compose.yml"),
			"utf-8",
		);
		expect(compose).toContain('"4321:4321"');
		expect(compose).toContain("PORT: 4321");
	});

	test("includes a postgres service when database deps are detected", async () => {
		await generateDockerCompose(
			{ environment: "production", preset: "standard" },
			makeAnalysis({ hasDatabase: true }),
		);
		const compose = fs.readFileSync(
			path.join(tmpDir, "docker-compose.yml"),
			"utf-8",
		);
		expect(compose).toContain("image: postgres:");
		expect(compose).toContain("postgres_data:");
		expect(compose).toContain("DATABASE_URL: postgresql://");
	});

	test("includes a redis service when redis deps are detected", async () => {
		await generateDockerCompose(
			{ environment: "production", preset: "standard" },
			makeAnalysis({ hasRedis: true }),
		);
		const compose = fs.readFileSync(
			path.join(tmpDir, "docker-compose.yml"),
			"utf-8",
		);
		expect(compose).toContain("image: redis:");
		expect(compose).toContain("REDIS_URL: redis://");
	});

	test("omits database and redis services when not detected", async () => {
		await generateDockerCompose(
			{ environment: "production", preset: "standard" },
			makeAnalysis(),
		);
		const compose = fs.readFileSync(
			path.join(tmpDir, "docker-compose.yml"),
			"utf-8",
		);
		expect(compose).not.toContain("image: postgres:");
		expect(compose).not.toContain("image: redis:");
	});
});

describe("the database and Redis", () => {
	let output: string;
	const NAMES: Record<string, string> = {
		production: "docker-compose.yml",
		staging: "docker-compose.staging.yml",
		development: "docker-compose.development.yml",
	};
	const generate = async (
		environment: string,
		force = false,
	): Promise<string> => {
		output = "";
		await generateDockerCompose(
			{ environment, preset: "standard", force },
			makeAnalysis({ hasDatabase: true, hasRedis: true }),
		);
		return fs.readFileSync(NAMES[environment], "utf-8");
	};

	beforeEach(() => {
		jest.spyOn(process.stdout, "write").mockImplementation((text) => {
			output += String(text);
			return true;
		});
	});
	afterEach(() => jest.restoreAllMocks());

	test.each(["production", "staging"])(
		"%s asks for the password, and only the application reaches them",
		async (environment) => {
			const compose = await generate(environment);
			expect(compose).toContain(
				"DATABASE_URL: postgresql://postgres:${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}@db:5432/expressots\n",
			);
			expect(compose).toContain(
				"      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}\n",
			);
			expect(compose.match(/^ +ports:\n.+/gm)).toEqual([
				'    ports:\n      - "3000:3000"',
			]);
			expect(output).toContain("openssl rand -hex 24");
			expect(output).toContain(
				`${environment === "staging" ? "docker compose -f docker-compose.staging.yml" : "docker compose"} exec db psql -U postgres -c "ALTER USER postgres PASSWORD`,
			);
		},
	);

	test("development starts with nothing set, for this machine", async () => {
		const compose = await generate("development");
		expect(compose.split("${POSTGRES_PASSWORD:-password}")).toHaveLength(3);
		expect(
			compose.match(/^ +- "[\d.:]+"/gm)?.map((line) => line.trim()),
		).toEqual([
			'- "3000:3000"',
			'- "127.0.0.1:9229:9229"',
			'- "127.0.0.1:5432:5432"',
			'- "127.0.0.1:6379:6379"',
		]);
		expect(output).not.toContain("openssl");
	});

	const OLD = `services:
  app:
    ports:
      - "3000:3000"
      - "9229:9229"  # Debug port
    environment:
      - DATABASE_URL=postgresql://postgres:password@db:5432/expressots
      - REDIS_URL=redis://redis:6379
  db:
    environment:
      - POSTGRES_PASSWORD=password
    ports:
      - "5432:5432"
  redis:
    ports:
      - 0.0.0.0:\${REDIS_PORT:-6379}:6379/tcp
`;

	test("names the lines to change in a file that it keeps", async () => {
		fs.writeFileSync(NAMES.production, OLD);
		expect(await generate("production")).toBe(OLD);
		expect(output.match(/line \d+/g)).toEqual(
			[5, 7, 11, 13, 16].map((n) => `line ${n}`),
		);
		expect(output).toContain('line 13, - "5432:5432": remove it');
		expect(output).toContain(
			"line 11: write ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}",
		);
		expect(output).toContain("ALTER USER postgres PASSWORD");

		fs.writeFileSync(NAMES.development, OLD.replace(/\n/g, "\r\n"));
		await generate("development");
		expect(output.match(/line \d+/g)).toEqual(
			[5, 13, 16].map((n) => `line ${n}`),
		);
		expect(output).toContain('write - "127.0.0.1:5432:5432"');
		expect(output).not.toContain("ALTER USER");
	});

	test.each(["production", "staging", "development"])(
		"has nothing to say about a new file that it keeps: %s",
		async (environment) => {
			const compose = await generate(environment, true);
			expect(await generate(environment)).toBe(compose);
			expect(output).not.toMatch(/line \d+|ALTER USER/);
		},
	);
});

test("the app has time to shut down where it is deployed", async () => {
	for (const environment of ["production", "staging", "development"]) {
		await generateDockerCompose(
			{ environment, preset: "standard" },
			makeAnalysis(),
		);
		const name =
			environment === "production"
				? "docker-compose.yml"
				: `docker-compose.${environment}.yml`;
		expect(
			fs.readFileSync(name, "utf-8").includes("stop_grace_period: 15s"),
		).toBe(environment !== "development");
	}
});
