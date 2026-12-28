/**
 * The three promises of every pipeline, for a project of `expressots new` with
 * npm and with pnpm, and what each job calls with every package manager: Node 24, a scan of the image that the run pushed, and a
 * deployment of that same image.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { generateCICD } from "../../src/cicd/form";
import { containerizeProject } from "../../src/containerize/form";

/** By `requireActual`, as the package brings no types. */
const { load } = jest.requireActual<{ load(text: string): any }>("js-yaml");

const PACKAGES = path.resolve(__dirname, "../../..");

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
/** `yarn` is Yarn Classic, `berry` is Yarn 2 and later. */
type PackageManager = "npm" | "pnpm" | "bun" | "yarn" | "berry";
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
	const [lockfile, text] = {
		npm: ["package-lock.json", "{}"],
		pnpm: ["pnpm-lock.yaml", "lockfileVersion: '9.0'\n"],
		bun: ["bun.lock", "{}"],
		yarn: ["yarn.lock", ""],
		berry: ["yarn.lock", ""],
	}[manager];
	fs.writeFileSync(lockfile, text);
	const manifest = JSON.parse(fs.readFileSync("package.json", "utf8"));
	if (manager === "berry") manifest.packageManager = "yarn@4.9.2";
	if (engines !== undefined) manifest.engines = { node: engines };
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

	const doc = load(file);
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
});

/** The strings that a part of a file holds, in order, but for its titles. */
function strings(part: unknown): Array<string> {
	if (typeof part === "string") return [part];
	if (typeof part !== "object" || part === null) return [];
	return Object.entries(part)
		.filter(([key]) => !/^(name|displayName)$/.test(key))
		.flatMap(([, value]) => strings(value));
}

/** Everything that each job of a file runs, whether or not `main` runs it. */
function everyJob(platform: Platform, file: string): Record<string, string> {
	if (platform === "jenkins") {
		// One agent runs all stages, so what one installs, the next has.
		expect(file.match(/^\s*agent /gm)).toHaveLength(1);
		return { Jenkinsfile: file.replace(/^\s*\/\/.*$/gm, "") };
	}
	const doc = load(file);
	let all: Array<[string, Array<unknown>]>;
	if (platform === "github")
		all = Object.entries<any>(doc.jobs).map(([name, job]) => [
			name,
			job.steps,
		]);
	else if (platform === "gitlab")
		all = Object.entries<any>(doc)
			.filter(([, job]) => job?.script)
			.map(([name, job]) => [
				name,
				[
					`image: ${job.image?.name ?? job.image ?? doc.image}`,
					job.before_script ?? doc.before_script,
					job.script,
					job.after_script,
				],
			]);
	else if (platform === "circleci")
		all = Object.entries<any>(doc.jobs).map(([name, job]) => [
			name,
			job.steps.map((step: any) => doc.commands?.[step]?.steps ?? step),
		]);
	else if (platform === "bitbucket") {
		const steps = (part: any): Array<any> =>
			typeof part !== "object" || part === null
				? []
				: part.script
					? [part]
					: Object.values(part).flatMap(steps);
		all = steps(doc.pipelines).map((step, index) => [
			`${index} ${step.name}`,
			[
				`image: ${step.image?.name ?? step.image ?? doc.image}`,
				step.script,
				step["after-script"],
			],
		]);
	} else
		all = doc.stages.flatMap((stage: any) =>
			stage.jobs.map((job: any) => [
				job.job ?? job.deployment,
				job.steps ?? job.strategy,
			]),
		);
	return Object.fromEntries(
		all.map(([name, part]) => [name, strings(part).join("\n")]),
	);
}

/** A call of a package manager; `setup-node` calls the one that it caches. */
const CALLS: Record<PackageManager, RegExp> = {
	npm: /(?<![\w./-])(npm|npx) (?!install -g)[a-z-]/,
	pnpm: /(?<![\w./-])(pnpm|pnpx) [a-z-]|^pnpm$/m,
	bun: /(?<![\w./-])(bun|bunx) [a-z-]/,
	yarn: /(?<![\w./-])yarn [a-z-]|^yarn$/m,
	berry: /(?<![\w./-])yarn [a-z-]|^yarn$/m,
};
/** What brings it. npm comes with Node.js, and so with the image. */
const SETUP: Record<PackageManager, RegExp> = {
	npm: /^image: node:/m,
	pnpm: /npm install -g pnpm@\d+\.\d+\.\d+ |pnpm\/action-setup@/,
	bun: /npm install -g bun |oven-sh\/setup-bun@/,
	yarn: /command -v yarn \|\| npm install -g yarn &&/,
	berry: /command -v corepack \|\| (sudo )?npm install -g --force corepack && (sudo )?corepack enable/,
};
/** Where the machine has it: npm on the hosts, Yarn Classic on two of them. */
const HAS: Partial<Record<PackageManager, (platform: Platform) => boolean>> = {
	npm: (platform) => !["gitlab", "bitbucket"].includes(platform),
	yarn: (platform) => ["github", "circleci"].includes(platform),
};
/** What stops, or does nothing, with this package manager. */
const FOREIGN: Partial<Record<PackageManager, RegExp>> = {
	yarn: /yarn npm |--audit-level|--severity (moderate|high)|--immutable|corepack/,
	berry: /yarn audit|--audit-level|--frozen-lockfile|node\/install-packages/,
};

