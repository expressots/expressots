/**
 * What the development image has and whom it runs as: the env files that
 * `bootstrap()` reads in development, and a user without rights that owns what
 * hot reload writes to. The image of production has no env file at all.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { containerizeProject } from "../../src/containerize/form";

/** By `requireActual`, as the package brings no types. */
const { load } = jest.requireActual<{ load(text: string): any }>("js-yaml");

const IGNORE = ".dockerignore";
const DEVELOPMENT_IGNORE = "Dockerfile.development.dockerignore";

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
const files = (names: Record<string, string>, more = ""): void =>
	write(
		"src/main.ts",
		`import { bootstrap } from "@expressots/core";
bootstrap(App, { envFileConfig: { ${more}files: ${JSON.stringify(names)} } });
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
/** The env files that a build gets, each asked of the patterns in order. */
const letIn = (ignore: string): Array<string> =>
	read(ignore)
		.split("\n")
		.filter((line) => line.startsWith("!"))
		.map((line) => line.slice(1));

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
	for (const name of [
		".env",
		".env.local",
		".env.development",
		".env.development.local",
		".env.production",
		".env.staging",
		".env.test",
	])
		write(name, "A=1\n");
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

describe("the env files of a build", () => {
	it("come into no image: Compose gives development those that it reads, in the order of bootstrap()", async () => {
		files({
			development: ".env.development",
			production: ".env.production",
		});
		await containerize({ target: "compose" });
		expect(letIn(IGNORE)).toEqual(["**/.env.example", ".npmrc"]);
		expect(fs.existsSync(DEVELOPMENT_IGNORE)).toBe(false);
		for (const name of ["Dockerfile", "Dockerfile.development"])
			expect(read(name)).not.toMatch(/^COPY.*\.env/m);
		expect(read("Dockerfile.development")).toContain(
			"It holds no env file",
		);
		const compose = read("docker-compose.development.yml");
		expect(compose).toContain(`    env_file:
      - .env
      - path: .env.local
        required: false
      - path: .env.development.local
        required: false
      - .env.development
`);
		expect(compose).toContain(
			"- ./.env.development:/app/.env.development:ro",
		);
	});

	it("leaves out a file that bootstrap() names in another way", async () => {
		files({ development: "config/dev.env", production: "config/prod.env" });
		write("config/dev.env", "A=1\n");
		write("config/dev.env.local", "A=1\n");
		write("config/prod.env", "A=1\n");
		await containerize();
		expect(read(IGNORE)).toContain(
			"\nconfig/dev.env\nconfig/dev.env.local\nconfig/prod.env\nconfig/prod.env.local\n",
		);
		expect(letIn(IGNORE)).toEqual(["**/.env.example", ".npmrc"]);
		expect(read("Dockerfile.development")).not.toMatch(/^COPY.*dev\.env/m);
	});

	it.each([
		["no env file is read", "skipFileLoading: true, "],
		["ciMode is on", "ciMode: true, "],
	])("are none where %s", async (_, more) => {
		files({ development: ".env.development" }, more);
		await containerize();
		expect(fs.existsSync(DEVELOPMENT_IGNORE)).toBe(false);
		expect(read("Dockerfile.development")).not.toContain(
			"COPY --chown=node:node .env",
		);
	});

	it("are left out in every folder, with secrets and keys", async () => {
		files({ development: "config/.env.development" });
		write("config/.env.development", "A=1\n");
		await containerize();
		const lines = read(IGNORE).split("\n");
		expect(lines).toEqual(
			expect.arrayContaining([
				"**/.env",
				"**/.env.*",
				"**/.dev.vars",
				"**/*.pem",
				"**/*.key",
			]),
		);
	});

	it("lose the ignore file of an earlier version with --force, and are named until then", async () => {
		write(DEVELOPMENT_IGNORE, "**/.env\n!.env\n");
		await containerize();
		expect(output).toContain(
			`${DEVELOPMENT_IGNORE} was kept, and lets env files into the build: .env.`,
		);
		await containerize({ environment: "production", force: true });
		expect(fs.existsSync(DEVELOPMENT_IGNORE)).toBe(true);
		await containerize({ force: true });
		expect(fs.existsSync(DEVELOPMENT_IGNORE)).toBe(false);
		expect(output).toContain(`Removed ${DEVELOPMENT_IGNORE}`);
	});

	it("keeps the lines of a .dockerignore that exists, and says what it lets in", async () => {
		files({ development: ".env.development" });
		write(IGNORE, "secrets/\n.env*\n!.env.example\n!.env.production\n");
		await containerize();
		expect(read(IGNORE)).toContain("secrets/\n");
		expect(output).toMatch(
			/\.dockerignore was kept, and lets env files into the build: \.env\.production\. /,
		);
	});
});

describe("the user of the development image", () => {
	it.each([
		["npm", "package-lock.json", "node"],
		["pnpm", "pnpm-lock.yaml", "node"],
		["yarn", "yarn.lock", "node"],
		["bun", "bun.lock", "bun"],
	])("has no rights, and owns every file: %s", async (_, lockfile, user) => {
		fs.rmSync("package-lock.json");
		write(lockfile, "");
		await containerize();
		const text = read("Dockerfile.development");
		const [before, after] = text.split(`\nUSER ${user}\n`);
		expect(before).toContain(`chown -R ${user}:${user} /app /home/${user}`);
		expect(before).not.toMatch(/^COPY/m);
		expect(after).toMatch(/^RUN .*install|^RUN npm ci/m);
		expect(after).not.toMatch(
			new RegExp(`^COPY (?!--chown=${user}:${user} )`, "m"),
		);
		// What needs root comes before it.
		expect(after).not.toMatch(/^RUN .*(apk add|install -g)/m);
		expect(read("Dockerfile")).not.toContain("USER_ID");
	});

	it("gets the id that Compose passes, for the folder that it mounts", async () => {
		await containerize();
		const { app } = load(read("docker-compose.development.yml")).services;
		expect(app.build.args).toEqual({ USER_ID: "${USER_ID:-1000}" });
		expect(app.volumes).toContain("./src:/app/src");
		expect(read("Dockerfile.development")).toContain(
			"\nARG USER_ID=1000\n",
		);
		expect(load(read("docker-compose.yml")).services.app.build.args).toBe(
			undefined,
		);
	});
});
