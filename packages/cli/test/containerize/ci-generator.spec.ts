/**
 * Tests for the containerize CD generator
 * (`expressots containerize --include-ci`).
 *
 * Scope: this generator is the CD half (Docker build/push/deploy).
 * The CI half lives under `src/cicd/generators/*` and has its own
 * test suite. Both share the package-manager command helpers.
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { generateCIConfig } from "../../src/containerize/generators/ci-generator";
import type { ProjectAnalysis } from "../../src/containerize/analyzers/project-analyzer";

let tmpDir: string;
let originalCwd: string;
let logSpy: jest.SpyInstance;
let stdoutSpy: jest.SpyInstance;

beforeEach(() => {
	originalCwd = process.cwd();
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-cd-"));
	process.chdir(tmpDir);
	logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
	stdoutSpy = jest
		.spyOn(process.stdout, "write")
		.mockImplementation(() => true);
});

afterEach(() => {
	logSpy.mockRestore();
	stdoutSpy.mockRestore();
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

describe("generateCIConfig — GitHub Actions (CD)", () => {
	test("writes .github/workflows/cd-docker.yml (NOT docker-deploy.yml or ci.yml)", async () => {
		await generateCIConfig(
			{
				environment: "production",
				preset: "standard",
				ciPlatform: "github",
				ciStrategy: "comprehensive",
				includeSecurityScans: true,
				includeE2E: false,
			},
			makeAnalysis(),
		);

		const cdFile = path.join(
			tmpDir,
			".github",
			"workflows",
			"cd-docker.yml",
		);
		expect(fs.existsSync(cdFile)).toBe(true);

		// Make sure the legacy filename is gone (regression guard for
		// the rename in the hardening plan §6).
		expect(
			fs.existsSync(
				path.join(
					tmpDir,
					".github",
					"workflows",
					"docker-deploy.yml",
				),
			),
		).toBe(false);
		// CI workflow is owned by `cicd init`, not this generator.
		expect(
			fs.existsSync(
				path.join(tmpDir, ".github", "workflows", "ci.yml"),
			),
		).toBe(false);
	});

	test("workflow body documents its CD scope and points at `cicd init` for CI", async () => {
		await generateCIConfig(
			{
				environment: "production",
				preset: "standard",
				ciPlatform: "github",
			},
			makeAnalysis(),
		);

		const yml = fs.readFileSync(
			path.join(tmpDir, ".github", "workflows", "cd-docker.yml"),
			"utf-8",
		);
		expect(yml).toMatch(/CD Pipeline/);
		expect(yml).toMatch(/expressots cicd init github/);
	});

	test("install steps respect detected package manager", async () => {
		await generateCIConfig(
			{
				environment: "production",
				preset: "standard",
				ciPlatform: "github",
			},
			makeAnalysis({ packageManager: "pnpm" }),
		);
		const yml = fs.readFileSync(
			path.join(tmpDir, ".github", "workflows", "cd-docker.yml"),
			"utf-8",
		);
		expect(yml).toContain("pnpm install --frozen-lockfile");
		// Should not silently default to npm ci when pm is pnpm.
		expect(yml).not.toMatch(/run:\s+npm ci\b/);
	});

	test("triggers on push to main and develop, plus PRs to main", async () => {
		await generateCIConfig(
			{
				environment: "production",
				preset: "standard",
				ciPlatform: "github",
			},
			makeAnalysis(),
		);
		const yml = fs.readFileSync(
			path.join(tmpDir, ".github", "workflows", "cd-docker.yml"),
			"utf-8",
		);
		expect(yml).toContain("branches: [main, develop]");
		expect(yml).toMatch(/pull_request:\s+branches: \[main\]/);
	});
});

describe("generateCIConfig — non-GitHub platforms", () => {
	test("gitlab platform writes the canonical .gitlab-ci.yml", async () => {
		await generateCIConfig(
			{
				environment: "production",
				preset: "standard",
				ciPlatform: "gitlab",
			},
			makeAnalysis(),
		);
		expect(fs.existsSync(path.join(tmpDir, ".gitlab-ci.yml"))).toBe(true);
	});

	test("jenkins platform writes a Jenkinsfile at the project root", async () => {
		await generateCIConfig(
			{
				environment: "production",
				preset: "standard",
				ciPlatform: "jenkins",
			},
			makeAnalysis(),
		);
		expect(fs.existsSync(path.join(tmpDir, "Jenkinsfile"))).toBe(true);
	});

	test("non-github platforms emit a single-pipeline-config warning", async () => {
		await generateCIConfig(
			{
				environment: "production",
				preset: "standard",
				ciPlatform: "gitlab",
			},
			makeAnalysis(),
		);
		const messages = [
			...logSpy.mock.calls.map((c) => c.join(" ")),
			...stdoutSpy.mock.calls.map((c) =>
				typeof c[0] === "string" ? c[0] : "",
			),
		].join("\n");
		expect(messages).toMatch(/single canonical pipeline config/);
	});
});

describe("security scans", () => {
	const SCANS = /trivy|snyk|audit|security/i;
	const pipelines = async (
		options: Partial<Parameters<typeof generateCIConfig>[0]>,
	) => {
		const files = await generateCIConfig(
			{
				environment: "production",
				preset: "standard",
				ciPlatform: "all",
				force: true,
				...options,
			},
			makeAnalysis(),
		);
		return files.map(({ name }): [string, string] => [
			name,
			fs.readFileSync(path.join(tmpDir, name), "utf-8"),
		]);
	};

	test.each([
		["comprehensive" as const, false],
		["security-focused" as const, false],
		["basic" as const, true],
	])(
		"strategy %s with --include-security-scans=%s has none, on any platform",
		async (ciStrategy, includeSecurityScans) => {
			for (const [name, text] of await pipelines({
				ciStrategy,
				includeSecurityScans,
			})) {
				// GitLab lists its stages, with or without a job in them.
				const jobs = text.replace("  - security\n", "");
				expect([name, SCANS.exec(jobs)?.[0]]).toEqual([name, undefined]);
				expect(text).not.toMatch(/needs: .*security/);
			}
		},
	);

	test("the default strategy has them", async () => {
		const found = (await pipelines({}))
			.filter(([, text]) => SCANS.test(text))
			.map(([name]) => name);
		expect(found).toEqual([
			".github/workflows/cd-docker.yml",
			".gitlab-ci.yml",
			"Jenkinsfile",
			"azure-pipelines.yml",
		]);
	});
});

test("multi-arch: GitHub builds for both platforms, and the others say they do not", async () => {
	await generateCIConfig(
		{ environment: "production", preset: "multi-arch", ciPlatform: "all" },
		makeAnalysis(),
	);

	const workflow = fs.readFileSync(
		path.join(tmpDir, ".github/workflows/cd-docker.yml"),
		"utf-8",
	);
	expect(workflow).toContain("docker/setup-qemu-action@");
	expect(workflow).toContain("          platforms: linux/amd64,linux/arm64\n");
	const output = stdoutSpy.mock.calls.map(([text]) => String(text)).join("");
	expect(output.match(/platform of its machine alone/g)).toHaveLength(5);
});
