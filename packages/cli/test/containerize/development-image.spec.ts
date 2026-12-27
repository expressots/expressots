/**
 * The env files of the development image: those that `bootstrap()` reads in
 * development. The other images get what `.dockerignore` lets in, as before.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { containerizeProject } from "../../src/containerize/form";

const IGNORE = ".dockerignore";
const DEVELOPMENT_IGNORE = "Dockerfile.development.dockerignore";
const TITLE = "\n# Env files that development does not read\n";

let root: string;
let previous: string;
let output: string;

const write = (name: string, content: string): void => {
	const file = path.join(root, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
};
const read = (name: string): string =>
	fs.readFileSync(path.join(root, name), "utf-8");
const exists = (name: string): boolean => fs.existsSync(path.join(root, name));
const main = (envFileConfig: string, before = ""): void =>
	write(
		"src/main.ts",
		`import { bootstrap } from "@expressots/core";
${before}
bootstrap(App, { envFileConfig: { ${envFileConfig} } });
`,
	);
const containerize = (more = {}): Promise<void> =>
	containerizeProject({
		target: "docker",
		preset: "standard",
		environment: "all",
		analyze: true,
		...more,
	} as Parameters<typeof containerizeProject>[0]);
/** The lines that the development image has beyond `.dockerignore`. */
const leftOut = (): Array<string> => {
	const [copy, lines] = read(DEVELOPMENT_IGNORE).split(TITLE);
	expect(copy).toContain(read(IGNORE).trimEnd());
	return lines.trimEnd().split("\n");
};

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-development-")),
	);
	process.chdir(root);
	output = "";
	const keep = (text: unknown): boolean => {
		output += `${String(text)}\n`;
		return true;
	};
	jest.spyOn(process.stdout, "write").mockImplementation(keep);
	jest.spyOn(console, "log").mockImplementation(keep);
	write("package.json", '{ "name": "app", "scripts": { "build": "tsc" } }');
	write("package-lock.json", "{}");
	for (const name of [".env", ".env.development", ".env.production"])
		write(name, "A=1\n");
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

const PAIR = 'development: ".env.development", production: ".env.production"';

describe("the env files of the development image", () => {
	it("are those that development reads, and .dockerignore stays as it was", async () => {
		main(`files: { ${PAIR} }`);
		await containerize();
		expect(leftOut()).toEqual([".env.production", ".env.production.local"]);
		expect(read(IGNORE)).toContain(
			"\n!.env.development\n!.env.production\n!.env\n",
		);
		expect(output).toContain(`Created ${DEVELOPMENT_IGNORE}`);
	});

	it("follow the names that bootstrap() uses without a mapping", async () => {
		main("validateFile: false");
		await containerize();
		expect(leftOut()).toEqual(
			["production", "staging", "test"].flatMap((name) => [
				`.env.${name}`,
				`.env.${name}.local`,
			]),
		);
	});

	it("may be in a folder, and may serve two environments", async () => {
		write("config/dev.env", "A=1\n");
		main(
			`files: { development: "./config/dev.env", test: "config/dev.env", staging: ".env", production: "config/prod.env" }`,
		);
		await containerize();
		expect(leftOut()).toEqual(["config/prod.env", "config/prod.env.local"]);
	});

	it("have that of an environment that main.ts names", async () => {
		main(
			`currentEnvironment: "staging", files: { ${PAIR}, staging: ".env.staging" }`,
		);
		await containerize();
		expect(leftOut()).toEqual([".env.production", ".env.production.local"]);
	});

	it("are found beside another property of the name files", async () => {
		main(`files: { ${PAIR} }`, "const answer = { files: [] };");
		await containerize();
		expect(leftOut()).toEqual([".env.production", ".env.production.local"]);
	});

	it("are those of development where NODE_ENV names the environment", async () => {
		main(
			`currentEnvironment: process.env.NODE_ENV ?? "production", files: { ${PAIR} }`,
		);
		await containerize();
		expect(leftOut()).toEqual([".env.production", ".env.production.local"]);
	});

	it.each([
		[
			"a constant names the environment",
			`currentEnvironment: ENV, files: { ${PAIR} }`,
		],
		[
			"a condition names the environment",
			`currentEnvironment: process.env.NODE_ENV === "x" ? "a" : "b", files: { ${PAIR} }`,
		],
		["a constant has the files", "files: FILES"],
		[
			"a constant names a file",
			'files: { development: DEV, production: ".env.production" }',
		],
		[
			"missing files are created and read",
			`autoCreateTemplate: true, files: { ${PAIR} }`,
		],
		["no file is read", `skipFileLoading: true, files: { ${PAIR} }`],
		[
			"development reads all of them",
			'files: { development: ".env.development", test: ".env" }',
		],
	])("are as .dockerignore has them where %s", async (_, config) => {
		main(config);
		await containerize();
		expect(exists(IGNORE)).toBe(true);
		expect(exists(DEVELOPMENT_IGNORE)).toBe(false);
	});

	it("keep the lines of a .dockerignore that was there", async () => {
		write(IGNORE, "# mine\nuploads/\n");
		main(`files: { ${PAIR} }`);
		await containerize();
		expect(read(IGNORE)).toBe("# mine\nuploads/\n");
		expect(leftOut()).toEqual([".env.production", ".env.production.local"]);
	});
});

describe("Dockerfile.development.dockerignore", () => {
	it("is not written beside a Dockerfile.development that was kept", async () => {
		write("Dockerfile.development", "# mine\n");
		main(`files: { ${PAIR} }`);
		await containerize();
		expect(exists(DEVELOPMENT_IGNORE)).toBe(false);
		await containerize({ force: true });
		expect(exists(DEVELOPMENT_IGNORE)).toBe(true);
	});

	it("stays as it is until --force", async () => {
		write(DEVELOPMENT_IGNORE, "# mine\n");
		main(`files: { ${PAIR} }`);
		await containerize();
		expect(read(DEVELOPMENT_IGNORE)).toBe("# mine\n");
		await containerize({ force: true });
		expect(leftOut()).toEqual([".env.production", ".env.production.local"]);
	});

	it("is not written for production alone", async () => {
		main(`files: { ${PAIR} }`);
		await containerize({ environment: "production" });
		expect(exists(DEVELOPMENT_IGNORE)).toBe(false);
	});
});
