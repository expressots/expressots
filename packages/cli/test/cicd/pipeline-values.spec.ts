/**
 * The options that a pipeline repeats, the versions of what it installs, and
 * what its jobs may do: read back from every file that the two commands write.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { generateCICD } from "../../src/cicd/form";
import {
	checkBranch,
	checkNodeVersion,
	checkRegistry,
} from "../../src/cicd/pipeline-values";
import { PIPELINE_FILES } from "../../src/cicd/pipeline-files";
import { containerizeProject } from "../../src/containerize/form";

/** By `requireActual`, as the package brings no types. */
const { load, loadAll } = jest.requireActual<{
	load(text: string): any;
	loadAll(text: string): Array<any>;
}>("js-yaml");

const TARGETS = [
	"none",
	"kubernetes",
	"ecs",
	"cloudrun",
	"railway",
	"render",
	"fly",
];
const READ = { contents: "read" };
const SCAN = { ...READ, "security-events": "write", actions: "read" };

let root: string;
let previous: string;

const read = (name: string): string => fs.readFileSync(name, "utf8");
const cicd = (more = {}): Promise<void> =>
	generateCICD({
		platform: "all",
		strategy: "comprehensive",
		includeSecurity: true,
		includeE2E: false,
		includeCoverage: true,
		deployTarget: "none",
		branch: "main",
		force: true,
		...more,
	} as Parameters<typeof generateCICD>[0]);
/** Every file of the project that is YAML, read as such. */
const parsed = (): Array<string> =>
	fs
		.readdirSync(".", { recursive: true, encoding: "utf8" })
		.filter((name) => /\.ya?ml$/.test(name) && !name.startsWith("pnpm"))
		.map((name) => {
			for (const document of loadAll(read(name)))
				expect(typeof document).toBe("object");
			return name;
		});
const permissions = (
	file: string,
): [unknown, Record<string, Record<string, string>>] => {
	const workflow = load(read(file));
	return [
		workflow.permissions,
		Object.fromEntries(
			Object.entries<any>(workflow.jobs)
				.filter(([, job]) => job.permissions)
				.map(([name, job]) => [name, job.permissions]),
		),
	];
};

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-pipeline-")),
	);
	process.chdir(root);
	const quiet = () => true;
	jest.spyOn(process.stdout, "write").mockImplementation(quiet);
	jest.spyOn(console, "log").mockImplementation(quiet);
	fs.writeFileSync(
		"package.json",
		'{ "name": "app", "scripts": { "build": "tsc", "lint": "eslint", "test": "jest" } }',
	);
	fs.writeFileSync("package-lock.json", "{}");
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

describe.each(TARGETS)("the pipelines that deploy to %s", (deployTarget) => {
	it("are YAML that keeps each value as text, and name one version of a tool", async () => {
		// Each of the two is a number without quotes.
		await cicd({
			deployTarget,
			branch: "1.0",
			dockerRegistry: "localhost:5000",
			nodeVersion: "22.10",
		});
		expect(parsed()).toHaveLength(5);

		const github = load(read(PIPELINE_FILES.github));
		expect(github.on.push.branches).toEqual(["1.0"]);
		expect(github.env.REGISTRY).toBe("localhost:5000");
		expect(github.env.NODE_VERSION).toBe("22.10");
		const azure = load(read(PIPELINE_FILES.azure));
		expect(azure.trigger.branches.include).toContain("1.0");
		const bitbucket = load(read(PIPELINE_FILES.bitbucket));
		expect(Object.keys(bitbucket.pipelines.branches)).toContain("1.0");
		for (const job of Object.values<any>(load(read(PIPELINE_FILES.gitlab))))
			for (const branch of Array.isArray(job?.only) ? job.only : [])
				expect(typeof branch).toBe("string");
		expect(read(PIPELINE_FILES.circleci)).not.toMatch(/(only:|-) 1\.0$/m);

		const all = Object.values(PIPELINE_FILES).map(read).join("\n");
		expect(all).not.toMatch(/@railway\/cli(?!@\d+\.\d+\.\d+\b)/);
		// Its makers gave the npm package up; their CLI has a version and a hash.
		expect(all).not.toMatch(/npx codecov/);
		expect(read(PIPELINE_FILES.circleci)).toMatch(
			/https:\/\/cli\.codecov\.io\/v\d+\.\d+\.\d+\/linux\/codecov &&\n\s+echo "[0-9a-f]{64} {2}\/tmp\/codecov" \| sha256sum -c - &&/,
		);
		if (deployTarget === "railway")
			expect(all.match(/@railway\/cli@/g)).toHaveLength(5);
	});

	it("let a GitHub job read, and write only what it uploads", async () => {
		await cicd({ platform: "github", deployTarget });
		expect(permissions(PIPELINE_FILES.github)).toEqual([
			READ,
			{ security: SCAN, docker: { ...READ, packages: "write" } },
		]);
	});
});

it.each(["development", "staging", "production", "all"])(
	"containerize writes YAML for %s, and its GitHub jobs read",
	async (environment) => {
		for (const [target, ciPlatform] of [
			["compose", "github"],
			["kubernetes", "gitlab"],
			["compose", "circleci"],
			["compose", "bitbucket"],
			["compose", "azure"],
		])
			await containerizeProject({
				target,
				environment,
				preset: "standard",
				analyze: true,
				includeCi: true,
				ciPlatform,
				force: true,
			} as Parameters<typeof containerizeProject>[0]);
		expect(parsed().length).toBeGreaterThan(8);
		// The image goes to Docker Hub, with a login of its own.
		expect(permissions(".github/workflows/cd-docker.yml")).toEqual([
			READ,
			{ security: SCAN },
		]);
	},
);

describe("an option that no pipeline can have", () => {
	it.each([
		[{ branch: "main]\nx: [y" }, /--branch.*"main" or/],
		[
			{ dockerRegistry: "https://ghcr.io" },
			/--docker-registry.*without "https/,
		],
		[{ nodeVersion: "lts/*" }, /--node-version.*"24"/],
	])("stops the command before it writes: %j", async (option, message) => {
		await expect(cicd(option)).rejects.toThrow(message);
		expect(fs.readdirSync(".").sort()).toEqual([
			"package-lock.json",
			"package.json",
		]);
	});

	it.each([
		[
			checkBranch,
			["main", "release/1.x", "été", "fix-#12", "a@b", "123"],
			[
				"",
				"-x",
				".x",
				"/x",
				"a/",
				"a..b",
				"a//b",
				"a/.b",
				"a.lock",
				"a.",
				"@",
				"a@{b",
				"a'b",
				"a b",
				"a*",
				"a:b",
				"a$b",
				"a\nb",
			],
		],
		[
			checkRegistry,
			[
				"ghcr.io",
				"docker.io",
				"localhost:5000",
				"1.dkr.ecr.eu-west-1.amazonaws.com",
				"reg.io/team/a_b",
			],
			[
				"",
				"https://x.io",
				"x.io/",
				"x io",
				"x:y",
				"$X",
				"x'",
				"x\n",
				"-x",
			],
		],
		[
			checkNodeVersion,
			["24", "22.10", "22.10.1"],
			["", "v24", "24.x", "lts", "24 ", "24\n", "24-alpine"],
		],
	] as Array<[(value: string) => true | string, string[], string[]]>)(
		"is told from one that it can: %p",
		(check, good, bad) => {
			for (const value of good)
				expect([value, check(value)]).toEqual([value, true]);
			for (const value of bad)
				expect([value, check(value)]).not.toEqual([value, true]);
		},
	);
});
