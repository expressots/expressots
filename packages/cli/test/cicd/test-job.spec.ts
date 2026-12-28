/**
 * The test job of `cicd` and of `containerize --include-ci`: where the `test`
 * script runs `expressots check`, it needs the variables of the application.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// A process gets 120 s, and some tests start several; one that hangs shows its output.
jest.setTimeout(370_000);

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { generateCICD } from "../../src/cicd/form";
import { findTestJob } from "../../src/cicd/test-job";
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
const TEMPLATES = path.resolve(__dirname, "../../../../templates");
const SECRETS = { ADMIN_TOKEN: "hidden-admin", MEMBER_TOKEN: "hidden-member" };

const cicd = async (
	platform: Platform,
	force = true,
	includeCoverage = true,
): Promise<string> => {
	await generateCICD({
		platform,
		strategy: "comprehensive",
		includeSecurity: true,
		includeE2E: false,
		includeCoverage,
		deployTarget: "none",
		branch: "main",
		nodeVersion: "22",
		force,
	});
	return fs.readFileSync(FILES[platform], "utf8");
};
const container = async (ciPlatform: Platform): Promise<string> => {
	await containerizeProject({
		target: "docker",
		environment: "production",
		preset: "standard",
		analyze: true,
		skipCompose: true,
		includeCi: true,
		ciPlatform,
		force: true,
	});
	return fs.readFileSync(
		ciPlatform === "github" ? ".github/workflows/cd-docker.yml" : FILES[ciPlatform],
		"utf8",
	);
};
const COMMANDS = { cicd, container };
const CASES = (["cicd", "container"] as const).flatMap((command) =>
	(Object.keys(FILES) as Array<Platform>).map((platform) => ({ command, platform })),
);

let root: string;
let previous: string;
let output: string;

/** A project of `expressots new`: the files of a starter in this repository. */
const starter = (name: string) =>
	["package.json", "src"].forEach((file) =>
		fs.cpSync(path.join(TEMPLATES, name, file), path.join(root, file), { recursive: true }),
	);
const put = (name: string, content: string) => {
	fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
	fs.writeFileSync(path.join(root, name), content);
};
const project = (scripts: object, env = "") => {
	put("package.json", JSON.stringify({ name: "app", scripts }));
	put(
		"src/env.ts",
		`import { defineEnv } from "@expressots/core/next";\nexport const env = defineEnv(z.object({ ${env} }));\n`,
	);
};

