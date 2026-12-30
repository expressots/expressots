/**
 * What each preset promises, in the files it writes. That the images build,
 * start and are smaller or faster is measured by hand with Docker.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../src/utils/compiler", () => ({
	__esModule: true,
	default: { loadConfig: () => Promise.resolve({ sourceRoot: "src" }) },
}));

import { containerizeProject } from "../../src/containerize/form";

let project: string;
let previous: string;
let output: string;

const read = (name: string) =>
	fs.readFileSync(path.join(project, name), "utf8");
const manifest = (content: object) =>
	fs.writeFileSync(
		path.join(project, "package.json"),
		JSON.stringify({ name: "my-app", ...content }),
	);

/** The Dockerfile of a preset, without its comments. */
const dockerfile = async (
	preset: string,
	options: Partial<Parameters<typeof containerizeProject>[0]> = {},
) => {
	output = "";
	await containerizeProject({
		target: "docker",
		environment: "production",
		preset,
		analyze: true,
		skipCompose: false,
		includeCi: false,
		force: true,
		...options,
	});
	return read(
		options.environment
			? `Dockerfile.${options.environment}`
			: "Dockerfile",
	).replace(/^#.*\n/gm, "");
};

beforeEach(() => {
	previous = process.cwd();
	project = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-presets-")),
	);
	process.chdir(project);
	manifest({ engines: { node: ">=20.19.0" } });
	fs.writeFileSync("package-lock.json", "{}");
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

it.each(["minimal", "secure", "fast-startup", "multi-arch"])(
	"%s writes no standard Dockerfile, for production and staging",
	async (preset) => {
		const standard = await dockerfile("standard");
		expect(await dockerfile(preset)).not.toBe(standard);

		const staging = { environment: "staging" };
		const standardStaging = await dockerfile("standard", staging);
		expect(await dockerfile(preset, staging)).not.toBe(standardStaging);
	},
);

/** The commands of the last stage. */
const lastStage = (text: string) => text.slice(text.lastIndexOf("\nFROM "));

it("minimal: Node without npm in one layer, and trimmed dependencies", async () => {
	const text = await dockerfile("minimal");

	expect(text).toMatch(
		/FROM node:24-alpine AS runtime\nRUN rm -rf [^]*bin\/npm /,
	);
	expect(lastStage(text)).toMatch(
		/^\nFROM scratch\nCOPY --from=runtime \/ \/\n/,
	);
	expect(text).toContain(
		"RUN find node_modules -type f \\( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' \\) -delete",
	);
});

it("secure: no npm, files of root, a user that Kubernetes knows is not root", async () => {
	const text = await dockerfile("secure");

	expect(lastStage(text)).toContain("FROM scratch\nCOPY --from=runtime / /");
	expect(lastStage(text)).toContain("RUN apk upgrade --no-cache");
	expect(text).not.toContain("--chown");
	expect(text).toContain("\nUSER 1001:1001\n");
});

it("secure: Compose and Kubernetes lock the app in", async () => {
	await dockerfile("secure");
	const compose = read("docker-compose.yml");
	for (const line of [
		"    read_only: true\n",
		"    cap_drop:\n      - ALL\n",
		"      - no-new-privileges:true\n",
		"    tmpfs:\n      - /tmp\n",
	])
		expect(compose).toContain(line);

	await dockerfile("secure", { target: "kubernetes" });
	const deployment = read("k8s/deployment.yaml");
	for (const line of [
		"runAsNonRoot: true",
		"readOnlyRootFilesystem: true",
		"allowPrivilegeEscalation: false",
		'drop: ["ALL"]',
		"mountPath: /tmp",
	])
		expect(deployment).toContain(line);

	await dockerfile("standard");
	expect(read("docker-compose.yml")).not.toContain("read_only");
	await dockerfile("standard", { target: "kubernetes" });
	expect(read("k8s/deployment.yaml")).not.toContain("readOnlyRootFilesystem");
});

describe("fast-startup", () => {
	it("compiles the dependencies as the user that runs the app", async () => {
		const text = await dockerfile("fast-startup");

		expect(text).toMatch(
			/ENV NODE_COMPILE_CACHE=\/app\/\.compile-cache\n\nUSER nodejs\nRUN node -e "/,
		);
		// A quote or a dollar would end or change the command in the shell.
		const [, script] = /RUN node -e "(.*)" \|\| true/.exec(text)!;
		expect(script).not.toMatch(/["$`\\]/);
		expect(() => new Function(script)).not.toThrow();
	});

	it("needs no other Node version than the images have", async () => {
		expect(await dockerfile("fast-startup")).toContain(
			"FROM node:24-alpine",
		);

		manifest({ engines: { node: ">=24" } });
		expect(await dockerfile("fast-startup")).toContain(
			"FROM node:24-alpine",
		);

		expect(output).not.toContain("needs Node 22");
	});

	it.each(["^20.19.0", "20.x", ">=20 <22"])(
		"keeps to engines.node %s, and says what it costs",
		async (node) => {
			manifest({ engines: { node } });

			expect(await dockerfile("fast-startup")).toContain(
				"FROM node:20-alpine",
			);

			expect(output).toContain("fast-startup preset needs Node 22");
		},
	);
});

describe("multi-arch", () => {
	it("builds once, and installs the dependencies for each platform", async () => {
		const text = await dockerfile("multi-arch");

		expect(text).toContain(
			"FROM --platform=$BUILDPLATFORM node:24-alpine AS builder",
		);
		expect(text).toMatch(
			/FROM node:24-alpine AS dependencies\n[^]*RUN npm ci --omit=dev\n/,
		);
		expect(text).toContain(
			"COPY --from=dependencies --chown=nodejs:nodejs /app/node_modules",
		);
		expect(text.match(/npm ci --omit=dev/g)).toHaveLength(1);
		expect(output).toContain(
			"docker buildx build --platform linux/amd64,linux/arm64 -t",
		);
	});

	it("the build tools of native packages are in both stages", async () => {
		manifest({ dependencies: { bcrypt: "1" } });

		const text = await dockerfile("multi-arch");

		expect(text.match(/apk add --no-cache python3/g)).toHaveLength(2);
	});
});
