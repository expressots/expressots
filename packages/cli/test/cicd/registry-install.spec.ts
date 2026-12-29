/**
 * The steps of a pipeline that install on its runner, for a project whose
 * registry asks for a token: each has it, and no other step does.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// A process gets 120 s, and some tests start several; one that hangs shows its output.
jest.setTimeout(250_000);

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { generateCICD } from "../../src/cicd/form";
import { containerizeProject } from "../../src/containerize/form";

/** By `requireActual`, as the package brings no types. */
const { load } = jest.requireActual<{ load(text: string): any }>("js-yaml");

const FILES = {
	github: ".github/workflows/ci.yml",
	gitlab: ".gitlab-ci.yml",
	circleci: ".circleci/config.yml",
	bitbucket: "bitbucket-pipelines.yml",
	azure: "azure-pipelines.yml",
	jenkins: "Jenkinsfile",
};
type Platform = keyof typeof FILES;
const PLATFORMS = Object.keys(FILES) as Array<Platform>;
const YAML = PLATFORMS.filter((platform) => platform !== "jenkins");
/** `yarn` is Yarn Classic, `berry` is Yarn 2 and later. */
const MANAGERS = ["npm", "pnpm", "yarn", "berry", "bun"] as const;
type Manager = (typeof MANAGERS)[number];
const LOCKFILES: Record<Manager, string> = {
	npm: "package-lock.json",
	pnpm: "pnpm-lock.yaml",
	yarn: "yarn.lock",
	berry: "yarn.lock",
	bun: "bun.lock",
};
const GENERATORS = ["cicd", "containerize"] as const;
type Generator = (typeof GENERATORS)[number];

/** An install of the project or an audit, not `npm install -g`. */
const INSTALL =
	/\b(npm ci|pnpm install|yarn install|bun install|(npm|pnpm|yarn|bun) audit)\b/;

let previous: string;
let root: string;
let output: string;

function project(manager: Manager, token?: string): void {
	fs.writeFileSync(
		"package.json",
		JSON.stringify({
			name: "shop",
			scripts: {
				build: "tsc",
				lint: "eslint .",
				test: "jest",
				"test:e2e": "jest e2e",
			},
			...(manager === "berry" ? { packageManager: "yarn@4.9.2" } : {}),
		}),
	);
	fs.writeFileSync(
		LOCKFILES[manager],
		manager === "pnpm" ? "lockfileVersion: '9.0'\n" : "",
	);
	if (token === undefined) return;
	if (manager === "berry")
		fs.writeFileSync(".yarnrc.yml", `npmAuthToken: "${token}"\n`);
	else
		fs.writeFileSync(".npmrc", `//npm.example.test/:_authToken=${token}\n`);
}

async function generate(
	generator: Generator,
	platform: Platform,
): Promise<string> {
	if (generator === "cicd")
		await generateCICD({
			platform,
			strategy: "comprehensive",
			includeSecurity: true,
			branch: "main",
		} as Parameters<typeof generateCICD>[0]);
	else
		await containerizeProject({
			target: "docker",
			preset: "standard",
			environment: "production",
			analyze: true,
			includeCi: true,
			ciPlatform: platform,
		} as Parameters<typeof containerizeProject>[0]);
	const file =
		generator === "containerize" && platform === "github"
			? ".github/workflows/cd-docker.yml"
			: FILES[platform];
	return fs.readFileSync(file, "utf-8");
}

type Step = { run: string; env: Record<string, string> };

/** Each command of a pipeline in YAML, with the variables of its step. */
function steps(value: any): Array<Step> {
	if (!value || typeof value !== "object") return [];
	if (Array.isArray(value))
		return value.flatMap((item) =>
			typeof item === "string" ? [{ run: item, env: {} }] : steps(item),
		);
	const run = [value.run, value.bash, value.script, value.command].find(
		(each) => typeof each === "string",
	);
	return run === undefined
		? Object.values(value).flatMap(steps)
		: [{ run, env: value.env ?? {} }];
}

/** Runs a step in which the package manager is replaced by `instead`. */
function execute(
	run: string,
	instead: string,
	env: Record<string, string>,
): { status: number | null; text: string } {
	const script = run.replace(/npm ci/, instead);
	const { status, stdout, stderr } = spawnSync("sh", ["-e"], {
		input: script,
		env: { PATH: process.env.PATH, ...env },
		encoding: "utf-8",
	});
	return { status, text: stdout + stderr };
}

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-install-")),
	);
	process.chdir(root);
	output = "";
	const keep = (...text: Array<unknown>): boolean => {
		output += `${text.join(" ")}\n`;
		return true;
	};
	jest.spyOn(process.stdout, "write").mockImplementation(keep);
	for (const name of ["log", "warn", "error"] as const)
		jest.spyOn(console, name).mockImplementation(keep);
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

