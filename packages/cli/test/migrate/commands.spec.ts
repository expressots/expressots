/**
 * How the files of `expressots migrate` build and start the application: with
 * commands that the project has.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { npmTool } from "../../src/cicd/npm-tools";
import { detectEntryPoint } from "../../src/containerize/analyzers/entry-point";
import { yamlCommand } from "../../src/migrate/generators/commands";
import { generateMigration, type MigrationOptions } from "../../src/migrate/form";

const TEMPLATES = path.resolve(__dirname, "../../../../templates");

let root: string;
let previous: string;
let output: string;

const put = (name: string, content: string) => {
	const file = path.join(root, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
};
const project = (scripts: object, lockfile = "package-lock.json") => {
	put("package.json", JSON.stringify({ scripts }));
	if (lockfile) put(lockfile, "");
};
const migrate = async (from: string, to: string): Promise<string> => {
	output = "";
	await generateMigration({
		from: from as MigrationOptions["from"],
		to: to as MigrationOptions["to"],
		includeData: false,
		includeSecrets: false,
		dryRun: false,
		outputDir: "m",
		force: true,
	});
	return fs.readFileSync(to === "render" ? "m/render.yaml" : "m/railway.json", "utf8");
};
const railwayStart = async () =>
	JSON.parse(await migrate("heroku", "railway")).deploy.startCommand;

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-commands-")));
	process.chdir(root);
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

it.each([
	["application", "dist/src/main.js"],
	["application-with-events", "dist/src/main.js"],
	["micro", "dist/src/api.js"],
	["starter", "dist/main.js"],
])("templates/%s starts its compiled entry point", async (template, entry) => {
	for (const name of ["package.json", "expressots.config.ts", "tsconfig.json", "tsconfig.build.json"])
		fs.copyFileSync(path.join(TEMPLATES, template, name), path.join(root, name));

	expect(await railwayStart()).toBe(`node ${entry}`);
	expect(output).toContain(`Start command: node ${entry}`);
	expect(await migrate("heroku", "render")).toContain(`\n    startCommand: node ${entry}\n`);
	expect(output).not.toContain("no build script");
});

it("reads outDir and rootDir where the build's tsconfig extends another", () => {
	put("tsconfig.build.json", '{ "extends": "./tsconfig.json" }');
	put(
		"tsconfig.json",
		`{
	// paths and globs hold what looks like a comment
	"compilerOptions": { "outDir": "./out", "rootDir": "./src/", "paths": { "@a/*": ["./src/a/*"] } },
	"include": ["src/**/*.ts"]
}`,
	);
	expect(detectEntryPoint(root)).toBe("out/main.js");
});

it("starts with the start script of package.json", async () => {
	project({ build: "tsc", start: "node server.js" }, "pnpm-lock.yaml");
	expect(await railwayStart()).toBe("pnpm run start");
	expect(await migrate("heroku", "render")).toContain("startCommand: pnpm run start\n");
});

it("starts with the web process of the Procfile, which Heroku runs before a start script", async () => {
	project({ build: "tsc", start: "node server.js" });
	put("Procfile", "release: node migrate.js\r\nweb: node dist/a.js --name 'a: b' # c\r\n");
	const command = "node dist/a.js --name 'a: b' # c";

	expect(await railwayStart()).toBe(command);
	expect(output).toContain("the web process of Procfile");
	expect(await migrate("heroku", "render")).toContain(
		`startCommand: ${JSON.stringify(command)}\n`,
	);
});

it("lets the image that Railway builds for a Compose project start itself", async () => {
	project({ build: "tsc", start: "node server.js" });
	put("Procfile", "web: node dist/a.js");
	const { build, deploy } = JSON.parse(await migrate("docker-compose", "railway"));

	expect(build).toEqual({ builder: "DOCKERFILE", dockerfilePath: "Dockerfile" });
	expect(deploy).toEqual({ restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 10 });
	expect(output).not.toContain("Start command");
});

it.each([
	["package-lock.json", "npm ci --include=dev && npm run build"],
	["", "npm install --include=dev && npm run build"],
	["pnpm-lock.yaml", "pnpm install --frozen-lockfile --prod=false && pnpm run build"],
	["yarn.lock", "yarn install --frozen-lockfile --production=false && yarn build"],
	["bun.lock", "bun install --frozen-lockfile && bun run build"],
])("installs what builds the project, also with NODE_ENV=production: %s", async (lockfile, build) => {
	project({ build: "expressots build" }, lockfile);
	expect(await migrate("heroku", "render")).toContain(`buildCommand: ${build}\n`);
});

it("knows Yarn 2 and later by .yarnrc.yml", async () => {
	project({ build: "expressots build" }, "yarn.lock");
	put(".yarnrc.yml", "");
	expect(await migrate("heroku", "render")).toContain(
		"buildCommand: yarn install --immutable && yarn build\n",
	);
});

it("says that nothing compiles a project without a build script", async () => {
	project({});
	expect(await migrate("heroku", "render")).toContain("buildCommand: npm ci --include=dev\n");
	expect(output).toContain("package.json has no build script");

	project({ start: "tsx src/main.ts" });
	await migrate("heroku", "render");
	expect(output).not.toContain("no build script");
});

it("writes a command in quotes where YAML needs them", () => {
	expect(yamlCommand("npm ci && npm run build")).toBe("npm ci && npm run build");
	expect(yamlCommand("PORT=80 node a.js")).toBe("PORT=80 node a.js");
	for (const command of ["node a.js # b", "a: b", "- a", '"a" b', "&a", "node a.js $PORT"])
		expect(yamlCommand(command)).toBe(JSON.stringify(command));
});

it("leaves the values of the Kubernetes secrets to their owner", async () => {
	await generateMigration({
		from: "docker-compose",
		to: "kubernetes",
		includeData: false,
		includeSecrets: true,
		dryRun: false,
		outputDir: "m",
	});
	const secrets = fs.readFileSync("m/k8s/secrets.yaml", "utf8");
	expect(secrets).toMatch(/^ {2}DATABASE_URL: "" #/m);
	expect(secrets).toMatch(/^ {2}API_KEY: ""$/m);
});

it.each([
	[false, false],
	[false, true],
	[true, false],
	[true, true],
])("numbers its steps without a gap (data %s, secrets %s)", async (includeData, includeSecrets) => {
	for (const dryRun of [true, false]) {
		output = "";
		await generateMigration({
			from: "heroku",
			to: "railway",
			includeData,
			includeSecrets,
			dryRun,
			outputDir: "m",
			force: true,
		});
		const numbers = [...output.matchAll(/^ {2}(\d)\. /gm)].map(([, n]) => Number(n));
		expect(numbers.length).toBeGreaterThan(2);
		expect(numbers).toEqual(numbers.map((_, index) => index + 1));
		expect(output).toContain("MIGRATION_CHECKLIST.md");
		expect(output).not.toContain("README.md");
	}
});

it.each(["heroku", "docker-compose"])(
	"names one version of Railway's tool, from %s",
	async (from) => {
		await migrate(from, "railway");
		const files = fs
			.readdirSync("m")
			.map((name) => fs.readFileSync(path.join("m", name), "utf8"))
			.join("\n");
		expect(files).toContain(npmTool("@railway/cli"));
		expect(files).not.toMatch(/@railway\/cli(?!@\d+\.\d+\.\d+\b)/);
	},
);
