/**
 * The health route that the written files ask for, found in the source of a
 * project that is never run, and what they do when none can be asked.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { findHealthCheck } from "../../src/containerize/analyzers/health-check";
import { containerizeProject } from "../../src/containerize/form";
import { generateMigration } from "../../src/migrate/form";
import { generateOptimizations } from "../../src/profile/optimizers";

const TEMPLATES = path.resolve(__dirname, "../../../../templates");

let root: string;
let previous: string;
let output: string;

const put = (name: string, content: string) => {
	const file = path.join(root, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
};
const read = (name: string) => fs.readFileSync(path.join(root, name), "utf8");

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-health-")),
	);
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

const V4 = `import { controller, Get } from "@expressots/adapter-express";\n`;
const V5 = `import { controller, GET, createApp } from "@expressots/core/next";\n`;
const v4 = (prefix: string, rest = "") =>
	put(
		"src/app.ts",
		`import { HealthController } from "./health.controller";
export class App extends AppExpress {
	container = this.configContainer([CreateModule([HealthController])]);
	globalConfiguration() { ${prefix} }
}
${rest}`,
	);
const v5 = (options: string) =>
	put(
		"src/app.ts",
		`${V5}import { HealthController } from "./health.controller";
export const app = createApp([createModule([HealthController])]${options});`,
	);
const controller = (code: string) => put("src/health.controller.ts", code);

describe("findHealthCheck", () => {
	it.each([
		["application", "/api/health"],
		["application-with-events", "/api/health"],
		["micro", "/health"],
		["v5-preview", "/api/health"],
	])("finds the route of templates/%s", (template, expected) => {
		expect(findHealthCheck(path.join(TEMPLATES, template))).toEqual({
			path: expected,
		});
	});

	const PLAIN = `${V4}@controller("/health")
export class HealthController { @Get("/") check() {} }`;

	it.each([
		["no prefix", "", PLAIN, "/health"],
		["a prefix with slashes", 'this.setGlobalRoutePrefix("/api/");', PLAIN, "/api/health"],
		["a prefix in a comment", '// this.setGlobalRoutePrefix("/old");', PLAIN, "/health"],
		[
			"a version",
			'this.setGlobalRoutePrefix("/api");',
			`${V4}@Version(2)\n@controller("/")
export class HealthController { @Get("/healthz") check() {} }`,
			"/api/v2/healthz",
		],
		[
			"another route with guards",
			"",
			`${V4}@controller("/")
export class HealthController {
	@UseGuards(RequireRole("admin")) @Get("/admin/health") admin() {}
	@Get("/health") check() {}
}`,
			"/health",
		],
		[
			"a better name after another",
			"",
			`${V4}@controller("/")
export class HealthController { @Get("/ready") a() {} @Get("/health") b() {} }`,
			"/health",
		],
	])("v4: %s", (_, prefix, code, expected) => {
		v4(prefix);
		controller(code);

		expect(findHealthCheck(root)).toEqual({ path: expected });
	});

	it("v4: a prefix that is a constant of another file", () => {
		put("src/constants.ts", `export const PREFIX = "/v1" as const;`);
		v4("this.setGlobalRoutePrefix(PREFIX);");
		controller(PLAIN);

		expect(findHealthCheck(root)).toEqual({ path: "/v1/health" });
	});

	it.each([
		["the prefix is computed", "this.setGlobalRoutePrefix(process.env.PREFIX);", PLAIN, "worked out when the application runs"],
		["the prefix is a template", "this.setGlobalRoutePrefix(`/${name}`);", PLAIN, "worked out when the application runs"],
		["two prefixes", 'this.setGlobalRoutePrefix("/a"); this.setGlobalRoutePrefix("/b");', PLAIN, "more than one prefix"],
		["a parameter", 'this.setGlobalRoutePrefix("/:tenant");', PLAIN, "has a parameter"],
		["guards on the class", "", PLAIN.replace("@controller", "@RequireRoles({ roles: ['a'] })\n@controller"), "has guards"],
		["guards after the route", "", PLAIN.replace('@Get("/")', '@Get("/") @RequireAuthentication()'), "has guards"],
		["middleware for auth", "", PLAIN.replace('@Get("/")', '@Get("/", AuthMiddleware)'), "has guards"],
		["another method", "", PLAIN.replace("@Get", "@Post"), "No health route"],
	])("v4: asks no path with %s", (_, prefix, code, reason) => {
		v4(prefix);
		controller(code);

		const found = findHealthCheck(root);

		expect(found.path).toBeUndefined();
		expect(found.reason).toContain(reason);
	});

	it("asks no path of a controller that no module has", () => {
		put("src/app.ts", "");
		controller(PLAIN);

		expect(findHealthCheck(root).reason).toContain(
			"no module has its controller, HealthController",
		);
	});

	const route = (options: string) => `${V5}@controller("/health")
export class HealthController { @GET("/"${options}) check() {} }`;
	it.each([
		["", "", "/health"],
		[', { prefix: "/api" }', "", "/api/health"],
		[', { prefix: "/api", guards: [requireAuth()] }', ", { public: true }", "/api/health"],
		[', { prefix: "/api", guards: [] }', "", "/api/health"],
		[', { prefix: "/api", guards: [requireAuth()] }', "", undefined],
		["", ", { guards: [requireAuth()] }", undefined],
		[", options", "", undefined],
		[", { prefix: env.PREFIX }", "", undefined],
	])("v5: createApp(modules%s) and GET('/'%s): %s", (app, own, expected) => {
		v5(app);
		controller(route(own));

		expect(findHealthCheck(root).path).toBe(expected);
	});

	it.each([
		['const app = micro({ globalPrefix: "/api" });\napp.get("/health", () => 1);', "/api/health"],
		['const app = createMicroAPI();\napp.setGlobalRoutePrefix("/x");\napp.Route.get("/health", handler);', "/x/health"],
		['micro().get("/", () => 1).get("/health", () => 1);', "/health"],
		['const app = micro();\napp.get("/health", requireAuth, () => 1);', undefined],
		['const app = micro(config);\napp.get("/health", () => 1);', undefined],
		['const app = micro();\nclient.get("/health", options);\nmap.get("/health");', undefined],
	])("micro: %s", (code, expected) => {
		put("src/api.ts", code);

		expect(findHealthCheck(root).path).toBe(expected);
	});

	it("reads the folder that the config names, and no test", () => {
		put("expressots.config.ts", 'export default { sourceRoot: "api" };');
		put("src/api.ts", 'const app = micro();\napp.get("/health", () => 1);');
		put("api/api.spec.ts", 'const app = micro();\napp.get("/health", () => 1);');

		expect(findHealthCheck(root).reason).toContain("found in api/.");
	});
});

describe("the files that ask it", () => {
	const container = (target: string, preset = "standard") =>
		containerizeProject({
			target,
			environment: "production",
			preset,
			analyze: true,
			skipCompose: true,
			includeCi: false,
		});
	const migrate = async (from: string, to: string) => {
		await generateMigration({
			from: from as "heroku",
			to: to as "fly",
			includeData: false,
			includeSecrets: false,
			dryRun: false,
			outputDir: "m",
		});
	};
	const FILES: Array<[string, () => Promise<void>, string]> = [
		["containerize docker", () => container("docker"), "Dockerfile"],
		["containerize kubernetes", () => container("kubernetes"), "k8s/deployment.yaml"],
		["compose to railway", () => migrate("docker-compose", "railway"), "m/railway.json"],
		["compose to kubernetes", () => migrate("docker-compose", "kubernetes"), "m/k8s/deployment.yaml"],
		["compose to render", () => migrate("docker-compose", "render"), "m/render.yaml"],
		["heroku to railway", () => migrate("heroku", "railway"), "m/railway.json"],
		["heroku to render", () => migrate("heroku", "render"), "m/render.yaml"],
		["heroku to fly", () => migrate("heroku", "fly"), "m/fly.toml"],
	];

	beforeEach(() => put("package.json", '{ "name": "app" }'));

	it.each(FILES)("%s: the route, and says so", async (_, write, file) => {
		v5(', { prefix: "/api" }');
		controller(
			`${V5}@controller("/health") export class HealthController { @GET("/") check() {} }`,
		);

		await write();

		expect(read(file)).toContain("/api/health");
		expect(read(file)).not.toMatch(/[^i]\/health/);
		expect(output.match(/GET \/api\/health/g)).toHaveLength(1);
	});

	it.each(FILES)("%s: no path without a route, and says so", async (_, write, file) => {
		put("src/main.ts", "");

		await write();

		expect(read(file)).not.toMatch(/\/health|httpGet|http_checks|healthcheckPath|healthCheckPath: \//);
		expect(output.match(/No health route/g)).toHaveLength(1);
		expect(output).toContain("--force");
	});

	it("says nothing of a file that was kept, or of a preset without a check", async () => {
		put("src/main.ts", "");
		await container("docker", "dev");
		expect(output).not.toContain("health");
		expect(read("Dockerfile")).not.toContain("HEALTHCHECK");

		await container("docker");
		expect(output).not.toContain("health");
	});

	it("profile optimize adds the check of the project", () => {
		put("src/api.ts", 'const app = micro({ globalPrefix: "/api" });\napp.get("/health", () => 1);');
		const add = () =>
			generateOptimizations({} as never).find(({ id }) => id === "OPT003")!;

		expect(add().description).toContain("GET /api/health");
		expect(add().fix!('CMD ["node", "$&"]')).toMatch(
			/localhost:3000\/api\/health[\s\S]*\nCMD \["node", "\$&"\]$/,
		);

		put("src/api.ts", "");
		expect(add().description).toContain("No health route");
		expect(add().fix!('CMD ["node"]')).toContain("require('net')");
	});

	it("starts the entry point that the config names", async () => {
		fs.cpSync(
			path.join(TEMPLATES, "micro"),
			root,
			{ recursive: true, filter: (file) => !file.includes("node_modules") },
		);

		await container("docker");

		expect(read("Dockerfile")).toContain('CMD ["node", "dist/src/api.js"]');
	});
});
