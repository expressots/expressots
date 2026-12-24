/**
 * `expressots containerize` and the files that are there already: without
 * `--force` each stays byte for byte as it is, for every target.
 */

import * as fs from "node:fs";
import https from "node:https";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { containerizeProject } from "../../src/containerize/form";
import { StandIns } from "../support/stand-ins";

jest.setTimeout(60_000);

type Options = Parameters<typeof containerizeProject>[0];

const LOCAL = [".dockerignore", "docker-setup.js"];
const CI = [
	".github/workflows/cd-docker.yml",
	".gitlab-ci.yml",
	".circleci/config.yml",
	"Jenkinsfile",
	"bitbucket-pipelines.yml",
	"azure-pipelines.yml",
];
const K8S = ["deployment", "service", "configmap"].map(
	(name) => `k8s/${name}.yaml`,
);

/** What is asked for, and every file it writes in a project with a local package. */
const TARGETS: Array<[string, Partial<Options>, Array<string>]> = [
	["docker", {}, ["Dockerfile", "docker-compose.yml", ...LOCAL]],
	[
		"docker development",
		{ environment: "development" },
		["Dockerfile.development", "docker-compose.development.yml", ...LOCAL],
	],
	[
		"compose staging",
		{ target: "compose", environment: "staging" },
		["Dockerfile.staging", "docker-compose.staging.yml", ...LOCAL],
	],
	[
		"compose all",
		{ target: "compose", environment: "all" },
		[
			"Dockerfile",
			"Dockerfile.development",
			"docker-compose.yml",
			"docker-compose.development.yml",
			...LOCAL,
		],
	],
	["kubernetes", { target: "kubernetes" }, ["Dockerfile", ...K8S, ...LOCAL]],
	[
		"docker --skip-compose --include-ci",
		{ skipCompose: true, includeCi: true, ciPlatform: "all" },
		["Dockerfile", ...CI, ...LOCAL],
	],
];

let project: string;
let previous: string;
let output: string;

const file = (name: string) => path.join(project, name);
const read = (name: string) => fs.readFileSync(file(name));
const text = (name: string) => read(name).toString("utf8");
const put = (name: string, content: string | Buffer) => {
	fs.mkdirSync(path.dirname(file(name)), { recursive: true });
	fs.writeFileSync(file(name), content);
};
/** The files of the project, with `/`. */
const all = () =>
	(fs.readdirSync(project, { recursive: true }) as Array<string>)
		.filter((name) => fs.statSync(file(name)).isFile())
		.map((name) => name.split(path.sep).join("/"))
		.sort();

/** An edited file: line ends of Windows, no last one, and no UTF-8. */
const edited = (name: string) =>
	Buffer.concat([Buffer.from(`# my ${name}\r\n\tx `), Buffer.from([0xff])]);

const containerize = (options: Partial<Options> = {}) => {
	output = "";
	return containerizeProject({
		target: "docker",
		environment: "production",
		preset: "standard",
		analyze: true,
		skipCompose: false,
		includeCi: false,
		...options,
	});
};

const manifest = (scripts = "") => `{
    "name": "my-app",${scripts}
    "dependencies": {
        "lib": "file:../lib-1.0.0.tgz"
    }
}
`;

beforeEach(() => {
	previous = process.cwd();
	project = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-existing-")),
	);
	process.chdir(project);
	put("package.json", manifest());
	jest.spyOn(process.stdout, "write").mockImplementation((chunk) => {
		output += String(chunk);
		return true;
	});
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(project, { recursive: true, force: true });
});

