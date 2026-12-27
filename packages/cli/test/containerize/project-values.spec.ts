/**
 * What the values of a project's own files look like in the files that
 * `containerize`, `cicd` and `migrate` write: written as they are where that
 * is possible, and else named with the file to change.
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
import { getPlatformCommands } from "../../src/migrate/generators/commands";

let root: string;
let previous: string;
let output: string;

const write = (name: string, content: string | object): void => {
	const file = path.join(root, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(
		file,
		typeof content === "string" ? content : JSON.stringify(content),
	);
};
const read = (name: string): string =>
	fs.readFileSync(path.join(root, name), "utf-8");
const written = (): Array<string> =>
	fs
		.readdirSync(root)
		.filter((name) => /^(Dockerfile|docker-|\.docker)/.test(name));
const outDir = (value: string): void =>
	write("tsconfig.build.json", {
		compilerOptions: { outDir: value, rootDir: "./src" },
	});
const main = (production: string): void =>
	write(
		"src/main.ts",
		`import { bootstrap } from "@expressots/core";
bootstrap(App, { envFileConfig: { files: { production: "${production}" } } });
`,
	);
const containerize = (more = {}): Promise<void> =>
	containerizeProject({
		target: "docker",
		preset: "standard",
		environment: "production",
		analyze: true,
		...more,
	} as Parameters<typeof containerizeProject>[0]);
const cicd = (platform: string): Promise<void> =>
	generateCICD({
		platform,
		strategy: "security-focused",
		includeSecurity: true,
		branch: "main",
	} as Parameters<typeof generateCICD>[0]);

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-values-")),
	);
	process.chdir(root);
	output = "";
	const keep = (text: unknown): boolean => {
		output += `${String(text)}\n`;
		return true;
	};
	jest.spyOn(process.stdout, "write").mockImplementation(keep);
	jest.spyOn(console, "log").mockImplementation(keep);
	write("package.json", {
		name: "app",
		scripts: { build: "tsc", test: "jest" },
	});
	write("package-lock.json", "{}");
	outDir("./dist");
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

describe("the output folder", () => {
	it.each([
		["out", "/app/out ./out", '["node", "out/main.js"]'],
		[
			"./my build/été",
			'["/app/my build/été", "./my build/été"]',
			'["node", "my build/été/main.js"]',
		],
		[
			"build\\app",
			"/app/build/app ./build/app",
			'["node", "build/app/main.js"]',
		],
	])("is copied and started: %s", async (value, copied, started) => {
		outDir(value);
		await containerize();
		const dockerfile = read("Dockerfile");
		expect(dockerfile).toContain(
			`COPY --from=builder --chown=nodejs:nodejs ${copied}\n`,
		);
		expect(dockerfile).toContain(`CMD ${started}\n`);
	});

	it.each([
		'di"st',
		"dist\nmore",
		"$HOME/dist",
		"${configDir}/dist",
		"dist*",
		"../dist",
		"/srv/dist",
		"-dist",
		".",
	])("stops the command before it writes: %j", async (value) => {
		outDir(value);
		await expect(containerize({ environment: "all" })).rejects.toThrow(
			/outDir in tsconfig\.build\.json/,
		);
		await expect(containerize()).rejects.toThrow(JSON.stringify(value));
		expect(written()).toEqual([]);
	});

	it("does not matter to a Dockerfile that is kept", async () => {
		outDir('di"st');
		write("Dockerfile", "FROM scratch\n");
		await containerize();
		expect(read("Dockerfile")).toBe("FROM scratch\n");
	});

	it("names the file that has it, also one that is extended", async () => {
		write("tsconfig.build.json", { extends: "./config/base.json" });
		write("config/base.json", { compilerOptions: { outDir: "a'b" } });
		await expect(containerize()).rejects.toThrow(
			/outDir in config\/base\.json/,
		);
	});

	it("does not matter to a development image", async () => {
		outDir('di"st');
		await containerize({ environment: "development" });
		expect(written()).toContain("Dockerfile.development");
	});

	it("is quoted in the command that starts it on a platform", () => {
		outDir("my build");
		expect(getPlatformCommands().start).toBe('node "my build/main.js"');
		outDir("dist");
		expect(getPlatformCommands().start).toBe("node dist/main.js");
		outDir('di"st');
		expect(() => getPlatformCommands()).toThrow(/tsconfig\.build\.json/);
	});
});

it.each(["sourceRoot", "entryPoint"])(
	"stops for a %s that no file can have",
	async (option) => {
		write(
			"expressots.config.ts",
			`export default { ${option}: "one\ntwo" };`,
		);
		await expect(containerize()).rejects.toThrow(
			new RegExp(`${option} in expressots\\.config\\.ts`),
		);
	},
);

describe("the env files of bootstrap()", () => {
	it("writes a name with a space or letters of any language", async () => {
		main("my é.env");
		write("my é.env", "A=1\n");
		await containerize({ target: "compose", environment: "production" });
		expect(read(".dockerignore")).toContain("\nmy é.env\n");
		expect(read("docker-compose.yml")).toContain('- "my é.env"\n');
	});

	it("copies it into the development image", async () => {
		main("x");
		write(
			"src/main.ts",
			read("src/main.ts").replace(
				'production: "x"',
				'development: "my .env"',
			),
		);
		write("my .env", "A=1\n");
		await containerize({ target: "compose", environment: "development" });
		expect(read("Dockerfile.development")).toContain(
			'COPY --chown=node:node ["my .env", "./my .env"]\n',
		);
		expect(read(".dockerignore")).toContain("\nmy .env\n");
		expect(read("Dockerfile.development.dockerignore")).toMatch(
			/\nmy \.env\n[^]*\n!my \.env\n$/,
		);
		expect(read("docker-compose.development.yml")).toContain(
			'- "./my .env:/app/my .env:ro"',
		);
	});

	it.each([".env\nmore", ".env.$NAME", "../.env", ".env:a", ".env*"])(
		"leaves %j out, and says so",
		async (name) => {
			main(name);
			write(".env", "A=1\n");
			await containerize({ target: "compose", environment: "all" });
			for (const file of written()) {
				expect(read(file)).not.toContain(name.split("\n").pop());
			}
			expect(output).toContain(JSON.stringify(name));
			expect(output).toContain("src/main.ts");
		},
	);
});

it("copies the manifest of a workspace with a space, and stops for others", async () => {
	write("package.json", { name: "app", workspaces: ["packages/*"] });
	write("packages/one two/package.json", "{}");
	await containerize();
	expect(read("Dockerfile")).toContain(
		'COPY ["packages/one two/package.json", "./packages/one two/"]\n',
	);

	write("packages/a$b/package.json", "{}");
	await expect(containerize({ environment: "staging" })).rejects.toThrow(
		/"packages\/a\$b".*workspaces in package\.json/,
	);
});

it("stops for a version of pnpm that is none", async () => {
	write("package.json", { name: "app", packageManager: "pnpm@9 && date" });
	write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
	await expect(containerize()).rejects.toThrow(
		/"9 && date".*packageManager in package\.json/,
	);
	expect(written()).toEqual([]);
});

describe("the name of the project's folder", () => {
	it.each([
		["My App's", "my-app-s"],
		["my_app.api", "my_app.api"],
		["Café", "cafe"],
		["アプリ", "app"],
	])("%s is an image name in a pipeline", async (folder, image) => {
		const project = path.join(root, folder);
		fs.mkdirSync(project);
		fs.writeFileSync(path.join(project, "package.json"), "{}");
		process.chdir(project);
		await cicd("jenkins");
		await cicd("azure");
		await cicd("github");
		expect(read(`${folder}/Jenkinsfile`)).toContain(
			`DOCKER_IMAGE = '${image}'`,
		);
		expect(read(`${folder}/azure-pipelines.yml`)).toContain(
			`imageName: '${image}'`,
		);
		expect(read(`${folder}/.github/workflows/ci.yml`)).toContain(
			`project: '${image}'`,
		);
	});
});

it("says when the format check cannot read the files of the format script", async () => {
	write("package.json", {
		name: "app",
		scripts: { format: "prettier --write lib | tee log" },
		devDependencies: { prettier: "3" },
	});
	await containerize({ includeCi: true, ciPlatform: "github" });
	expect(output).toContain('"prettier --write lib | tee log"');
	expect(output).toContain('"format:check"');
});

it("leaves what Studio records out of an image, and keeps the .npmrc of an install", async () => {
	await containerize();
	const ignored = read(".dockerignore").split("\n");
	expect(ignored).toContain(".studio/");
	expect(ignored).not.toContain(".npmrc");
});
