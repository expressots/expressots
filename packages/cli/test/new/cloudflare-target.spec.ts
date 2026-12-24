import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	applyCloudflareTarget,
	normalizeWorkerName,
} from "../../src/new/cloudflare-target";

describe("normalizeWorkerName", () => {
	it.each([
		["My Worker", "my-worker"],
		["@scope/My API", "my-api"],
		["--edge__api--", "edge-api"],
		["!!!", "expressots-worker"],
		["a".repeat(70), "a".repeat(63)],
		[`${"a".repeat(62)}-suffix`, "a".repeat(62)],
	])("normalizes %s", (input, expected) => {
		expect(normalizeWorkerName(input)).toBe(expected);
	});
});

function createMicroFixture(): string {
	const targetDir = fs.mkdtempSync(
		path.join(os.tmpdir(), "expressots-cloudflare-target-"),
	);
	fs.mkdirSync(path.join(targetDir, "src"), { recursive: true });
	fs.mkdirSync(path.join(targetDir, "test"), { recursive: true });
	fs.mkdirSync(path.join(targetDir, "examples"), { recursive: true });
	fs.writeFileSync(
		path.join(targetDir, "src", "api.ts"),
		'console.log("node scaffold");\n',
	);
	fs.writeFileSync(
		path.join(targetDir, "test", "api.spec.ts"),
		'import { micro } from "@expressots/adapter-express";\n',
	);
	fs.writeFileSync(
		path.join(targetDir, "README.md"),
		"# Micro\n\n## Learn more\n",
	);
	fs.writeFileSync(path.join(targetDir, "AGENTS.md"), "Run npm run prod.\n");
	fs.writeFileSync(path.join(targetDir, ".env.example"), "PORT=3000\n");
	fs.writeFileSync(
		path.join(targetDir, "examples", "serverless-lambda.example.ts"),
		"export {};\n",
	);
	fs.writeFileSync(
		path.join(targetDir, "expressots.config.ts"),
		"export default {};\n",
	);
	fs.writeFileSync(path.join(targetDir, "tsconfig.build.json"), "{}\n");
	fs.writeFileSync(
		path.join(targetDir, ".gitignore"),
		"/dist\n/node_modules\n\n# Environment files (except examples)\n.env\n!.env.example\n",
	);
	fs.writeFileSync(
		path.join(targetDir, "tsconfig.json"),
		`${JSON.stringify(
			{
				compilerOptions: { types: ["node", "jest"] },
				include: [
					"src/**/*.ts",
					"test/**/*.ts",
					"expressots.config.ts",
				],
				exclude: ["node_modules", "dist"],
			},
			null,
			4,
		)}\n`,
	);
	fs.writeFileSync(
		path.join(targetDir, "package.json"),
		`${JSON.stringify(
			{
				name: "expressots-micro",
				main: "dist/src/api.js",
				engines: {
					node: ">=20.19.0",
				},
				scripts: {
					build: "expressots build",
					dev: "expressots dev",
					prod: "expressots prod",
					studio: "expressots studio",
					test: "jest",
					"example:circuit-breaker":
						"tsx examples/circuit-breaker.example.ts",
					"example:service-discovery":
						"tsx examples/service-discovery.example.ts",
					"example:service-client":
						"tsx examples/service-client.example.ts",
					"example:full-di-api":
						"tsx examples/full-di-api.example.ts",
				},
				dependencies: {
					"@expressots/adapter-express": "4.1.1",
					"@expressots/core": "4.1.1",
					"@expressots/shared": "4.1.1",
					express: "5.2.1",
					zod: "^4.6.7",
				},
				devDependencies: {
					"@expressots/cli": "4.1.1",
					"@expressots/studio": "4.1.1",
					"@expressots/studio-agent": "4.1.1",
					tsx: "4.21.0",
					"@types/express": "5.0.6",
					"@types/node": "25.0.3",
				},
			},
			null,
			4,
		)}\n`,
		"utf8",
	);
	return targetDir;
}