describe.each(GENERATORS)("%s", (generator) => {
	describe.each(MANAGERS)("with %s", (manager) => {
		it.each(YAML)(
			"gives the installs on %s a variable, and no other step",
			async (platform) => {
				project(manager, "${NPM_TOKEN}");
				const document = load(await generate(generator, platform));
				// The step on Azure that empties what is not set reads it too.
				const all = steps(document).filter(
					({ run }) => !run.includes("task.setvariable"),
				);
				const installs = all.filter(({ run }) => INSTALL.test(run));
				// The orb of CircleCI installs for npm and Yarn Classic.
				if (!JSON.stringify(document).includes("node/install-packages"))
					expect(installs.length).toBeGreaterThan(0);

				const value = {
					github: "${{ secrets.NPM_TOKEN }}",
					azure: "$(NPM_TOKEN)",
				}[platform as string];
				for (const { run, env } of installs) {
					expect(env).toEqual(value ? { NPM_TOKEN: value } : {});
					expect(
						run.includes("NPM_CONFIG_USERCONFIG=.npmrc pnpm "),
					).toBe(manager === "pnpm");
					if (value && !run.includes("audit"))
						expect(run).toContain("NPM_TOKEN is not set. Add it");
				}
				for (const step of all.filter((one) => !installs.includes(one)))
					expect(step.env.NPM_TOKEN).toBeUndefined();

				// Yarn stops at every command when the variable is not there.
				const yarn = manager === "yarn" || manager === "berry";
				if (platform === "github")
					expect(document.env.NPM_TOKEN).toBe(yarn ? "" : undefined);
				const scripts = all.filter(({ run }) =>
					/\byarn (lint|test|build)/.test(run),
				);
				for (const { run } of scripts)
					expect(run.includes("NPM_TOKEN= yarn ")).toBe(
						platform === "azure",
					);
			},
		);

		it("gives the installs on Jenkins a variable", async () => {
			project(manager, "${NPM_TOKEN}");
			const text = await generate(generator, "jenkins");
			const lines = text.split("\n");
			const installs = lines.flatMap((line, index) =>
				INSTALL.test(line) && line.includes("sh '") ? [index] : [],
			);
			expect(installs.length).toBeGreaterThan(0);
			for (const index of installs)
				expect(lines[index - 1].trim()).toBe(
					"withCredentials([string(credentialsId: 'NPM_TOKEN', variable: 'NPM_TOKEN')]) {",
				);
			expect(text).not.toMatch(/sh 'yarn (lint|test|build)/);
		});

		it.each(PLATFORMS)(
			"changes nothing on %s without a token",
			async (platform) => {
				project(manager);
				expect(await generate(generator, platform)).not.toMatch(
					/NPM_TOKEN|NPMRC|USERCONFIG|umask|is not set\. Add it.*install/,
				);
			},
		);
	});

	// Yarn 2 and later has no such file: the CLI asks for a variable there.
	describe.each(MANAGERS.filter((each) => each !== "berry"))(
		"with a file of %s",
		(manager) => {
			it.each(YAML)(
				"writes it for each install on %s",
				async (platform) => {
					project(manager, "word");
					const all = steps(
						load(await generate(generator, platform)),
					);
					const installs = all.filter(({ run }) => INSTALL.test(run));
					expect(installs.length).toBeGreaterThan(0);
					for (const { run } of installs) {
						expect(run).toMatch(
							/^\(\n {2}if \[ ! -e \.npmrc \]; then\n/,
						);
						expect(run).toMatch(/\n\)( \|\| true)?\n?$/);
						expect(run).toContain("trap 'rm -f .npmrc' EXIT");
					}
					expect(
						all.filter(({ run }) => run.includes("printenv")),
					).toHaveLength(installs.length);
				},
			);

			it("writes it for each install on Jenkins", async () => {
				project(manager, "word");
				const text = await generate(generator, "jenkins");
				const scripts = text.match(/sh '''[^]*?'''/g) ?? [];
				const installs = scripts.filter((each) => INSTALL.test(each));
				expect(installs.length).toBeGreaterThan(0);
				for (const each of installs)
					expect(each).toContain("printenv NPMRC > .npmrc");
				expect(text).not.toMatch(
					new RegExp(`sh '[^'].*${INSTALL.source}`),
				);
			});
		},
	);
});

describe("the file with the token", () => {
	// Windows keeps no such mode. The steps themselves run on Linux.
	const mode =
		process.platform === "win32"
			? /^-.* \.npmrc\n$/
			: /^-rw------- .* \.npmrc\n$/;
	const text = "//npm.example.test/:_authToken=word";

	async function install(platform: Platform): Promise<string> {
		project("npm", "word");
		const all = steps(load(await generate("cicd", platform)));
		fs.rmSync(".npmrc");
		return all.find(({ run }) => run.includes("npm ci"))!.run;
	}

	it.each(YAML)("is there for the install alone on %s", async (platform) => {
		const run = await install(platform);
		const done = execute(run, "ls -l .npmrc; cat .npmrc > seen", {
			NPMRC: text,
		});
		expect(done).toEqual({
			status: 0,
			text: expect.stringMatching(mode),
		});
		expect(fs.readFileSync("seen", "utf-8")).toBe(`${text}\n`);
		expect(fs.existsSync(".npmrc")).toBe(false);

		// It goes after an install that fails, too.
		expect(execute(run, "false", { NPMRC: text }).status).toBe(1);
		expect(fs.existsSync(".npmrc")).toBe(false);
	});

	it.each(YAML)(
		"does not replace one of the checkout on %s",
		async (platform) => {
			const run = await install(platform);
			fs.writeFileSync(".npmrc", "from=git\n");
			expect(execute(run, "true", { NPMRC: text }).status).toBe(0);
			expect(fs.readFileSync(".npmrc", "utf-8")).toBe("from=git\n");
		},
	);

	it.each(YAML)("is named on %s when it is missing", async (platform) => {
		const run = await install(platform);
		for (const env of platform === "azure"
			? [{ NPMRC: "$(NPMRC)" }, {}]
			: [{}]) {
			const { status, text } = execute(run, "true", env as any);
			expect(status).toBe(1);
			expect(text).toContain("NPMRC is not set. Add it to ");
			expect(fs.existsSync(".npmrc")).toBe(false);
		}
	});
});

describe("an optional variable", () => {
	it.each(["github", "azure"] as const)(
		"keeps its default on %s, where a missing one is empty",
		async (platform) => {
			project("berry", "${NPM_TOKEN-none}");
			const all = steps(load(await generate("cicd", platform)));
			const installs = all.filter(({ run }) => INSTALL.test(run));
			for (const { run } of installs) {
				expect(run).toMatch(
					/^test -n "\$\{NPM_TOKEN:\+set\}" \|\| unset NPM_TOKEN\n/,
				);
				expect(run).not.toContain("is not set");
				const first = run.split("\n")[0];
				const seen = (NPM_TOKEN: string): string =>
					execute(`${first}\necho "\${NPM_TOKEN-none}"`, "", {
						NPM_TOKEN,
					}).text;
				expect(seen("")).toBe("none\n");
				expect(seen("word")).toBe("word\n");
			}
		},
		1_210_000,
	);

	it("needs no such line where empty has the default", async () => {
		project("berry", "${NPM_TOKEN:-none}");
		expect(await generate("cicd", "github")).not.toContain("unset");
	});

	it("is emptied before each install on Azure", async () => {
		project("npm", "${NPM_TOKEN?}");
		const all = steps(load(await generate("cicd", "azure")));
		const installs = all.flatMap(({ run }, index) =>
			run === "npm ci" ? [index] : [],
		);
		expect(installs.length).toBeGreaterThan(0);
		for (const index of installs)
			expect(all[index - 1].run).toContain(
				"##vso[task.setvariable variable=NPM_TOKEN]",
			);
	});

	it("stops no install on Jenkins", async () => {
		project("npm", "${NPM_TOKEN?}");
		expect(await generate("cicd", "jenkins")).toMatch(
			/withCredentials\(credentials\) \{\n\s+sh 'npm ci'/,
		);
	});
});

it("names a secret once in the next steps", async () => {
	project("npm", "${NPM_TOKEN}");
	// The tests load the application, which stops without it, too.
	const pkg = JSON.parse(fs.readFileSync("package.json", "utf-8"));
	pkg.scripts.test = "expressots check && jest";
	fs.writeFileSync("package.json", JSON.stringify(pkg));
	fs.mkdirSync("src");
	fs.writeFileSync(
		"src/main.ts",
		'import { bootstrap } from "@expressots/core";\nbootstrap(App, { envFileConfig: { required: ["NPM_TOKEN"] } });\n',
	);
	await generate("cicd", "github");
	expect(output.match(/• NPM_TOKEN/g)).toHaveLength(1);
});