/** That no job calls a package manager before it has it, or in foreign words. */
function expectSetUp(
	manager: PackageManager,
	platform: Platform,
	file: string,
): Array<[string, string]> {
	const all = Object.entries(everyJob(platform, file));

	const wrong = all.flatMap(([name, text]) =>
		(
			[
				"npm",
				"pnpm",
				"bun",
				manager === "berry" ? "berry" : "yarn",
			] as const
		)
			.filter((one) => {
				const call = text.search(CALLS[one]);
				if (call < 0 || HAS[one]?.(platform)) return false;
				const setup = text.search(SETUP[one]);
				return setup < 0 || setup > call;
			})
			.map((one) => `${name}: ${one}`),
	);
	expect(wrong).toEqual([]);
	expect(all.some(([, text]) => CALLS[manager].test(text))).toBe(true);
	const foreign = FOREIGN[manager];
	if (foreign) expect(file).not.toMatch(foreign);

	// The user of CircleCI's image may not write the global packages.
	if (platform === "circleci")
		expect(file).not.toMatch(/(?<!sudo )(npm install -g|corepack enable)/);
	return all;
}

describe.each(
	(["cicd", "containerize"] as const).flatMap((command) =>
		PLATFORMS.flatMap((platform) =>
			(["basic", "comprehensive", "security-focused"] as const).map(
				(strategy) => [command, platform, strategy] as const,
			),
		),
	),
)("%s, %s, %s", (command, platform, strategy) => {
	it.each(["npm", "pnpm", "bun", "yarn", "berry"] as const)(
		"each job sets up %s before it calls it",
		async (manager) => {
			starter(manager);
			const file = await generate(command, platform, {
				strategy,
				ciStrategy: strategy,
				includeE2E: true,
			});
			expectSetUp(manager, platform, file);
		},
	);
});

describe.each(["yarn", "berry"] as const)("%s, with test:e2e", (manager) => {
	it.each([
		...PLATFORMS.map((platform) => ["cicd", platform] as const),
		// The other pipelines of `containerize` have no such job.
		["containerize", "github"] as const,
	])(
		"%s, %s: the e2e job sets it up, and runs it",
		async (command, platform) => {
			starter(manager);
			const manifest = JSON.parse(
				fs.readFileSync("package.json", "utf8"),
			);
			manifest.scripts["test:e2e"] = "node e2e.js";
			fs.writeFileSync("package.json", JSON.stringify(manifest));
			const file = await generate(command, platform, {
				includeE2E: true,
			});

			const e2e = expectSetUp(manager, platform, file).filter(
				([, text]) => /(?<![\w./-])yarn test:e2e$/m.test(text),
			);
			expect(e2e).toHaveLength(1);
		},
	);
});

it("the image installs with the pnpm of the pipeline", async () => {
	starter("pnpm");
	const file = await generate("containerize", "gitlab");
	const [, version] = /npm install -g pnpm@(\S+)/.exec(file)!;
	expect(fs.readFileSync("Dockerfile", "utf8")).toContain(
		`RUN npm install -g pnpm@${version}\n`,
	);
});