describe.each(TARGETS)("containerize %s", (_, options, files) => {
	it("creates its files, and no other", async () => {
		await containerize(options);

		expect(all()).toEqual([...files, "package.json"].sort());
		for (const name of files) expect(output).toContain(`Created ${name}`);
		expect(output).not.toContain("Kept");
		expect(output).not.toContain("Files were kept");
	});

	it("keeps every file that exists, and says how to write it again", async () => {
		await containerize(options);
		for (const name of files) put(name, edited(name));
		const before = text("package.json");

		await containerize(options);

		for (const name of files) {
			expect([name, read(name)]).toEqual([name, edited(name)]);
			expect(output).toContain(`Kept ${name}`);
		}
		expect(text("package.json")).toBe(before);
		expect(output).toContain("Nothing to write");
		expect(output).toContain("--force");
		expect(output).not.toMatch(/Created|Replaced|may not fit/);
	});

	it("creates the one that is missing beside those it keeps", async () => {
		await containerize(options);
		for (const missing of files) {
			for (const name of files) put(name, edited(name));
			fs.rmSync(file(missing));

			await containerize(options);

			for (const name of files)
				expect([name, read(name).equals(edited(name))]).toEqual([
					name,
					name !== missing,
				]);
			expect(output).toContain(`Created: ${missing}\n`);
			expect(output).toContain("--force");
		}
	});

	it("writes all of them again with --force, and says which it replaced", async () => {
		await containerize(options);
		const generated = files.map((name) => [name, text(name)]);
		const [missing, ...rest] = files;
		for (const name of rest) put(name, edited(name));
		fs.rmSync(file(missing));

		await containerize({ ...options, force: true });

		expect(files.map((name) => [name, text(name)])).toEqual(generated);
		expect(output).toContain(`Created: ${missing}\n`);
		for (const name of rest) expect(output).toContain(`Replaced ${name}`);
		expect(output).not.toContain("Kept");
	});
});

describe("the files of --env development", () => {
	it.each<[string, Partial<Options>]>([
		["the pipeline builds it", { includeCi: true }],
		["Kubernetes runs its image", { target: "k8s" }],
	])("have the production Dockerfile where %s", async (_, options) => {
		await containerize({ environment: "development", ...options });

		expect(all()).toContain("Dockerfile");
		expect(all()).not.toContain("docker-compose.yml");
	});

	it("the next steps name them", async () => {
		await containerize({ environment: "development" });

		expect(output).toContain("docker build -f Dockerfile.development -t");
		expect(output).toContain(
			"docker compose -f docker-compose.development.yml up",
		);
	});
});

describe("the files name each other", () => {
	/** Every Dockerfile that a compose file or a pipeline names. */
	const named = () =>
		all()
			.filter((name) => /compose|\.yml$|Jenkinsfile/.test(name))
			.flatMap((name) =>
				[
					...text(name).matchAll(
						/(?:dockerfile: |file: |Dockerfile: '\*\*\/|docker build -f |"-f )(Dockerfile[.\w]*)/g,
					),
				].map(([, dockerfile]) => [name, dockerfile]),
			);

	it.each<[string, Partial<Options>, string]>([
		["docker staging", { environment: "staging" }, "Dockerfile.staging"],
		[
			"compose staging",
			{ target: "compose", environment: "staging" },
			"Dockerfile.staging",
		],
		["docker production", {}, "Dockerfile"],
	])("%s: each names the Dockerfile that is there", async (_, options, file) => {
		await containerize({ ...options, includeCi: true, ciPlatform: "all" });

		expect(all().filter((name) => name.startsWith("Dockerfile"))).toEqual([
			file,
		]);
		const names = named();
		// Compose, six pipelines, and Jenkins builds twice.
		expect(names).toHaveLength(8);
		for (const [, dockerfile] of names) expect(dockerfile).toBe(file);
	});

	it("development: Compose has its own, and the pipelines production's", async () => {
		await containerize({
			environment: "development",
			includeCi: true,
			ciPlatform: "all",
		});

		for (const [name, dockerfile] of named())
			expect(dockerfile).toBe(
				name.startsWith("docker-compose")
					? "Dockerfile.development"
					: "Dockerfile",
			);
	});
});

it("asks the network for no template", async () => {
	const get = jest.spyOn(https, "get").mockImplementation(() => {
		throw new Error("offline");
	});

	await containerize({ includeCi: true });
	await containerize({ target: "k8s", force: true });

	expect(get).not.toHaveBeenCalled();
});

describe("a kept file and a new one that belong together", () => {
	it.each<[string, string, Partial<Options>]>([
		["Dockerfile", "docker-compose.yml", {}],
		["docker-compose.yml", "Dockerfile", {}],
		[
			"Dockerfile.development",
			"docker-compose.development.yml",
			{ environment: "development" },
		],
		["docker-setup.js", "Dockerfile", { skipCompose: true }],
		["Dockerfile", "k8s/deployment.yaml", { target: "k8s" }],
		[
			"Dockerfile.staging",
			"docker-compose.staging.yml",
			{ environment: "staging" },
		],
		["k8s/deployment.yaml", "k8s/service.yaml", { target: "k8s" }],
		[
			"Dockerfile",
			".gitlab-ci.yml",
			{ includeCi: true, ciPlatform: "all" },
		],
	])("%s may not fit the new %s: it says so", async (kept, made, options) => {
		put(kept, "# mine\n");

		await containerize(options);

		const [line] = output.match(/^.*may not fit.*$/gm)!;
		expect(line).toContain(`${kept} was kept`);
		expect(line).toContain(made);
	});

	it("says nothing of files that have nothing to do with each other", async () => {
		put(".circleci/config.yml", "# mine\n");
		put("docker-compose.yml", "# mine\n");
		await containerize({ skipCompose: true });

		await containerize({
			skipCompose: true,
			includeCi: true,
			ciPlatform: "circleci",
		});

		expect(output).not.toContain("may not fit");
	});
});

describe("package.json of a project with local packages", () => {
	const scripts = () => JSON.parse(text("package.json")).scripts;

	it("gets the scripts it lacks, and is otherwise as it was", async () => {
		await containerize();

		expect(text("package.json")).toBe(
			manifest().replace(
				/\n}\n$/,
				`,
    "scripts": {
        "docker:setup": "node docker-setup.js",
        "docker:build": "npm run docker:setup && docker build -t my-app .",
        "docker:run": "docker run -p 3000:3000 my-app"
    }
}
`,
			),
		);
	});

	it.each([
		["tabs", manifest().replace(/ {4}/g, "\t")],
		["line ends of Windows", manifest().replace(/\n/g, "\r\n")],
		["no last line end", manifest().trimEnd()],
	])("keeps %s", async (_, before) => {
		put("package.json", before);

		await containerize();

		const { scripts: _added, ...rest } = JSON.parse(text("package.json"));
		expect(rest).toEqual(JSON.parse(before));
		const lines = before.trimEnd().split("\n").slice(0, -2);
		expect(text("package.json").startsWith(lines.join("\n"))).toBe(true);
		expect(text("package.json").endsWith("\r\n")).toBe(
			before.endsWith("\r\n"),
		);
		expect(text("package.json").endsWith("\n")).toBe(before.endsWith("\n"));
	});

	it("keeps a script that exists with another command, and says so", async () => {
		put(
			"package.json",
			manifest(' "scripts": { "docker:build": "make image" },'),
		);

		await containerize();

		expect(scripts()).toEqual({
			"docker:build": "make image",
			"docker:setup": "node docker-setup.js",
			"docker:run": "docker run -p 3000:3000 my-app",
		});
		expect(output).toContain("Kept package.json script docker:build");
		expect(output).toContain("--force");

		await containerize({ force: true });

		expect(scripts()["docker:build"]).toContain("docker build -t my-app");
		expect(output).toContain("Replaced package.json script docker:build");
	});

	it("gets no script for a Dockerfile that is not there", async () => {
		await containerize({ environment: "development" });

		expect(scripts()).toEqual({ "docker:setup": "node docker-setup.js" });
	});
});

