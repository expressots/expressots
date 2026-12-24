/**
 * What the pipelines of `cicd` and `containerize --include-ci` run in a new
 * project of each starter, and that a step that fails is seen.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { generateCICD } from "../../src/cicd/form";
import { containerizeProject } from "../../src/containerize/form";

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
const PLATFORMS = Object.keys(FILES) as Array<Platform>;
const CASES = (["cicd", "containerize"] as const).flatMap((command) =>
	PLATFORMS.map((platform) => ({ command, platform })),
);
const TEMPLATES = path.resolve(__dirname, "../../../../templates");
const STARTERS = [
	"application",
	"application-with-events",
	"micro",
	"v5-preview",
];
const LOCKFILES = {
	npm: "package-lock.json",
	pnpm: "pnpm-lock.yaml",
	yarn: "yarn.lock",
	bun: "bun.lock",
};

let root: string;
let previous: string;
let output: string;

const generate = async (
	command: Command,
	platform: Platform,
	more = {},
): Promise<string> => {
	output = "";
	if (command === "cicd") {
		await generateCICD({
			platform,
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
	} else {
		await containerizeProject({
			target: "docker",
			environment: "production",
			preset: "standard",
			analyze: true,
			skipCompose: true,
			includeCi: true,
			ciPlatform: platform,
			includeE2E: true,
			force: true,
			...more,
		});
	}
	const file =
		command === "containerize" && platform === "github"
			? ".github/workflows/cd-docker.yml"
			: FILES[platform];
	return fs.readFileSync(file, "utf8");
};

/** A project of `expressots new`, with the lockfile of a package manager. */
const starter = (
	name: string,
	packageManager: keyof typeof LOCKFILES = "npm",
): void => {
	for (const file of ["package.json", "src"])
		fs.cpSync(path.join(TEMPLATES, name, file), file, { recursive: true });
	fs.writeFileSync(LOCKFILES[packageManager], "");
};
const project = (scripts: object, devDependencies: object = {}): void => {
	fs.mkdirSync("src", { recursive: true });
	fs.writeFileSync(
		"package.json",
		JSON.stringify({ name: "app", scripts, devDependencies }),
	);
	fs.writeFileSync("package-lock.json", "");
};
/** The scripts of package.json that a file runs. */
const scriptsIn = (file: string): Array<string> =>
	[...file.matchAll(/\b(?:npm|pnpm|bun) run ([\w:-]+)/g)].map(
		([, name]) => name,
	);
const count = (text: string, part: string): number =>
	text.split(part).length - 1;

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-checks-")),
	);
	process.chdir(root);
	const keep = (text: unknown) => {
		output += `${text}\n`;
		return true;
	};
	jest.spyOn(process.stdout, "write").mockImplementation(keep);
	jest.spyOn(console, "log").mockImplementation(keep);
	jest.spyOn(console, "warn").mockImplementation(keep);
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