it.each(["npm", "pnpm", "bun"] as const)(
	"Node 26, which has no Corepack: no image with %s calls it",
	async (manager) => {
		for (const preset of ["standard", "minimal"]) {
			starter(manager, "^26");
			await generate("containerize", "gitlab", { preset });
			const file = fs.readFileSync("Dockerfile", "utf8");
			expect(file).toContain("FROM node:26");
			expect(file).not.toMatch(/corepack (enable|prepare)/);
		}
	},
);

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
			const doc = load(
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

it.each(["standard", "minimal", "secure", "fast-startup", "multi-arch"])(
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

it("Yarn Classic: audits by level, and the image has it on Node 26", async () => {
	starter("yarn");
	const setup = "command -v yarn || npm install -g yarn";
	const strategy = "security-focused";
	const cicd = await generate("cicd", "gitlab", { strategy });
	expect(cicd).toContain(`- ${setup} && yarn install --frozen-lockfile`);
	expect(cicd).toContain(`- ${setup} && yarn audit --level high`);
	expect(await generate("containerize", "gitlab")).toContain(
		"- yarn audit --level moderate",
	);
	expect(fs.readFileSync("Dockerfile", "utf8")).toContain(`RUN ${setup}\n`);
});

describe("Yarn Berry", () => {
	const COREPACK =
		"command -v corepack || npm install -g --force corepack && corepack enable";

	it("audits with `yarn npm audit`, and the image sets it up as the pipeline", async () => {
		starter("berry");
		const cicd = await generate("cicd", "gitlab", {
			strategy: "security-focused",
		});
		expect(cicd).toContain(`- ${COREPACK} && yarn install --immutable`);
		expect(cicd).toContain(
			`- ${COREPACK} && yarn npm audit --all --recursive --severity high`,
		);
		expect(await generate("containerize", "gitlab")).toContain(
			"- yarn npm audit --all --recursive --severity moderate",
		);
		const image = fs.readFileSync("Dockerfile", "utf8");
		expect(image).toContain(`RUN ${COREPACK}\n`);
		// Neither has to be in the repository, and COPY stops without one.
		expect(image).toContain(
			"COPY .yarnrc.ym[l] ./\nCOPY .yar[n]/ ./.yarn/",
		);
	});

	it.each(
		(["cicd", "containerize"] as const).flatMap((command) =>
			PLATFORMS.map((platform) => [command, platform] as const),
		),
	)(
		"%s, %s: a Yarn in the repository starts without Corepack",
		async (command, platform) => {
			starter("yarn");
			fs.writeFileSync(
				".yarnrc.yml",
				"yarnPath: .yarn/releases/yarn-4.9.2.cjs\n",
			);
			const file = await generate(command, platform);
			expect(file).toContain("yarn install --immutable");
			expect(file).not.toContain("corepack");
		},
	);
});

describe("CircleCI: the deployment to Kubernetes", () => {
	const steps = async (): Promise<Array<any>> => {
		starter("npm");
		return load(await generate("cicd", "circleci")).jobs.deploy.steps;
	};
	const run = (command: string, KUBE_CONFIG: string) =>
		spawnSync("sh", ["-e"], {
			input: command,
			env: { PATH: process.env.PATH, HOME: root, KUBE_CONFIG },
			encoding: "utf8",
		});

	/** The job runs in Linux; Windows has no `sh` of its own. */
	const inShell = process.platform === "win32" ? it.skip : it;

	it("gives kubectl the cluster of KUBE_CONFIG", async () => {
		const all = await steps();
		const configure = all.findIndex(
			(step) => step.run?.name === "Configure kubectl",
		);
		const first = all.findIndex((step) =>
			/^\s*kubectl /m.test(step.run?.command),
		);
		expect(configure).toBeGreaterThan(-1);
		expect(first).toBeGreaterThan(configure);
		expect(fs.readFileSync(FILES.circleci, "utf8")).toMatch(
			/# KUBE_CONFIG, .*kubeconfig\n\s+# in base64\n/,
		);
	});

	inShell(
		"writes the kubeconfig, and prints nothing",
		async () => {
			const configure = (await steps()).find(
				(step) => step.run?.name === "Configure kubectl",
			);
			const kubeconfig = "apiVersion: v1\nkind: Config\n";
			const { status, stdout, stderr } = run(
				configure.run.command,
				Buffer.from(kubeconfig).toString("base64"),
			);
			expect([status, stdout, stderr]).toEqual([0, "", ""]);
			const written = path.join(root, ".kube/config");
			expect(fs.readFileSync(written, "utf8")).toBe(kubeconfig);
			expect(fs.statSync(written).mode & 0o077).toBe(0);
		},
		130_000,
	);

	inShell(
		"stops without KUBE_CONFIG, and says where to add it",
		async () => {
			const configure = (await steps()).find(
				(step) => step.run?.name === "Configure kubectl",
			);
			const { status, stdout } = run(configure.run.command, "");
			expect(status).toBe(1);
			expect(stdout).toBe(
				"KUBE_CONFIG is not set. Add it to the environment variables of the project.\n",
			);
		},
		130_000,
	);
});
