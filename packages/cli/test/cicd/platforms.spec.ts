/**
 * The three promises of every pipeline, for a project of `expressots new` with
 * npm and with pnpm: Node 24, a scan of the image that the run pushed, and a
 * deployment of that same image.
 */

import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { generateCICD } from "../../src/cicd/form";
import { containerizeProject } from "../../src/containerize/form";

const PACKAGES = path.resolve(__dirname, "../../..");
/** The CLI has no YAML parser of its own; core tests with this one. */
const yaml = createRequire(path.join(PACKAGES, "core/package.json"))(
	"js-yaml",
) as { load(text: string): any };

let root: string;
let previous: string;

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-platforms-")),
	);
	process.chdir(root);
	const quiet = () => true;
	jest.spyOn(process.stdout, "write").mockImplementation(quiet);
	jest.spyOn(console, "log").mockImplementation(quiet);
	jest.spyOn(console, "warn").mockImplementation(quiet);
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

const FILES = {
	github: ".github/workflows/ci.yml",
	gitlab: ".gitlab-ci.yml",
	circleci: ".circleci/config.yml",
	jenkins: "Jenkinsfile",
	bitbucket: "bitbucket-pipelines.yml",
	azure: "azure-pipelines.yml",
};
type Platform = keyof typeof FILES;
type Command = "cicd" | "containerize";
type PackageManager = "npm" | "pnpm";
const PLATFORMS = Object.keys(FILES) as Array<Platform>;
const CASES = (["cicd", "containerize"] as const).flatMap((command) =>
	PLATFORMS.flatMap((platform) =>
		(["npm", "pnpm"] as const).map(
			(manager): [Command, Platform, PackageManager] => [
				command,
				platform,
				manager,
			],
		),
	),
);

/** A copy of a starter, with the lockfile of a package manager. */
function starter(manager: PackageManager, engines?: string): void {
	const from = path.join(PACKAGES, "../templates/application");
	for (const file of ["package.json", "src"])
		fs.cpSync(path.join(from, file), file, { recursive: true });
	fs.writeFileSync(
		manager === "npm" ? "package-lock.json" : "pnpm-lock.yaml",
		manager === "npm" ? "{}" : "lockfileVersion: '9.0'\n",
	);
	if (engines === undefined) return;
	const manifest = JSON.parse(fs.readFileSync("package.json", "utf8"));
	manifest.engines = { node: engines };
	fs.writeFileSync("package.json", JSON.stringify(manifest));
}

async function generate(
	command: Command,
	platform: Platform,
	more = {},
): Promise<string> {
	if (command === "cicd")
		await generateCICD({
			platform,
			strategy: "comprehensive",
			includeSecurity: true,
			includeE2E: false,
			includeCoverage: true,
			deployTarget: "kubernetes",
			branch: "main",
			force: true,
			...more,
		});
	else
		await containerizeProject({
			target: "docker",
			environment: "production",
			preset: "standard",
			analyze: true,
			skipCompose: true,
			includeCi: true,
			ciPlatform: platform,
			includeE2E: false,
			force: true,
			...more,
		});
	const file =
		command === "containerize" && platform === "github"
			? ".github/workflows/cd-docker.yml"
			: FILES[platform];
	return fs.readFileSync(file, "utf8");
}

