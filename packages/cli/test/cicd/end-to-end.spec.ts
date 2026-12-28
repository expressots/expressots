/**
 * The end-to-end job of `cicd` and of `containerize --include-ci`: that it runs
 * commands the project has, and that its shell script works.
 */

import { spawn } from "node:child_process";
import { within } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { checkVariables, endToEndScript, type EndToEnd } from "../../src/cicd/end-to-end";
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
const PLATFORMS = Object.keys(FILES) as Array<keyof typeof FILES>;
const ENV = `import { defineEnv } from "@expressots/core/next";
import { z } from "zod";
export const env = defineEnv(z.object({ API_KEY: z.string(), NODE_ENV: z.string(), PORT: z.string() }));
`;
const HEALTH = `import { micro } from "@expressots/adapter-express";
const app = micro();
app.get("/health", () => "ok");
`;

let root: string;
let previous: string;
let output: string;

const put = (name: string, content: string) => {
	fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
	fs.writeFileSync(path.join(root, name), content);
};
const project = (scripts: object, dependencies: object = {}) =>
	put("package.json", JSON.stringify({ name: "app", scripts, dependencies }));
const cicd = async (platform: keyof typeof FILES, more: object = {}): Promise<string> => {
	await generateCICD({
		platform,
		strategy: "basic",
		includeSecurity: false,
		includeE2E: true,
		includeCoverage: false,
		deployTarget: "none",
		branch: "main",
		nodeVersion: "22",
		force: true,
		...more,
	});
	return fs.readFileSync(FILES[platform], "utf8");
};
const container = async (ciPlatform: "github" | "circleci"): Promise<string> => {
	await containerizeProject({
		target: "docker",
		environment: "production",
		preset: "standard",
		analyze: true,
		skipCompose: true,
		includeCi: true,
		ciPlatform,
		includeE2E: true,
		force: true,
	});
	return fs.readFileSync(
		ciPlatform === "github" ? ".github/workflows/cd-docker.yml" : FILES.circleci,
		"utf8",
	);
};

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

it.each(PLATFORMS)("has no job without a test:e2e script, and says how to get it: %s", async (platform) => {
	project({ build: "tsc" });
	const file = await cicd(platform);

	expect(file).not.toMatch(/e2e/i);
	expect(output.match(/No end-to-end job/g)).toHaveLength(1);
	expect(output).toMatch(/"test:e2e" script.*--force/);
});

it.each(PLATFORMS)("says nothing about a job that was not asked for: %s", async (platform) => {
	project({ build: "tsc", "test:e2e": "node e2e.js" });
	expect(await cicd(platform, { includeE2E: false })).not.toMatch(/e2e/i);
	expect(output).not.toContain("end-to-end");
});

it.each(PLATFORMS)("starts, waits and tests with what the project has: %s", async (platform) => {
	project({ build: "tsc", "test:e2e": "node e2e.js" });
	put("src/env.ts", ENV);
	put("src/api.ts", HEALTH);
	const file = await cicd(platform);

	// The rule of the start command: no start script, so the compiled entry point.
	expect(file).toContain("PORT=3000 NODE_ENV=production node dist/src/main.js > app.log 2>&1 &\n");
	expect(file).toMatch(/curl -fsS .* http:\/\/localhost:3000\/health\n/);
	expect(file).toContain("npm run test:e2e\n");
	expect(file).not.toMatch(/sleep|\|\| echo|npm run start/);
	expect(file).toContain("API_KEY");
	expect(output).toContain("API_KEY - The application requires it");

	project({ build: "tsc", start: "node server.js", "test:e2e": "node e2e.js" });
	expect(await cicd(platform)).toContain("PORT=3000 NODE_ENV=production npm run start > app.log");
});

it("takes the variables from where each platform keeps them", async () => {
	project({ build: "tsc", "test:e2e": "node e2e.js" });
	put("src/env.ts", ENV);

	expect(await cicd("github")).toContain("          API_KEY: ${{ secrets.API_KEY }}\n");
	expect(await cicd("jenkins")).toContain("API_KEY = credentials('API_KEY')\n");
	expect(await cicd("azure")).toContain("API_KEY: $(API_KEY)\n");
	for (const platform of ["github", "gitlab", "circleci", "bitbucket"] as const)
		expect(await cicd(platform)).toContain('test -n "${API_KEY:+set}" || {');
});