/** The lines of the pipeline that check the variables and run the tests. */
const testCommands = (file: string): Array<string> =>
	[
		...file.matchAll(
			/^\s*(?:(?:- )?(?:run|command|script): |- |sh ')?((?:set -e$|test -n |case |(?:\w+=\S+ )*npm run (?:test|coverage)\b).*?)'?$/gm,
		),
	].map(([, line]) => line);

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-tests-")));
	process.chdir(root);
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

describe.each(CASES)("$command, $platform", ({ command, platform }) => {
	const generate = () => COMMANDS[command](platform);

	it("gives the tests of the v5 starter its variables, and lists them", async () => {
		starter("v5-preview");
		put(".env", "ADMIN_TOKEN=hidden-admin\nMEMBER_TOKEN=hidden-member\n");
		const file = await generate();

		for (const name of Object.keys(SECRETS)) {
			const passed = {
				github: `          ${name}: \${{ secrets.${name} }}\n`,
				azure: `              ${name}: $(${name})\n`,
				jenkins: `                ${name} = credentials('${name}')\n`,
			};
			expect(file).toContain(
				passed[platform as keyof typeof passed] ?? `test -n "\${${name}:+set}" || {`,
			);
			expect(output).toContain(name);
		}
		expect(output.match(/Make values for tests, not those of production/g)).toHaveLength(1);
		expect(file + output).not.toContain("hidden");
	});

	it("leaves the pipeline of a v4 project as it is", async () => {
		starter("application");
		const file = await generate();
		expect(file).not.toMatch(/is not set|npm run (test|coverage)\n\s+env:/);

		// Not even where the application requires variables: jest does not start it.
		put(
			"src/main.ts",
			'import { bootstrap } from "@expressots/core";\nbootstrap(App, { envFileConfig: { required: ["API_KEY"] } });\n',
		);
		expect(await generate()).toBe(file);
		expect(output).not.toContain("Make values for tests");
	});

	// The commands are for the shells of Linux runners.
	(process.platform === "win32" ? it.skip : it)("stops and names what is missing", async () => {
		put("stub/npm", '#!/bin/sh\necho "tests ran with $ADMIN_TOKEN" | sed s/hidden/seen/\n');
		fs.chmodSync("stub/npm", 0o755);
		const run = (lines: Array<string>, env: object) => {
			// Azure's shell alone goes on after a command that fails.
			const { status, stdout, stderr } = spawnSync(
				"sh",
				platform === "azure" ? [] : ["-e"],
				{
					input: lines.join("\n"),
					encoding: "utf8",
					env: { PATH: `${root}/stub${path.delimiter}${process.env.PATH}`, ...env },
				},
			);
			return { status, text: stdout + stderr };
		};
		starter("v5-preview");
		const lines = testCommands(await generate());
		const all = run(lines, SECRETS);
		expect(all.status).toBe(0);
		expect(all.text).toContain("tests ran with seen-admin");

		// Jenkins stops at a credential that it does not find, and names it.
		if (platform === "jenkins") return;
		// Azure gives the text $(NAME) for a variable that nobody set.
		const missing = platform === "azure" ? "$(MEMBER_TOKEN)" : "";
		const { status, text } = run(lines, { ...SECRETS, MEMBER_TOKEN: missing });
		expect(status).toBe(1);
		expect(text).toMatch(/^MEMBER_TOKEN is not set\. Add it to [^\n]+\.\n$/);
		expect(/from a fork/.test(text)).toBe(platform !== "bitbucket");

		starter("application");
		expect(run(testCommands(await generate()), {}).status).toBe(0);
	});
});

it.each([true, false])("runs the bare command for a v4 project, coverage: %s", async (includeCoverage) => {
	starter("application");
	const plain = includeCoverage ? "npm run coverage" : "npm run test";
	// These two show the coverage from a file in Cobertura's format.
	const cobertura = includeCoverage
		? "npm run coverage -- --coverageReporters=cobertura --coverageReporters=text"
		: plain;
	const expected = { gitlab: cobertura, azure: cobertura };
	for (const platform of Object.keys(FILES) as Array<Platform>) {
		const commands = testCommands(await cicd(platform, true, includeCoverage));
		expect(commands).toEqual([expected[platform as keyof typeof expected] ?? plain]);
	}
});

it("asks for no value of PORT and NODE_ENV, which are no secrets", async () => {
	project({ test: "expressots check && jest" }, "PORT: z.string(), NODE_ENV: z.string()");
	expect(await cicd("github")).toContain("run: PORT=3000 NODE_ENV=test npm run test -- --coverage\n");
	expect(await cicd("jenkins")).toContain("sh 'PORT=3000 NODE_ENV=test npm run test -- --coverage'");
	expect(output).not.toContain("Make values for tests");
});

it("gives GitHub's step for the coverage the variables", async () => {
	project({ test: "expressots check && jest" }, "API_KEY: z.string()");
	expect(await cicd("github")).toMatch(
		/run: \|\n {10}test -n "\$\{API_KEY:\+set\}"[^\n]+\n {10}npm run test -- --coverage\n {8}env:\n {10}API_KEY: \$\{\{ secrets\.API_KEY \}\}\n/,
	);
});

it("names what the source does not say", async () => {
	project({ test: "expressots check && jest" }, "API_KEY: someSchema");
	await cicd("github");
	expect(output).toMatch(/does not say whether the application needs: API_KEY in src\/env\.ts/);
});

it("says nothing about a pipeline that it kept", async () => {
	project({ test: "expressots check && jest" }, "API_KEY: z.string()");
	await cicd("github");
	output = "";
	await cicd("github", false);
	expect(output).not.toContain("API_KEY");
});

it.each([
	[{ test: "expressots check && jest" }, true],
	[{ test: "npx ex check; jest" }, true],
	[{ test: "npm run check && jest", check: "expressots check" }, true],
	[{ pretest: "pnpm run check", check: "expressots check", test: "jest" }, true],
	[{ test: "npm run test" }, false],
	[{ test: "jest", check: "expressots check" }, false],
	[{}, false],
])("finds the check in the scripts: %j", (scripts, found) => {
	project(scripts);
	expect(findTestJob() !== undefined).toBe(found);
});