/** What runs on the main branch: each job after the ones that it waits for. */
function jobs(platform: Platform, file: string): Array<string> {
	const text = (part: unknown) => JSON.stringify(part).replace(/\\"/g, '"');
	if (platform === "jenkins") {
		expect(file.split("{")).toHaveLength(file.split("}").length);
		return file.split(/\n\s+stage\('/).slice(1);
	}

	const doc = yaml.load(file);
	/** Sorts by what a job waits for, and fails where nothing orders two. */
	const chain = (
		all: Record<string, unknown>,
		needs: (name: string) => Array<string>,
		last: string,
	): Array<string> => {
		const before = needs(last).flatMap((name) => chain(all, needs, name));
		return [...before, text(all[last])];
	};
	const list = (value?: string | Array<string>) =>
		value === undefined ? [] : [value].flat();

	if (platform === "github")
		return chain(doc.jobs, (name) => list(doc.jobs[name].needs), "deploy");
	if (platform === "gitlab") {
		const all = Object.values<any>(doc).filter((job) => job?.stage);
		for (const { stage } of all) expect(doc.stages).toContain(stage);
		return doc.stages.flatMap((stage: string) =>
			all.filter((job) => job.stage === stage).map(text),
		);
	}
	if (platform === "circleci") {
		const flow = Object.values<any>(doc.workflows).find((one) => one.jobs);
		const requires = (name: string) =>
			list(
				flow.jobs.find(
					(job: any) => typeof job === "object" && job[name],
				)?.[name].requires,
			);
		return chain(doc.jobs, requires, "deploy");
	}
	if (platform === "bitbucket")
		return doc.pipelines.branches.main.flatMap(({ step }: any) =>
			step.script.map(text),
		);
	return chain(
		Object.fromEntries(doc.stages.map((one: any) => [one.stage, one])),
		(name) =>
			list(doc.stages.find((one: any) => one.stage === name).dependsOn),
		"Deploy",
	);
}

/** The image that a run pushes, as each part of the file names it. */
const PUSHED: Record<Command, Record<Platform, string>> = {
	cicd: {
		github: "${{ needs.docker.outputs.image }}",
		gitlab: "$DOCKER_IMAGE:$CI_COMMIT_SHA",
		circleci:
			"$CIRCLE_PROJECT_USERNAME/$CIRCLE_PROJECT_REPONAME:$CIRCLE_SHA1",
		jenkins: "${IMAGE}",
		bitbucket: "${DOCKER_IMAGE}:${BITBUCKET_COMMIT}",
		azure: "$(imageName):$(Build.BuildId)",
	},
	containerize: {
		github: "@${{ needs.build.outputs.digest }}",
		gitlab: "$DOCKER_USERNAME/$DOCKER_IMAGE:$CI_COMMIT_SHORT_SHA",
		circleci: "$DOCKER_LOGIN/expressots-app:$CIRCLE_SHA1",
		jenkins: "${env.IMAGE}",
		bitbucket: "${DOCKER_USERNAME}/expressots-app:${BITBUCKET_COMMIT}",
		azure: "$(dockerImage):$(Build.BuildId)",
	},
};
const PUSH =
	/docker push|docker\/push"|docker\/build-push-action|"command":"(push|buildAndPush)"|\.push\(\)/;
/** What stops for a critical weakness, and not only lists it. */
const STOP =
	/CRITICAL[^]*ignore-unfixed[^]*exit-code(?: |'?: '|":")1|--severity CRITICAL --ignore-unfixed/;

describe.each(CASES)("%s, %s, %s", (command, platform, manager) => {
	it("scans and deploys the image that this run pushed, on Node 24", async () => {
		starter(manager);
		const file = await generate(command, platform);

		const run = jobs(platform, file);
		const all = run.join("\n");
		const image = PUSHED[command][platform];
		const push = all.search(PUSH);
		const stop = all.search(/ignore-unfixed/);
		const deploy = run.at(-1)!;

		expect(push).toBeGreaterThan(-1);
		expect(stop).toBeGreaterThan(push);
		expect(all).toMatch(STOP);
		expect(all.lastIndexOf(image)).toBeGreaterThan(stop);
		expect(deploy + run.at(-2)).toContain(image);
		// Nothing deploys the tag that the next run moves.
		expect(deploy).not.toMatch(/:latest/);
		expect(all.slice(stop)).not.toContain(":latest");

		const scanned = {
			github: "steps.build.outputs.digest",
			jenkins: '"$IMAGE"',
			azure: "docker run --rm",
		} as Partial<Record<Platform, string>>;
		const scans = file
			.split("\n")
			.filter((line) => /trivy(@| )?.*image |image-ref:/.test(line))
			.filter((line) => !/^\s*(#|\/\/)/.test(line));
		expect(scans).toHaveLength(2);
		for (const line of scans)
			expect(line).toContain(scanned[platform] ?? image);

		expect(file).toMatch(
			/node:24|node-version: '24'|NODE_VERSION: '24'|nodeVersion: '24|versionSpec: '24|nodejs-24|NodeJS-24|NODE_VERSION = '24/i,
		);
		expect(file).not.toMatch(/node:(1\d|2[0-3])\b/);
	});

	it("installs with the project's package manager, which it sets up", async () => {
		starter(manager);
		const file = await generate(command, platform);

		if (manager === "npm") {
			expect(file).not.toContain("pnpm");
			return;
		}
		const install = "pnpm install --frozen-lockfile";
		const lines = file.split("\n").filter((line) => line.includes(install));
		expect(lines.length).toBeGreaterThan(0);
		if (platform === "github") {
			// The cache of setup-node asks pnpm for its directory.
			const setups = file.split("pnpm/action-setup@").length;
			expect(setups).toBe(file.split("actions/setup-node@").length);
			expect(file.indexOf("pnpm/action-setup@")).toBeLessThan(
				file.indexOf("actions/setup-node@"),
			);
			return;
		}
		for (const line of lines)
			expect(line).toMatch(
				/npm install -g pnpm@\d+\.\d+\.\d+ && pnpm install --frozen-lockfile/,
			);
		// The user of CircleCI's image may not write the global packages.
		expect(file.includes("sudo npm install -g pnpm")).toBe(
			platform === "circleci",
		);
	});
});

it("the image installs with the pnpm of the pipeline", async () => {
	starter("pnpm");
	const file = await generate("containerize", "gitlab");
	const [, version] = /npm install -g pnpm@(\S+)/.exec(file)!;
	expect(fs.readFileSync("Dockerfile", "utf8")).toContain(
		`corepack prepare pnpm@${version} --activate`,
	);
});

describe("the Node version", () => {
	it.each([
		["^20.0.0", "20"],
		[">=20.19.0", "24"],
	])("engines.node %s: both commands take %s", async (engines, major) => {
		starter("npm", engines);
		for (const command of ["cicd", "containerize"] as const)
			expect(await generate(command, "gitlab")).toContain(
				`node:${major}-alpine`,
			);
		expect(fs.readFileSync("Dockerfile", "utf8")).toContain(
			`FROM node:${major}-alpine`,
		);
	});

	it("--node-version wins", async () => {
		starter("npm", "^20.0.0");
		const file = await generate("cicd", "gitlab", { nodeVersion: "22" });
		expect(file).toContain("node:22-alpine");
		expect(file).not.toMatch(/node:2[04]/);
	});
});

it("GitLab: has no stage without a job, for any strategy", async () => {
	starter("npm");
	for (const command of ["cicd", "containerize"] as const)
		for (const strategy of ["basic", "comprehensive", "security-focused"]) {
			const doc = yaml.load(
				await generate(command, "gitlab", {
					strategy,
					ciStrategy: strategy,
				}),
			);
			const used = Object.values<any>(doc).map((job) => job?.stage);
			expect(
				doc.stages.filter((stage: string) => !used.includes(stage)),
			).toEqual([]);
		}
});

it.each(["standard", "minimal", "secure", "fast-startup", "multi-arch", "dev"])(
	"preset %s: the image has no npm, and calls none",
	async (preset) => {
		starter("npm");
		await generate("containerize", "github", { preset });
		const file = fs.readFileSync("Dockerfile", "utf8");
		const removal = file.search(/^RUN rm -rf [^]*?\/bin\/npm /m);
		expect(removal).toBeGreaterThan(-1);
		expect(file.slice(removal)).toContain("/usr/local/lib/node_modules");
		const after = file.slice(removal).split("yarn*\n").slice(1).join();
		expect(after).toContain("CMD ");
		expect(after).not.toMatch(/\b(npm|npx|pnpm|yarn|corepack)\b/);
	},
);