describe.each(CASES)("$command, $platform", ({ command, platform }) => {
	it("runs only scripts that the starter has, and its tests once", async () => {
		for (const name of STARTERS) {
			starter(name);
			const { scripts } = JSON.parse(
				fs.readFileSync("package.json", "utf8"),
			);
			const run = scriptsIn(await generate(command, platform));
			expect(run.filter((script) => !scripts[script])).toEqual([]);
			expect(
				run.filter((script) => /test|cov/.test(script)),
			).toHaveLength(1);
		}
	});

	it("has a lint job only where there is a script for it", async () => {
		starter("application");
		expect(await generate(command, platform)).toContain("npm run lint");
		expect(output).not.toContain("No lint job");

		starter("v5-preview");
		const file = await generate(command, platform);
		// Neither a job, nor a stage, nor a job that waits for one.
		expect(file.replace(/^#.*$/gm, "")).not.toMatch(/lint/i);
		expect(count(output, "No lint job")).toBe(1);
		expect(output).toMatch(/No lint job: [^\n]*"lint" script[^\n]*--force/);
	});

	it("hides no failure, but for a report and what it says is informative", async () => {
		for (const name of STARTERS) {
			starter(name);
			const lines = (await generate(command, platform)).split("\n");
			lines.forEach((line, index) => {
				if (
					!/\|\| (true|echo)|exit-code:? '?0|continue-?on-?error|allow_failure|allow(Missing|EmptyResults)|if_error/i.test(
						line,
					)
				)
					return;
				expect(
					lines.slice(Math.max(0, index - 14), index + 1).join("\n"),
				).toMatch(/does not stop the pipeline|the pipeline goes on/);
				expect(line).not.toMatch(
					/ run (lint|format|test|coverage|build)/,
				);
			});
		}
	});

	it("says once that there is no lockfile, or that git leaves it out", async () => {
		starter("application");
		fs.writeFileSync(
			".gitignore",
			"node_modules\n# package-lock.json\n*.log\n",
		);
		await generate(command, platform);
		expect(output).not.toMatch(/lockfile|package-lock/i);

		fs.appendFileSync(".gitignore", "/package-lock.json\n");
		await generate(command, platform);
		expect(count(output, "package-lock.json is in .gitignore")).toBe(1);

		fs.rmSync("package-lock.json");
		await generate(command, platform);
		expect(output).toMatch(/No lockfile: [^\n]*commit the lockfile/);
		expect(count(output, "No lockfile")).toBe(1);
	});
});

describe("format", () => {
	it.each([
		["application", 'npx prettier --check "src/**/*.ts" "test/**/*.ts"'],
		["micro", 'npx prettier --check "src/**/*.ts"'],
	])(
		"checks the files of the %s starter and changes none",
		async (name, command) => {
			starter(name);
			const file = await generate("containerize", "github");
			expect(file).toContain(`        run: ${command}\n`);
			expect(file).not.toMatch(/run format|--write/);
		},
	);

	it("has no step without Prettier", async () => {
		starter("v5-preview");
		expect(await generate("containerize", "github")).not.toMatch(
			/format(ting)?$|prettier/im,
		);
	});

	it("takes a script that checks, not one that writes", async () => {
		project({ test: "jest", "format:check": "biome format src" });
		expect(await generate("containerize", "github")).toContain(
			"run: npm run format:check\n",
		);
		project(
			{ test: "jest", "format:check": "prettier --write src" },
			{ prettier: "3" },
		);
		expect(await generate("containerize", "github")).toContain(
			"run: npx prettier --check src\n",
		);
	});
});

describe("coverage", () => {
	const FLAG = {
		npm: "npm run test -- --coverage",
		pnpm: "pnpm run test --coverage",
		yarn: "yarn test --coverage",
		bun: "bun run test --coverage",
	};
	const packageManagers = Object.keys(LOCKFILES) as Array<
		keyof typeof LOCKFILES
	>;

	it.each(packageManagers)(
		"gives the test script its argument with %s",
		async (name) => {
			starter("v5-preview", name);
			for (const command of ["cicd", "containerize"] as const) {
				const file = await generate(command, "github");
				expect(file).toMatch(new RegExp(`^ +${FLAG[name]}$`, "m"));
				expect(count(file, "--coverage")).toBe(1);
				// The step gets what the check of the application needs.
				expect(file).toMatch(
					/--coverage\n +env:\n +ADMIN_TOKEN: \$\{\{ secrets\.ADMIN_TOKEN \}\}/,
				);
			}
		},
	);

	it.each([
		[
			"coverage",
			{ test: "jest", coverage: "jest --coverage" },
			["coverage"],
		],
		[
			"test:coverage",
			{ test: "jest", "test:coverage": "jest --coverage" },
			["test:coverage"],
		],
		[
			"test:cov",
			{ test: "jest", "test:cov": "jest --coverage" },
			["test:cov"],
		],
		[
			"other tests",
			{ test: "jest", coverage: "c8 mocha" },
			["test", "coverage"],
		],
		[
			"a pretest",
			{ pretest: "x", test: "jest", coverage: "jest --coverage" },
			["test", "coverage"],
		],
	])(
		"takes the script of the project: %s",
		async (_name, scripts, expected) => {
			project(scripts);
			for (const { command, platform } of CASES)
				expect(scriptsIn(await generate(command, platform))).toEqual(
					expect.arrayContaining(expected),
				);
			const run = scriptsIn(
				await generate("cicd", "github", { includeE2E: false }),
			);
			expect(run.filter((script) => /test|cov/.test(script))).toEqual(
				expected,
			);
		},
	);

	it.each([
		["Mocha", { test: "mocha" }, {}],
		["another command after Jest", { test: "jest && echo done" }, {}],
		[
			"Vitest without its coverage package",
			{ test: "vitest run" },
			{ vitest: "3" },
		],
	])("has no step for %s, and says so", async (_name, scripts, packages) => {
		project(scripts, packages);
		for (const { command, platform } of CASES) {
			const file = await generate(command, platform);
			expect(file).toMatch(/npm run test\b(?! -- )/);
			// Neither an upload nor a report of a coverage that nobody made.
			expect(file.replace(/^#.*$/gm, "")).not.toMatch(
				/coverage|codecov/i,
			);
			expect(count(output, "No coverage step")).toBe(1);
		}
	});

	it("runs Vitest with its coverage package", async () => {
		project(
			{ test: "vitest run" },
			{ vitest: "3", "@vitest/coverage-v8": "3" },
		);
		expect(await generate("cicd", "github")).toContain(
			"run: npm run test -- --coverage\n",
		);
		expect(await generate("cicd", "azure")).toContain(
			"--coverage.reporter=cobertura",
		);
	});
});

describe("image scan", () => {
	const PUSHED =
		"image-ref: ${{ fromJSON(steps.meta.outputs.json).tags[0] }}@${{ steps.build.outputs.digest }}";

	it.each(["cicd", "containerize"] as const)(
		"GitHub, %s: stops for a critical weakness of the pushed image, before a deployment",
		async (command) => {
			starter("application");
			const file = await generate(command, "github", {
				deployTarget: "kubernetes",
			});
			const push = file.indexOf("docker/build-push-action");
			const [, list, stop] = file.split(PUSHED);
			expect(count(file, PUSHED)).toBe(2);
			expect(file).not.toMatch(/image-ref: .*latest/);
			// The step whose digest it takes comes first, the deployment last.
			expect(file.slice(0, push)).toMatch(
				/id: meta\n[^]*id: build\n +uses: $/,
			);
			expect(push).toBeLessThan(file.indexOf(PUSHED));
			expect(file.lastIndexOf(PUSHED)).toBeLessThan(
				file.search(/^ {2}deploy/m),
			);

			expect(list).toMatch(/severity: 'HIGH,CRITICAL'\n +exit-code: '0'/);
			expect(stop).toMatch(
				/severity: 'CRITICAL'\n +ignore-unfixed: true\n[^]*?exit-code: '1'/,
			);
			// Only the step above it, for its reader, may pass over a weakness.
			expect(stop.split(/\n\n/)[0]).not.toContain("continue-on-error");
		},
	);

	it("Azure: the same, for the image of this build", async () => {
		starter("application");
		const file = await generate("cicd", "azure", {
			deployTarget: "kubernetes",
		});
		expect(count(file, "$(imageName):$(Build.BuildId)$")).toBe(2);
		expect(file).toContain("--severity HIGH,CRITICAL --exit-code 0");
		expect(file).toMatch(
			/--severity CRITICAL --ignore-unfixed .*--exit-code 1/,
		);
		expect(file).not.toMatch(/trivy@1/);
	});
});

it("says that the end-to-end job does not run for a pull request", async () => {
	starter("application");
	const manifest = JSON.parse(fs.readFileSync("package.json", "utf8"));
	manifest.scripts["test:e2e"] = "jest e2e";
	fs.writeFileSync("package.json", JSON.stringify(manifest));

	const file = await generate("containerize", "github");
	expect(file).toMatch(
		/ {2}# [^\n]*from a fork gets no secrets[^\n]*\n {2}# [^\n]*\n {2}e2e[^]*?if: github\.event_name != 'pull_request'/,
	);
	expect(output).toMatch(
		/end-to-end job does not run for a pull request: one from a fork/,
	);
});