it("gives GitLab's job a database that starts, where the project uses PostgreSQL", async () => {
	const scripts = { build: "tsc", "test:e2e": "node e2e.js" };
	project(scripts, { pg: "8" });
	const file = await cicd("gitlab");
	expect(file).toContain("- postgres:15-alpine\n");
	expect(file).toContain("POSTGRES_PASSWORD: postgres\n");
	expect(file).toContain("DATABASE_URL=postgresql://postgres:postgres@postgres:5432/test\n");

	for (const dependencies of [{}, { mysql2: "3" }, { mongoose: "8" }]) {
		project(scripts, dependencies);
		expect(await cicd("gitlab")).not.toMatch(/postgres|DATABASE_URL/);
	}
});

it("containerize tests the image that the pipeline pushed", async () => {
	project({ build: "tsc" });
	expect(await container("github")).not.toMatch(/e2e/i);
	expect(output).toMatch(/No end-to-end job.*"test:e2e" script/);

	project({ build: "tsc", "test:e2e": "node e2e.js" });
	put("src/env.ts", ENV);
	const file = await container("github");
	expect(file).toContain("digest: ${{ steps.build.outputs.digest }}\n");
	expect(file).toContain("@${{ needs.build.outputs.digest }}\n");
	expect(file).toContain('docker run --rm -p 3000:3000 -e API_KEY "$IMAGE" > app.log 2>&1 &\n');
	expect(file).toContain("          npm run test:e2e\n");
	const job = file.slice(file.indexOf("\n  e2e:"), file.indexOf("\n  deploy:"));
	expect(job).not.toMatch(/docker-compose|\|\| echo|:latest/);
	expect(output).toContain("Secrets of the end-to-end job, which the application requires: API_KEY");
});

it("asks CircleCI for the Docker version that it keeps current", async () => {
	project({ build: "tsc" });
	for (const file of [await cicd("circleci"), await container("circleci")])
		expect(file).toMatch(/- setup_remote_docker:\n +version: default\n/);
});

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(70_000);

// The scripts are for the shells of Linux runners.
(process.platform === "win32" ? describe.skip : describe)("the script", () => {
	const run = (lines: string[], env: object = {}) => {
		const child = spawn("sh", ["-ec", lines.join("\n")], {
			cwd: root,
			env: { PATH: process.env.PATH, ...env },
		});
		let text = "";
		child.stdout.on("data", (data) => (text += data));
		child.stderr.on("data", (data) => (text += data));
		return within(
			child,
			30_000,
			new Promise<{ code: number | null; text: string }>((resolve) =>
				// After the output has closed: what still holds it would show here.
				child.on("close", (code) => resolve({ code, text })),
			),
		);
	};
	const script = (test: string): EndToEnd => ({
		start: "node app.js",
		wait: "node wait.js",
		test,
		variables: [],
		postgres: false,
	});

	it("ends with the result of the tests, and shows what the application wrote", async () => {
		put("app.js", 'console.log("from the application"); setTimeout(() => {}, 3000);');
		put("wait.js", "setTimeout(() => {}, 500);");

		const passed = await run(endToEndScript(script("echo tested")));
		expect(passed).toEqual({ code: 0, text: "tested\nfrom the application\n" });
		const failed = await run(endToEndScript(script("exit 3")));
		expect(failed).toEqual({ code: 3, text: "from the application\n" });
	});

	it("names a variable without a value, and shows no value", async () => {
		const lines = ["set -x", ...checkVariables(["A", "B"], "the settings"), "echo end"];
		const { code, text } = await run(lines, { A: "hidden", B: "" });
		expect(code).toBe(1);
		expect(text).toContain("B is not set. Add it to the settings.\n");
		expect(text).not.toMatch(/hidden|A is not set|^end/m);
		expect((await run(lines, { A: "hidden", B: "hidden" })).code).toBe(0);
	});

	it("waits for an application that does not answer yet", async () => {
		project({ build: "tsc", "test:e2e": "node e2e.js" });
		put("src/api.ts", HEALTH);
		const wait = (await cicd("bitbucket")).match(/- (curl .*)/)?.[1] ?? "";
		let asked = 0;
		const server = http.createServer((request, response) => {
			asked++;
			// No answer, as from Docker before the application listens; then a 503.
			if (asked === 1) return request.socket.destroy();
			response.statusCode = asked === 2 ? 503 : 200;
			response.end();
		});
		await new Promise<void>((resolve) => server.listen(0, resolve));
		const { port } = server.address() as AddressInfo;
		const { code } = await run([wait.replace("localhost:3000", `127.0.0.1:${port}`)]);
		server.close();
		expect([code, asked]).toEqual([0, 3]);
	});
});