// Windows lets only some accounts make links.
(process.platform === "win32" ? it.skip : it)(
	"keeps a link, also one that leads nowhere",
	async () => {
		put("shared", "# shared\n");
		fs.symlinkSync("shared", file("Dockerfile"));
		fs.symlinkSync("nowhere", file("docker-compose.yml"));

		await containerize();

		expect(text("shared")).toBe("# shared\n");
		expect(fs.readlinkSync(file("docker-compose.yml"))).toBe("nowhere");
		expect(fs.existsSync(file("nowhere"))).toBe(false);
		expect(output).toContain("Kept docker-compose.yml");
	},
);

describe("the command", () => {
	it("exits with 0 when it keeps files, and replaces them with --force", () => {
		const programs = new StandIns(path.join(project, "bin"));
		const run = (...args: string[]) =>
			programs.cli(project, "containerize", ...args);
		put("Dockerfile", "# mine\n");
		put("expressots.config.ts", 'export default { sourceRoot: "src" };\n');

		const first = run("compose", "--env", "development");
		expect(first.status).toBe(0);
		expect(all()).toContain("docker-compose.development.yml");
		expect(all()).not.toContain("docker-compose.yml");

		put("Dockerfile.development", "# mine\n");
		const second = run("compose", "--env", "development");
		expect(second.status).toBe(0);
		expect(second.output).toContain("Nothing to write");
		expect(text("Dockerfile.development")).toBe("# mine\n");

		const third = run("compose", "--env", "development", "--force");
		expect(third.status).toBe(0);
		expect(third.output).toContain("Replaced Dockerfile.development");
		expect(text("Dockerfile.development")).toContain("Generated by");
		// Another environment's file, which was not asked for.
		expect(text("Dockerfile")).toBe("# mine\n");
	});
});
