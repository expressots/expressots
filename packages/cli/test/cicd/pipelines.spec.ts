/**
 * The pipelines of `cicd` and `containerize --include-ci`: the actions they
 * use, and that `cicd validate` finds the files that both write.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { generateCICD, validatePipelines } from "../../src/cicd/form";
import { containerizeProject } from "../../src/containerize/form";

const PLATFORMS = ["github", "gitlab", "circleci", "jenkins", "bitbucket", "azure"] as const;
const DEPLOY = ["kubernetes", "ecs", "cloudrun", "railway", "render", "fly", "none"];

let root: string;
let previous: string;
let output: string;

const cicd = (platform: string, more: object = {}) =>
	generateCICD({
		platform: platform as "github",
		strategy: "security-focused",
		includeSecurity: true,
		includeE2E: true,
		includeCoverage: true,
		deployTarget: "none",
		branch: "main",
		nodeVersion: "22",
		force: true,
		...more,
	});
const container = (ciPlatform: string, preset = "standard") =>
	containerizeProject({
		target: "docker",
		environment: "production",
		preset,
		analyze: true,
		skipCompose: true,
		includeCi: true,
		ciPlatform: ciPlatform as "github",
		ciStrategy: "security-focused",
		includeE2E: true,
		force: true,
	});
/** Every file below the project, but those it began with. */
const written = (folder = root): string[] =>
	(fs.readdirSync(folder, { recursive: true }) as string[])
		.filter((name) => fs.statSync(path.join(folder, name)).isFile())
		.map((name) => name.split(path.sep).join("/"))
		.filter((name) => !/^(package\.json|bun\.lock|Dockerfile|\.dockerignore)$/.test(name));

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-pipe-")));
	process.chdir(root);
	fs.writeFileSync("package.json", '{ "name": "app", "scripts": { "test": "jest" } }');
	output = "";
	const keep = (text: unknown) => {
		output += `${text}\n`;
		return true;
	};
	jest.spyOn(process.stdout, "write").mockImplementation(keep);
	jest.spyOn(console, "log").mockImplementation(keep);
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

it("names every action of others by a commit, with its version", async () => {
	const uses: string[] = [];
	const collect = () => {
		for (const name of written())
			for (const [, action] of fs.readFileSync(name, "utf8").matchAll(/uses: (.+)/g))
				uses.push(action);
	};
	for (const deployTarget of DEPLOY) {
		await cicd("github", { deployTarget });
		collect();
	}
	fs.writeFileSync("bun.lock", "");
	await cicd("github");
	await container("github", "multi-arch");
	collect();
	fs.rmSync("bun.lock");
	fs.writeFileSync("pnpm-lock.yaml", "");
	await cicd("github");
	collect();

	// GitHub's own may stay at a major version.
	const others = [...new Set(uses)].filter((one) => !/^actions\/[\w-]+@v\d+$/.test(one));
	expect(others.filter((one) => !/^[\w./-]+@[0-9a-f]{40} # v?\d+\.\d+/.test(one))).toEqual([]);
	// Each of the list is used, and each has one version.
	expect(others.map((one) => one.split("@")[0]).sort()).toEqual([
		"aquasecurity/trivy-action",
		"aws-actions/configure-aws-credentials",
		"azure/setup-kubectl",
		"codecov/codecov-action",
		"dependency-check/Dependency-Check_Action",
		"docker/build-push-action",
		"docker/login-action",
		"docker/metadata-action",
		"docker/setup-buildx-action",
		"docker/setup-qemu-action",
		"github/codeql-action/upload-sarif",
		"google-github-actions/auth",
		"google-github-actions/deploy-cloudrun",
		"oven-sh/setup-bun",
		"pnpm/action-setup",
		"snyk/actions/node",
		"superfly/flyctl-actions/setup-flyctl",
	]);
});

/** The images that the files name, for a job, a service or `docker run`. */
const images = (): string[] =>
	written().flatMap((name) =>
		[
			...fs
				.readFileSync(name, "utf8")
				.matchAll(
					/(?:(?<!-)\bimage:(?:\s+name:)?|docker run [^\n]*:\/(?:project"|root\/\.cache)|^ +- (?=(?:docker|postgres):))\s*([^\s$'"{]+)/gm,
				),
		].map(([, image]) => image),
	);

it.each(PLATFORMS)("runs no image of others at a tag that moves: %s", async (platform) => {
	const found: string[] = [];
	for (const nodeVersion of ["20", "22"]) {
		for (const deployTarget of DEPLOY) {
			await cicd(platform, { deployTarget, nodeVersion });
			found.push(...images());
		}
	}
	await container(platform);
	found.push(...images());

	// Official images, CircleCI's own, and the name of the project's image.
	const official = /^(node:\d+(-alpine)?|docker:\d+(-dind)?|alpine:3|postgres:\d+-alpine|cimg\/node:\d+(\.\d+)?|expressots-app)$/;
	const others = [...new Set(found)].filter((one) => !official.test(one));
	for (const one of others)
		expect(one).toMatch(/^[\w./-]+:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
	expect(others.map((one) => one.split(":")[0]).sort()).toEqual(
		{
			gitlab: ["alpine/kubectl", "aquasec/trivy"],
			circleci: ["alpine/kubectl", "aquasec/trivy"],
			jenkins: ["aquasec/trivy"],
			bitbucket: ["aquasec/trivy"],
			azure: ["aquasec/trivy"],
		}[platform as string] ?? [],
	);
});

it("takes the project's Node version, by a tag that CircleCI's image has", async () => {
	for (const [nodeVersion, tag] of [["20", "20.20"], ["22", "22"], ["22.11", "22.11"]]) {
		await cicd("circleci", { nodeVersion });
		expect(images()).toContain(`cimg/node:${tag}`);
	}
	await cicd("gitlab", { nodeVersion: "24", deployTarget: "railway" });
	const file = fs.readFileSync(".gitlab-ci.yml", "utf8");
	expect(file.split("node:24-alpine")).toHaveLength(3);
	expect(file).not.toContain("node:20");
});

it("gives GitLab a shell in an image that starts a program", async () => {
	await cicd("gitlab", { deployTarget: "kubernetes" });
	await container("gitlab");
	const file = fs.readFileSync(".gitlab-ci.yml", "utf8");
	expect(file).toMatch(/name: aquasec\/trivy:\S+\n {4}entrypoint: \[""\]/);
	await cicd("gitlab", { deployTarget: "kubernetes" });
	expect(fs.readFileSync(".gitlab-ci.yml", "utf8")).toMatch(
		/name: alpine\/kubectl:\S+\n {4}entrypoint: \[""\]/,
	);
});

it.each(PLATFORMS)("validate finds what generate and containerize write for %s", async (platform) => {
	await cicd(platform);
	await container(platform);
	const files = written();
	expect(files).toHaveLength(platform === "github" ? 2 : 1);
	output = "";

	await validatePipelines();

	const valid = output
		.split("\n")
		.filter((line) => line.includes("✓ Valid"))
		.map((line) => line.split(" ")[0]);
	expect(valid.sort()).toEqual(files.sort());
});

it("validate looks in the folder of --output-dir", async () => {
	await cicd("gitlab", { outputDir: "ci" });
	output = "";
	await validatePipelines("ci");
	expect(output).toMatch(/\.gitlab-ci\.yml.*Valid/);

	output = "";
	await validatePipelines();
	expect(output).toContain("No CI/CD configuration files found");
});