describe("applyCloudflareTarget", () => {
	const temporaryDirectories: string[] = [];

	afterEach(() => {
		for (const directory of temporaryDirectories) {
			fs.rmSync(directory, { recursive: true, force: true });
		}
		temporaryDirectories.length = 0;
	});

	it("generates deterministic Cloudflare artifacts", () => {
		const targetDir = createMicroFixture();
		temporaryDirectories.push(targetDir);
		applyCloudflareTarget({ targetDir, projectName: "@scope/My Worker" });
		applyCloudflareTarget({ targetDir, projectName: "@scope/My Worker" });

		expect(
			fs.readFileSync(path.join(targetDir, "wrangler.toml"), "utf8"),
		).toBe(
			[
				'name = "my-worker"',
				'main = "src/api.ts"',
				'compatibility_date = "2026-07-29"',
				"# No compatibility_flags: @expressots/micro uses only the Web APIs",
				"# workerd provides, so the Worker needs no nodejs_compat.",
				"",
			].join("\n"),
		);

		const api = fs.readFileSync(
			path.join(targetDir, "src", "api.ts"),
			"utf8",
		);
		expect(api).toContain("export default { fetch: app.handler };");
		expect(api).not.toContain("cloudflareAdapter");
		expect(api).not.toMatch(/from "express"|adapter-express/);
		expect(api).not.toContain("app.listen");

		const workerTest = fs.readFileSync(
			path.join(targetDir, "test", "api.spec.ts"),
			"utf8",
		);
		// The suite must run inside workerd, the runtime the Worker ships to.
		expect(workerTest).toContain('import { SELF } from "cloudflare:test";');
		expect(workerTest).toContain('from "vitest"');
		expect(workerTest).toContain('SELF.fetch("https://example.com/")');
		expect(workerTest).toContain("application/problem+json");
		expect(workerTest).not.toContain('import worker from "../src/api"');
		expect(workerTest).not.toContain("micro(");
		expect(workerTest).not.toContain(".listen(");
		expect(workerTest).not.toContain("getHttpServer");

		const pkg = JSON.parse(
			fs.readFileSync(path.join(targetDir, "package.json"), "utf8"),
		);
		expect(pkg.scripts).toMatchObject({
			build: "wrangler deploy --dry-run",
			dev: "wrangler dev",
			deploy: "wrangler deploy",
			types: "wrangler types",
			// Vitest on workerd, not Jest on Node.
			test: "vitest run",
		});
		expect(pkg.scripts.prod).toBeUndefined();
		expect(pkg.scripts.studio).toBeUndefined();
		expect(pkg.devDependencies.wrangler).toBe("^4.115.0");
		expect(pkg.devDependencies["@expressots/studio"]).toBeUndefined();
		expect(pkg.devDependencies["@expressots/studio-agent"]).toBeUndefined();
		expect(pkg.engines.node).toBe(">=22.0.0");
		// The Worker depends on @expressots/micro alone, at the version of the
		// release the template was fetched for.
		expect(pkg.dependencies).toEqual({ "@expressots/micro": "4.1.1" });

		const readme = fs.readFileSync(
			path.join(targetDir, "README.md"),
			"utf8",
		);
		expect(readme.match(/^# ExpressoTS Cloudflare Worker$/gm)).toHaveLength(
			1,
		);
	});

	it("declares the packages its coverage script, tests and test config use", () => {
		const targetDir = createMicroFixture();
		temporaryDirectories.push(targetDir);

		applyCloudflareTarget({ targetDir, projectName: "edge-api" });

		const read = (...file: string[]): string =>
			fs.readFileSync(path.join(targetDir, ...file), "utf8");
		const pkg = JSON.parse(read("package.json"));
		const config = read("vitest.config.mts");

		// Vitest loads @vitest/coverage-<provider>, V8 when none is named.
		expect(pkg.scripts["test:coverage"]).toBe("vitest run --coverage");
		const provider = /provider: "(\w+)"/.exec(config)?.[1] ?? "v8";
		expect(pkg.devDependencies).toHaveProperty([
			`@vitest/coverage-${provider}`,
		]);
		expect(pkg.devDependencies[`@vitest/coverage-${provider}`]).toBe(
			pkg.devDependencies.vitest,
		);
		// V8 coverage does not work inside workerd.
		expect(provider).toBe("istanbul");

		const declared = Object.keys({
			...pkg.dependencies,
			...pkg.devDependencies,
		});
		const imported = [config, read("test", "api.spec.ts")]
			.flatMap((source) => [
				...source.matchAll(/from "((?:@[^/"]+\/)?[^/"]+)/g),
			])
			.map((match) => match[1])
			// The pool provides it to the tests; it is no package.
			.filter((name) => name !== "cloudflare:test");
		expect(imported).not.toHaveLength(0);
		expect(declared).toEqual(expect.arrayContaining(imported));
	});

	it("formats the generated Worker entrypoint", () => {
		const targetDir = createMicroFixture();
		temporaryDirectories.push(targetDir);

		applyCloudflareTarget({ targetDir, projectName: "edge-api" });

		expect(
			fs.readFileSync(path.join(targetDir, "src", "api.ts"), "utf8"),
		).toContain('import { micro } from "@expressots/micro";');
	});

	it("removes Node-only scaffold files and metadata", () => {
		const targetDir = createMicroFixture();
		temporaryDirectories.push(targetDir);

		applyCloudflareTarget({ targetDir, projectName: "edge-api" });

		const pkg = JSON.parse(
			fs.readFileSync(path.join(targetDir, "package.json"), "utf8"),
		);
		expect(pkg.main).toBeUndefined();
		expect(pkg.scripts["example:circuit-breaker"]).toBeUndefined();
		expect(pkg.scripts["example:service-discovery"]).toBeUndefined();
		expect(pkg.scripts["example:service-client"]).toBeUndefined();
		expect(pkg.scripts["example:full-di-api"]).toBeUndefined();
		expect(pkg.devDependencies["@expressots/cli"]).toBeUndefined();
		expect(pkg.devDependencies.tsx).toBeUndefined();
		expect(pkg.devDependencies["@types/express"]).toBeUndefined();
		expect(pkg.devDependencies["@types/node"]).toBeUndefined();
		expect(pkg.description).toBe(
			"ExpressoTS micro API running on Cloudflare Workers via Wrangler",
		);

		for (const nodeOnlyPath of [
			".env.example",
			"examples",
			"expressots.config.ts",
			"tsconfig.build.json",
		]) {
			expect(fs.existsSync(path.join(targetDir, nodeOnlyPath))).toBe(
				false,
			);
		}
	});

	it("builds a Worker that needs nothing from Node.js", () => {
		const targetDir = createMicroFixture();
		temporaryDirectories.push(targetDir);

		applyCloudflareTarget({ targetDir, projectName: "edge-api" });

		// No Express in the bundle, so no iconv-lite shim and no alias for it.
		expect(fs.existsSync(path.join(targetDir, "src", "shims"))).toBe(false);
		const wrangler = fs.readFileSync(
			path.join(targetDir, "wrangler.toml"),
			"utf8",
		);
		expect(wrangler).not.toContain("compatibility_flags =");
		expect(wrangler).not.toContain("alias");
		const vitestConfig = fs.readFileSync(
			path.join(targetDir, "vitest.config.mts"),
			"utf8",
		);
		expect(vitestConfig).not.toContain("alias");
		expect(vitestConfig).toContain('configPath: "./wrangler.toml"');

		// Node's types would type-check APIs the Worker does not have.
		const tsconfig = JSON.parse(
			fs.readFileSync(path.join(targetDir, "tsconfig.json"), "utf8"),
		);
		expect(tsconfig.compilerOptions.types).toEqual([
			"@cloudflare/vitest-pool-workers/types",
		]);
	});

	it("rewrites AGENTS.md for the Worker runtime instead of deleting it", () => {
		const targetDir = createMicroFixture();
		temporaryDirectories.push(targetDir);

		applyCloudflareTarget({ targetDir, projectName: "edge-api" });

		const agents = fs.readFileSync(
			path.join(targetDir, "AGENTS.md"),
			"utf8",
		);

		// The Node-only instructions the template ships must be gone.
		expect(agents).not.toContain("npm run prod");
		expect(agents).not.toContain("start with `app.listen(");
		expect(agents).not.toContain(".env.example");

		// ...and the Worker constraints must be stated, since this is the
		// first file a coding agent reads.
		expect(agents).toContain("Never call `app.listen()`");
		expect(agents).toContain("No Node.js APIs");
		expect(agents).toContain("No `req`/`res`");
		expect(agents).toContain("{ fetch: app.handler }");
		expect(agents).toContain("@expressots/micro/cloudflare");
		expect(agents).not.toContain("cloudflareAdapter");
	});

	it("configures generated Worker tooling artifacts", () => {
		const targetDir = createMicroFixture();
		temporaryDirectories.push(targetDir);

		applyCloudflareTarget({ targetDir, projectName: "edge-api" });

		const gitignore = fs.readFileSync(
			path.join(targetDir, ".gitignore"),
			"utf8",
		);
		expect(gitignore).toContain("/.wrangler/");
		expect(gitignore).toContain("/worker-configuration.d.ts");
		expect(gitignore).toContain("/.dev.vars");
		expect(gitignore).not.toContain("!.env.example");

		// Local runs keep detailed errors; it is ignored, so never deployed.
		expect(
			fs.readFileSync(path.join(targetDir, ".dev.vars"), "utf8"),
		).toMatch(/^NODE_ENV=development$/m);

		const tsconfig = JSON.parse(
			fs.readFileSync(path.join(targetDir, "tsconfig.json"), "utf8"),
		);
		expect(tsconfig.include).toEqual([
			"src/**/*.ts",
			"test/**/*.ts",
			"worker-configuration.d.ts",
		]);
	});

	it("preserves unrelated tsconfig include entries and its comments", () => {
		const targetDir = createMicroFixture();
		temporaryDirectories.push(targetDir);

		// A template that has drifted: a new include entry this target knows
		// nothing about, and the `//` comments that make the file JSONC.
		fs.writeFileSync(
			path.join(targetDir, "tsconfig.json"),
			[
				"{",
				'    "compilerOptions": {',
				"        // Keep decorators on for ExpressoTS",
				'        "experimentalDecorators": true',
				"    },",
				'    "include": ["src/**/*.ts", "test/**/*.ts", "expressots.config.ts", "scripts/**/*.ts"],',
				'    "exclude": ["node_modules", "dist"]',
				"}",
				"",
			].join("\n"),
			"utf8",
		);

		applyCloudflareTarget({ targetDir, projectName: "edge-api" });

		const raw = fs.readFileSync(
			path.join(targetDir, "tsconfig.json"),
			"utf8",
		);

		// Comments survive: the file is rewritten in place, not re-serialized.
		expect(raw).toContain("// Keep decorators on for ExpressoTS");

		const tsconfig = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, "")) as Record<
			string,
			unknown
		>;

		expect(tsconfig.include).toEqual([
			"src/**/*.ts",
			"test/**/*.ts",
			// The unknown entry is kept; only files this target deletes go.
			"scripts/**/*.ts",
			"worker-configuration.d.ts",
		]);
	});

	it("fails with a named error when the template is missing a file", () => {
		const targetDir = createMicroFixture();
		temporaryDirectories.push(targetDir);
		fs.rmSync(path.join(targetDir, "tsconfig.json"));

		expect(() =>
			applyCloudflareTarget({ targetDir, projectName: "edge-api" }),
		).toThrow(/Cloudflare target: cannot read "tsconfig\.json"/);
	});

	it.each([
		[
			"npm",
			[
				"npm install",
				"npm run dev",
				"npm run build",
				"npx wrangler login",
				"npm run deploy",
			],
		],
		[
			"yarn",
			[
				"yarn install",
				"yarn dev",
				"yarn build",
				"yarn wrangler login",
				"yarn deploy",
			],
		],
		[
			"pnpm",
			[
				"pnpm install",
				"pnpm run dev",
				"pnpm run build",
				"pnpm exec wrangler login",
				"pnpm run deploy",
			],
		],
		[
			"bun",
			[
				"bun install",
				"bun run dev",
				"bun run build",
				"bunx wrangler login",
				"bun run deploy",
			],
		],
	])(
		"replaces Node instructions with a %s-specific Worker guide",
		(packageManager, commands) => {
			const targetDir = createMicroFixture();
			temporaryDirectories.push(targetDir);
			const options = {
				targetDir,
				projectName: "edge-api",
				packageManager,
			};

			applyCloudflareTarget(options);

			const readme = fs.readFileSync(
				path.join(targetDir, "README.md"),
				"utf8",
			);
			for (const command of commands) {
				expect(readme).toContain(command);
			}
			expect(readme).toContain("wrangler dev");
			expect(readme).toContain("ex dev");
			expect(readme).toContain("dry-run");
			expect(readme).toContain("no `nodejs_compat` flag");
			expect(readme).toContain("@expressots/micro");
			expect(readme).not.toContain("cloudflareAdapter");
			expect(readme).not.toContain("## Learn more");
			expect(readme).not.toMatch(/\bprod\b/);
			expect(readme).not.toContain("3000");
			expect(readme).not.toContain("app.listen(3000)");
			expect(readme).not.toContain(
				"https://doc.expresso-ts.com/docs/guides/micro-api",
			);
		},
	);
});
