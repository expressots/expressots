/**
 * What `containerize` and `cicd` write for a project whose packages come from
 * a registry that asks for a token: each install has it, and no image keeps it.
 */

import { execFileSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { generateCICD } from "../../src/cicd/form";
import { containerizeProject } from "../../src/containerize/form";
import {
	describeCiSecrets,
	findRegistry,
	flyBuildSecrets,
} from "../../src/utils/registry";

/** By `requireActual`, as the package brings no types. */
const { load } = jest.requireActual<{ load(text: string): any }>("js-yaml");

const HOST = "npm.example.test";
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
const PRESETS = ["standard", "minimal", "secure", "fast-startup", "multi-arch"];
const INSTALL =
	/\b(npm (ci|install(?! -g))|pnpm install|yarn (install|workspaces)|bun install)\b/;

let root: string;
let previous: string;
let output: string;

const read = (name: string): string => fs.readFileSync(name, "utf-8");
const write = (name: string, text: string): void =>
	fs.writeFileSync(name, text);

function project(manager: Manager): void {
	const berry = manager === "berry" ? { packageManager: "yarn@4.9.2" } : {};
	write(
		"package.json",
		JSON.stringify({
			name: "shop",
			scripts: { build: "tsc", dev: "expressots dev" },
			...berry,
		}),
	);
	write(
		LOCKFILES[manager],
		manager === "pnpm" ? "lockfileVersion: '9.0'\n" : "",
	);
}

function registry(manager: Manager, token: string): void {
	if (manager === "berry")
		write(
			".yarnrc.yml",
			`npmScopes:\n  shop:\n    npmRegistryServer: "https://${HOST}"\n    npmAuthToken: "${token}"\n`,
		);
	else
		write(
			".npmrc",
			`@shop:registry=https://${HOST}/\n//${HOST}/:_authToken=${token}\n`,
		);
}

const containerize = (more = {}): Promise<void> =>
	containerizeProject({
		target: "docker",
		preset: "standard",
		environment: "production",
		analyze: true,
		...more,
	} as Parameters<typeof containerizeProject>[0]);

const cicd = (platform: string, deployTarget?: string): Promise<void> =>
	generateCICD({
		platform,
		strategy: "comprehensive",
		includeSecurity: true,
		branch: "main",
		deployTarget,
	} as Parameters<typeof generateCICD>[0]);

/** The instructions of a Dockerfile, each on one line. */
const instructions = (name: string): Array<string> =>
	read(name)
		.replace(/\\\n\s*/g, "")
		.split("\n")
		.filter((line) => /^[A-Z]+ /.test(line));
const installs = (name: string): Array<string> =>
	instructions(name).filter(
		(line) => line.startsWith("RUN ") && INSTALL.test(line),
	);

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-registry-")),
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

describe.each(MANAGERS)("containerize with %s", (manager) => {
	beforeEach(() => project(manager));

	it.each(PRESETS)(
		"gives every install of %s the token of a variable",
		async (preset) => {
			registry(manager, "${NPM_TOKEN}");
			await containerize({ preset });
			const all = installs("Dockerfile");
			expect(all.length).toBeGreaterThan(0);
			for (const line of all) {
				expect(line).toContain("--mount=type=secret,id=NPM_TOKEN ");
				expect(line).toContain(
					"NPM_TOKEN is missing. Set it, and build with:",
				);
				expect(line).toContain(
					'NPM_TOKEN="$(cat /run/secrets/NPM_TOKEN)" ',
				);
				expect(
					line.includes("NPM_CONFIG_USERCONFIG=/app/.npmrc "),
				).toBe(manager === "pnpm");
			}
			expect(read("Dockerfile")).not.toMatch(/^(ARG|ENV) .*TOKEN/m);
			expect(output).toContain(
				"docker build --secret id=NPM_TOKEN,env=NPM_TOKEN -t myapp .",
			);
			expect(output).toContain("Set NPM_TOKEN in the shell");
		},
	);

	it("copies the settings before the first install, and names no secret without a token", async () => {
		const file = manager === "berry" ? ".yarnrc.yml" : ".npmrc";
		write(
			file,
			manager === "berry"
				? "nodeLinker: node-modules\n"
				: "registry=https://registry.npmjs.org/\nnode-linker=hoisted\n",
		);
		for (const environment of ["production", "development"]) {
			await containerize({ environment });
			const name =
				environment === "production"
					? "Dockerfile"
					: `Dockerfile.${environment}`;
			const lines = instructions(name);
			const copy = lines.findIndex(
				(line) =>
					line.startsWith("COPY ") &&
					line.includes(`${file.slice(0, -1)}[${file.slice(-1)}]`),
			);
			expect(copy).toBeGreaterThan(-1);
			expect(copy).toBeLessThan(
				lines.findIndex(
					(line) => line.startsWith("RUN ") && INSTALL.test(line),
				),
			);
			expect(read(name)).not.toContain("secret");
		}
		expect(read("docker-compose.yml")).not.toContain("secrets");
		expect(output).toContain("docker build -t myapp .");
		expect(output).not.toContain("asks for a token");
	});

	it("gives the compose files the secret", async () => {
		registry(manager, "${NPM_TOKEN}");
		await containerize({ environment: "development" });
		const compose = load(read("docker-compose.development.yml"));
		expect(compose.services.app.build.secrets).toEqual(["NPM_TOKEN"]);
		expect(compose.secrets).toEqual({
			NPM_TOKEN: { environment: "NPM_TOKEN" },
		});
		expect(installs("Dockerfile.development")[0]).toContain(
			"-f Dockerfile.development .",
		);
	});

	if (manager === "berry") {
		it("asks for a variable in place of the token itself", async () => {
			registry(manager, "word");
			const why = 'such as npmAuthToken: "${NPM_TOKEN}"';
			await expect(containerize()).rejects.toThrow(why);
			expect(fs.existsSync("Dockerfile")).toBe(false);
			await expect(cicd("github")).rejects.toThrow(why);
		});
		return;
	}

	it("mounts a file that has the token itself, and keeps it out of the image", async () => {
		registry(manager, "word");
		await containerize();
		for (const line of installs("Dockerfile")) {
			expect(line).toContain(
				"--mount=type=secret,id=npmrc,target=/app/.npmrc ",
			);
			expect(line).toContain(".npmrc is missing. Build with:");
		}
		expect(read(".dockerignore").split("\n")).toContain("**/.npmrc");
		expect(read(".dockerignore")).not.toMatch(/^!.*npmrc/m);
		expect(load(read("docker-compose.yml")).secrets).toEqual({
			npmrc: { file: ".npmrc" },
		});
		expect(output).toContain(
			"docker build --secret id=npmrc,src=.npmrc -t myapp .",
		);
		expect(output).not.toContain("in the shell");
		for (const name of fs.readdirSync("."))
			if (name !== ".npmrc" && fs.statSync(name).isFile())
				expect(read(name)).not.toMatch(/\bword\b/);
	});
});

it("lets the commands of Yarn run without the variable", async () => {
	project("berry");
	registry("berry", "${NPM_TOKEN}");
	await containerize();
	expect(read("Dockerfile")).toContain("RUN NPM_TOKEN= yarn build");
	await containerize({ environment: "development" });
	expect(read("Dockerfile.development")).toContain(
		'CMD ["env", "NPM_TOKEN=", "yarn", "dev"]',
	);
});

it("says which kept file does not fit a token that came later", async () => {
	project("npm");
	await containerize();
	registry("npm", "word");
	output = "";
	await containerize();
	for (const name of ["Dockerfile", "docker-compose.yml"])
		expect(output).toContain(
			`${name} was kept, and does not have the secret npmrc for the registry. Write it again with --force.`,
		);
	expect(output).toContain(
		".dockerignore was kept, and does not leave out .npmrc",
	);
	await containerize({ force: true });
	output = "";
	await containerize();
	expect(output).not.toContain("does not have the secret");
	expect(output).not.toContain("does not leave out");
});

it("names a registry that has no token beside it", async () => {
	project("npm");
	write(".npmrc", `@shop:registry=https://${HOST}/\n`);
	await containerize();
	expect(output).toContain(`If ${HOST} asks for a token`);
	expect(read("Dockerfile")).not.toContain("secret");
});

it.each([
	["npm", ".npmrc", "; //a.test/:_authToken=${A}\n", []],
	["npm", ".npmrc", "cache=${HOME}/npm\nalways-auth=true\n", []],
	["npm", ".npmrc", "//a.test/:_password=word\n", ["npmrc"]],
	["npm", ".npmrc", "//a.test/:_auth = ${AUTH}\n", ["AUTH"]],
	["npm", ".npmrc", "registry=https://me:word@a.test/\n", ["npmrc"]],
	["yarn", ".yarnrc", '"//a.test/:_authToken" "word"\n', ["yarnrc"]],
	["bun", "bunfig.toml", '[install.scopes]\na = { token = "$A" }\n', ["A"]],
	["bun", "bunfig.toml", '[install.scopes]\na.token = "word"\n', ["bunfig"]],
] as const)("finds the secrets of %s in %s: %s", (manager, file, text, ids) => {
	project(manager);
	write(file, text);
	expect(findRegistry(manager).secrets.map(({ id }) => id)).toEqual(ids);
});

/** What each package manager makes of a form, measured with its releases. */
it.each([
	["npm", ".npmrc", "${A?}", ["A?"]],
	["npm", ".npmrc", "${A:-b}", []],
	["pnpm", ".npmrc", "${A?}", ["A?"]],
	["pnpm", ".npmrc", "${A-b}", ["A?"]],
	["pnpm", ".npmrc", "${A:-}", ["A?"]],
	["pnpm", ".npmrc", "${A}:${B:-b}", ["A", "B?"]],
	["yarn", ".npmrc", "${A:-b}", []],
	["berry", ".yarnrc.yml", "${A}", ["A"]],
	["berry", ".yarnrc.yml", "${A-b}", ["A?"]],
	["berry", ".yarnrc.yml", "${A:-}", ["A?"]],
	["berry", ".yarnrc.yml", "${A?}", []],
	["bun", ".npmrc", "${A?}", ["A?"]],
	["bun", ".npmrc", "$A", ["A"]],
	["bun", ".npmrc", "${A:-b}", []],
] as const)("reads a token of %s in %s: %s", (manager, _file, form, found) => {
	project(manager);
	registry(manager, form);
	const { secrets } = findRegistry(manager === "berry" ? "yarn" : manager);
	expect(
		secrets.map(({ id, optional }) => `${id}${optional ? "?" : ""}`),
	).toEqual(found);
});

describe("an optional variable", () => {
	it("needs only one place without a default to be required", () => {
		project("berry");
		write(
			".yarnrc.yml",
			'npmRegistryServer: "${URL:-https://a.test}"\nnpmAuthToken: "${A:-}"\nnpmScopes:\n  b:\n    npmAuthToken: "${A}"\n  c:\n    npmAuthToken: "${A:-}"\n',
		);
		expect(findRegistry("yarn").secrets).toEqual([
			{
				id: "URL",
				env: "URL",
				optional: true,
				what: "A setting in .yarnrc.yml",
			},
			{
				id: "A",
				env: "A",
				optional: false,
				what: "The registry's token",
			},
		]);
	});

	it.each([
		["berry", "${NPM_TOKEN:-}"],
		["npm", "${NPM_TOKEN?}"],
		["pnpm", "${NPM_TOKEN-none}"],
		["bun", "${NPM_TOKEN?}"],
	] as const)("stops no build of %s without it", async (manager, form) => {
		project(manager);
		registry(manager, form);
		for (const environment of ["production", "development"]) {
			await containerize({ environment });
			const name =
				environment === "production"
					? "Dockerfile"
					: `Dockerfile.${environment}`;
			for (const line of installs(name)) {
				// The user of the development image reads it too.
				expect(line).toContain(
					environment === "production"
						? "--mount=type=secret,id=NPM_TOKEN "
						: "--mount=type=secret,mode=0444,id=NPM_TOKEN ",
				);
				expect(line).toContain(
					'if [ -s /run/secrets/NPM_TOKEN ]; then export NPM_TOKEN="$(cat /run/secrets/NPM_TOKEN)"; fi; ',
				);
			}
			const text = read(name);
			expect(text).toContain(
				"# Optional, the build works without: NPM_TOKEN\n",
			);
			// Empty is not unset: `-` and `:-` differ there.
			expect(text).not.toMatch(/exit 1|NPM_TOKEN= |"NPM_TOKEN="/);
		}
		expect(read("docker-compose.yml")).toContain(
			"environment: NPM_TOKEN # optional\n",
		);
		expect(output).toContain("Optional: NPM_TOKEN. The build reads it");
		expect(output).not.toContain("Set NPM_TOKEN in the shell");
	});

	it("stands beside a required one", async () => {
		project("berry");
		registry("berry", "${NPM_USER:-me}:${NPM_TOKEN}");
		await containerize();
		for (const line of installs("Dockerfile")) {
			expect(line).toContain("if [ -s /run/secrets/NPM_USER ]");
			expect(line).toContain("NPM_TOKEN is missing.");
			expect(line).toContain("fi; test -s /run/secrets/NPM_TOKEN");
		}
		expect(read("Dockerfile")).toContain("RUN NPM_TOKEN= yarn build");
	});
});

describe("the pipelines", () => {
	const FILES = {
		github: ".github/workflows/ci.yml",
		gitlab: ".gitlab-ci.yml",
		circleci: ".circleci/config.yml",
		jenkins: "Jenkinsfile",
		bitbucket: "bitbucket-pipelines.yml",
		azure: "azure-pipelines.yml",
	};
	type Platform = keyof typeof FILES;
	const platforms = Object.keys(FILES) as Array<Platform>;

	/** Each object in a document of YAML. */
	const objects = (value: any): Array<any> =>
		value && typeof value === "object"
			? [value, ...Object.values(value).flatMap(objects)]
			: [];

	/** What gives the secret to the build of the image. */
	function check(
		platform: Platform,
		text: string,
		id: string,
		variable: string,
	): void {
		const option = `--secret id=${id},env=${variable}`;
		if (platform === "jenkins") {
			expect(text).toContain(
				`withCredentials([string(credentialsId: '${variable}', variable: '${variable}')])`,
			);
			expect(text).toMatch(
				new RegExp(
					`docker\\.build\\(env\\.IMAGE, "${option} .*\\."\\)`,
				),
			);
			return;
		}
		const all = objects(load(text));
		if (platform === "github") {
			const builds = all.filter((step) =>
				step.uses?.startsWith("docker/build-push-action"),
			);
			expect(builds.length).toBeGreaterThan(0);
			for (const step of builds) {
				expect(step.with["secret-envs"].trim()).toBe(
					`${id}=${variable}`,
				);
				expect(step.env[variable]).toBe(`\${{ secrets.${variable} }}`);
			}
		} else if (platform === "azure") {
			const builds = all.filter(
				(step) =>
					step.task === "Docker@2" &&
					/build/.test(step.inputs?.command),
			);
			expect(builds.length).toBeGreaterThan(0);
			for (const step of builds) {
				expect(step.inputs.arguments).toBe(option);
				expect(step.env[variable]).toBe(`$(${variable})`);
			}
		} else if (platform === "circleci") {
			expect(all.map((one) => one.extra_build_args)).toContain(option);
		} else {
			const builds = text.match(/docker (buildx )?build .*/g) ?? [];
			expect(builds.length).toBeGreaterThan(0);
			for (const line of builds) expect(line).toContain(option);
		}
	}

	it.each(platforms)("give %s the secret of cicd", async (platform) => {
		project("npm");
		registry("npm", "${NPM_TOKEN}");
		await cicd(platform);
		check(platform, read(FILES[platform]), "NPM_TOKEN", "NPM_TOKEN");
		expect(output).toContain("NPM_TOKEN - The registry's token");
	});

	it.each(platforms)("give %s the text of a file", async (platform) => {
		project("npm");
		registry("npm", "word");
		await cicd(platform);
		check(platform, read(FILES[platform]), "npmrc", "NPMRC");
		expect(output).toContain("NPMRC - The text of .npmrc");
	});

	it.each(platforms)(
		"give %s the secret of containerize",
		async (ciPlatform) => {
			project("npm");
			registry("npm", "${NPM_TOKEN}");
			await containerize({ includeCi: true, ciPlatform });
			const file =
				ciPlatform === "github"
					? ".github/workflows/cd-docker.yml"
					: FILES[ciPlatform];
			check(ciPlatform, read(file), "NPM_TOKEN", "NPM_TOKEN");
		},
	);

	it.each(platforms)(
		"name no secret of a registry in %s without a token",
		async (platform) => {
			project("npm");
			await cicd(platform);
			expect(read(FILES[platform])).not.toMatch(
				/--secret|secret-envs|NPM_TOKEN|NPMRC|extra_build_args/,
			);
		},
	);

	it.each(platforms)(
		"do not need an optional one on %s",
		async (platform) => {
			project("npm");
			registry("npm", "${NPM_TOKEN?}");
			await cicd(platform);
			const text = read(FILES[platform]);
			if (platform === "jenkins") {
				expect(text).toContain("def credentials = []\n");
				expect(text).toContain("CredentialNotFoundException missing");
				expect(text).toContain("withCredentials(credentials) {");
			} else check(platform, text, "NPM_TOKEN", "NPM_TOKEN");
			expect(output).toContain(
				"NPM_TOKEN (optional) - The registry's token",
			);
		},
	);

	it("empty a variable that Azure does not have", async () => {
		project("npm");
		registry("npm", "${NPM_TOKEN?}");
		await cicd("azure");
		const azure = read(FILES.azure);
		await containerize({ includeCi: true, ciPlatform: "azure" });
		for (const text of [azure, read(FILES.azure)]) {
			const { steps } = objects(load(text)).find(
				({ steps }) => steps?.[0]?.bash && steps[1].task === "Docker@2",
			);
			const [{ bash, env }, next] = steps;
			expect(env).toEqual({ NPM_TOKEN: "$(NPM_TOKEN)" });
			expect(next.task).toBe("Docker@2");
			// Azure would take a name between `$(` and `)` for a variable.
			expect(bash).not.toContain(")");
			const run = (value: string): string =>
				execFileSync("bash", [], {
					input: bash,
					env: { ...process.env, NPM_TOKEN: value },
				}).toString();
			expect(run("$(NPM_TOKEN)")).toBe(
				"##vso[task.setvariable variable=NPM_TOKEN]\n",
			);
			expect(run("word")).toBe("");
		}
	}, 490_000);

	it("give Fly an optional one only when it is set", () => {
		project("npm");
		write(".npmrc", "//a.test/:_auth=${B}\ncache=${A?}\n");
		expect(flyBuildSecrets("npm")).toBe(
			' --build-secret B="$B" ${A:+--build-secret A="$A"}',
		);
		expect(describeCiSecrets("npm")).toEqual([
			"B - The registry's token, which the installs and the build of the image read",
			"A (optional) - A setting in .npmrc, which the installs and the build of the image read",
		]);
	});
});
