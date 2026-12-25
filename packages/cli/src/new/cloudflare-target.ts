import fs from "node:fs";
import path from "node:path";
import {
	getExecCommand,
	getRunScriptCommand,
} from "../utils/package-manager-commands";

// Bump these together when preparing a CLI release, after checking the latest
// compatibility date supported by the selected Wrangler/workerd version.
export const CLOUDFLARE_COMPATIBILITY_DATE = "2026-07-29";
export const WRANGLER_VERSION = "^4.115.0";

/**
 * Worker tests run inside workerd via Miniflare, not under Node.
 *
 * Node-hosted tests are wrong in both directions here: undici omits
 * `content-length`, so body-parser short-circuits and a Worker that 500s on
 * every request goes green; and undici rejects a 204 `Response` body that
 * workerd accepts, so a correct endpoint fails its own suite. The pool's
 * vitest peer range is narrow, so these three move together.
 *
 * The fourth, @vitest/coverage-istanbul, takes VITEST_VERSION itself: each
 * release of it accepts only the vitest of the same version. It is Istanbul,
 * because V8 coverage stops inside workerd: No such module
 * "node:inspector/promises".
 */
export const VITEST_VERSION = "^4.1.0";
export const VITEST_POOL_WORKERS_VERSION = "^0.20.1";

/**
 * Files the micro template ships for the Node.js workflow that have no
 * meaning on Workers. Also used to prune the tsconfig `include` array, so
 * the two never drift apart.
 */
const NODE_ONLY_SCAFFOLD_PATHS = [
	".env.example",
	"examples",
	"expressots.config.ts",
	"tsconfig.build.json",
	// The Worker suite runs on workerd through Vitest, so the Jest config
	// would only serve to run tests against the wrong runtime.
	"jest.config.ts",
] as const;

const WORKER_TYPES_FILE = "worker-configuration.d.ts";

/**
 * Supplies the `cloudflare:test` module declarations used by the spec. The
 * declarations live behind the `/types` subpath, not the package root.
 */
const WORKER_TEST_TYPES = "@cloudflare/vitest-pool-workers/types";

export interface CloudflareTargetOptions {
	targetDir: string;
	projectName: string;
	packageManager?: string;
}

const CLOUDFLARE_API_SOURCE = `import { micro } from "@expressots/micro";

const app = micro();

app.get("/", () => "Hello from ExpressoTS on Cloudflare Workers!");

app.get("/health", () => ({
    status: "ok",
    timestamp: new Date().toISOString(),
}));

export default { fetch: app.handler };
`;

const CLOUDFLARE_DEV_VARS = `# Read by \`wrangler dev\` only, and never deployed. With NODE_ENV set to
# development, a local error response says what failed. A deployed Worker has
# no NODE_ENV and answers errors as production: no messages, no stack traces.
NODE_ENV=development
`;

const CLOUDFLARE_TEST_SOURCE = `import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

// SELF.fetch() dispatches through the real Worker inside workerd, so these
// assertions exercise the runtime the code actually ships to.
describe("Cloudflare Worker", () => {
    it("returns the welcome message on GET /", async () => {
        const response = await SELF.fetch("https://example.com/");

        expect(response.status).toBe(200);
        expect(await response.text()).toBe(
            "Hello from ExpressoTS on Cloudflare Workers!",
        );
    });

    it("returns health details on GET /health", async () => {
        const response = await SELF.fetch("https://example.com/health");

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            status: "ok",
            timestamp: expect.any(String),
        });
    });

    it("answers a route that does not exist with a problem document", async () => {
        const response = await SELF.fetch("https://example.com/missing", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ ping: true }),
        });

        expect(response.status).toBe(404);
        expect(response.headers.get("content-type")).toBe(
            "application/problem+json",
        );
        expect(await response.json()).toMatchObject({ errorCode: "EXP2003" });
    });
});
`;

const CLOUDFLARE_VITEST_CONFIG = `import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

// cloudflareTest() is a Vite plugin as of @cloudflare/vitest-pool-workers
// 0.20 / Vitest 4; earlier versions used defineWorkersConfig from the
// "/config" subpath, which no longer exists.
export default defineConfig({
    plugins: [
        cloudflareTest({
            wrangler: { configPath: "./wrangler.toml" },
        }),
    ],
    test: {
        // V8 coverage, the default, stops: workerd has no node:inspector/promises.
        coverage: { provider: "istanbul", include: ["src/**/*.ts"] },
    },
});
`;

/**
 * Workers-flavoured replacement for the template's AGENTS.md. The Node.js
 * version documents `app.listen`, `.env` and `ex prod`, none of which exist
 * on this target — and this is the first file a coding agent reads, so
 * leaving it stale is worse than the README being right.
 */
function createCloudflareAgentsDoc(packageManager: string): string {
	const devCommand = getRunScriptCommand(packageManager, "dev");
	const testCommand = getRunScriptCommand(packageManager, "test");
	const coverageCommand = getRunScriptCommand(
		packageManager,
		"test:coverage",
	);
	const buildCommand = getRunScriptCommand(packageManager, "build");
	const deployCommand = getRunScriptCommand(packageManager, "deploy");
	const typesCommand = getRunScriptCommand(packageManager, "types");

	return `# Agent instructions

ExpressoTS micro API on **Cloudflare Workers**, built on \`@expressots/micro\`:
single-file, functional style. No DI container. Runs on workerd, not Node.js.

## Entry points

- \`src/api.ts\` is the whole app and the Worker module. \`micro()\` from
  \`@expressots/micro\` creates the app; routes are
  \`app.get("/path", (request, ctx) => value)\`; the default export is
  \`{ fetch: app.handler }\`.
- Keep the single-file style. Add routes to \`src/api.ts\`; do not create
  controllers, modules, or usecases here.
- \`wrangler.toml\` is the Worker config: name, entrypoint and compatibility
  date. It has no \`nodejs_compat\` flag, and needs none.

## Writing routes

- A handler takes the Fetch \`Request\` and \`ctx\`, and what it returns is the
  response: a \`Response\` as it is, a string as text, \`undefined\` as 204,
  anything else as JSON. Return \`new Response(body, { status })\` to choose a
  status or headers.
- \`ctx.params\`, \`ctx.query\` (a repeated key is an array), \`ctx.url\`,
  \`ctx.env\` (the Worker's bindings), \`ctx.waitUntil()\`, and
  \`await ctx.body()\`, which parses the body by its content type: JSON, forms,
  text, or bytes. Malformed JSON is answered with 400 and a body over 1 MiB with
  413 (\`micro({ maxBodySize })\` changes it).
- \`throw new HttpError(404, "User 7 not found")\` (from \`@expressots/micro\`)
  answers with that status. Every error is a problem document
  (\`application/problem+json\`) with an \`errorCode\`.
- Middleware: \`app.use((request, ctx, next) => ...)\` answers by returning a
  value, or lets the request go on by returning \`next()\` or nothing.
- Typed bindings: \`cloudflareBindings<Env>().kv("NAME")\` and
  \`servicesOf(ctx.env).get(token)\` from \`@expressots/micro/cloudflare\`, or
  \`micro<Env>()\` and \`ctx.env.NAME\`. Run the types script after declaring a
  binding in \`wrangler.toml\`.

## Hard constraints on this target

- **No Node.js APIs.** No \`process\`, \`Buffer\`, \`fs\`, \`require\` or Express:
  the Worker runs without \`nodejs_compat\`. Use the Web APIs workerd provides
  (\`fetch\`, \`Request\`, \`Response\`, \`URL\`, \`TextEncoder\`, \`crypto\`).
- **No \`req\`/\`res\`.** This is not Express: handlers get \`(request, ctx)\` and
  return the response.
- **Never call \`app.listen()\`.** Workers has no HTTP port; the runtime invokes
  the exported \`fetch\` handler. There is no \`ex dev\` here and
  \`@expressots/cli\` is not a dependency of this project.
- **No \`.env\` files.** Configuration comes from \`wrangler.toml\` vars and
  secrets, read from \`ctx.env\`. \`.dev.vars\` holds values for \`wrangler dev\`
  only and is never deployed. It sets \`NODE_ENV=development\`, so local error
  responses say what failed; a deployed Worker answers errors as production,
  with no message.

## Commands

- \`${devCommand}\`: \`wrangler dev\` on the local Workers runtime.
- \`${testCommand}\`: Vitest inside workerd via \`@cloudflare/vitest-pool-workers\`.
- \`${coverageCommand}\`: the same, with Istanbul coverage of \`src/\`. V8
  coverage does not work inside workerd.
- \`${buildCommand}\`: \`wrangler deploy --dry-run\` to validate the bundle.
- \`${deployCommand}\`: deploy to Cloudflare.
- \`${typesCommand}\`: regenerate \`${WORKER_TYPES_FILE}\` after editing
  \`wrangler.toml\`.

## Do not use v3 APIs

These were removed in v4. Never write or suggest:

- \`AppFactory\` (v4 uses \`micro()\` here).
- \`BaseController\` (no controllers in this template at all).
- \`IMiddleware\` (use \`app.use\` with a \`(request, ctx, next)\` function).
`;
}

function getInstallCommand(packageManager: string): string {
	switch (packageManager) {
		case "pnpm":
			return "pnpm install";
		case "yarn":
			return "yarn install";
		case "bun":
			return "bun install";
		default:
			return "npm install";
	}
}

function createCloudflareReadme(packageManager: string): string {
	const installCommand = getInstallCommand(packageManager);
	const devCommand = getRunScriptCommand(packageManager, "dev");
	const buildCommand = getRunScriptCommand(packageManager, "build");
	const deployCommand = getRunScriptCommand(packageManager, "deploy");
	const testCommand = getRunScriptCommand(packageManager, "test");
	const coverageCommand = getRunScriptCommand(
		packageManager,
		"test:coverage",
	);
	const typesCommand = getRunScriptCommand(packageManager, "types");
	const login = getExecCommand(packageManager, "wrangler", ["login"]);
	const loginCommand = [login.command, ...login.args].join(" ");

	return `# ExpressoTS Cloudflare Worker

This ExpressoTS micro API runs on Cloudflare Workers through Wrangler. It is
built on \`@expressots/micro\`, which uses only the Web APIs workerd provides:
no \`nodejs_compat\` flag, and a Worker of a few KiB.

## Install

\`\`\`bash
${installCommand}
\`\`\`

## Local development

\`\`\`bash
${devCommand}
\`\`\`

The development script runs \`wrangler dev\`, which uses the local Workers
runtime and provides Cloudflare bindings. \`.dev.vars\` sets
\`NODE_ENV=development\` for it, so local error responses say what failed.

This target does not use the ExpressoTS CLI (\`ex dev\` and friends) — those
commands drive a Node.js HTTP server, which Workers does not run.
\`@expressots/cli\` is therefore not installed as a dependency of this project.
Wrangler owns the development, build, and deployment workflow instead.

## Project structure

\`\`\`text
src/api.ts                 Worker entrypoint and micro routes
test/api.spec.ts           Vitest tests that run inside workerd
vitest.config.mts          Test runner config, pointed at wrangler.toml
wrangler.toml              Cloudflare Worker configuration
worker-configuration.d.ts  Generated binding types (after running the types script)
\`\`\`

## Defining routes

\`\`\`ts
import { HttpError, micro } from "@expressots/micro";

const app = micro();

app.get("/users/:id", (request, ctx) => {
    if (ctx.params.id !== "1") throw new HttpError(404, "User not found");
    return { id: ctx.params.id };
});

app.post("/users", async (request, ctx) => {
    const user = await ctx.body<{ name: string }>();
    return new Response(JSON.stringify(user), { status: 201 });
});

export default { fetch: app.handler };
\`\`\`

What a handler returns is the response: a \`Response\` as it is, a string as
text, \`undefined\` as 204, anything else as JSON. \`await ctx.body()\` parses
the body by its content type (JSON, forms, text, or bytes); bodies over 1 MiB
are answered with 413, and \`micro({ maxBodySize })\` changes the limit. Every
error is answered with a problem document (\`application/problem+json\`).

## Bindings

Declare a binding in \`wrangler.toml\`, run the types script, and read it from
\`ctx.env\`, or through a typed token:

\`\`\`ts
import { cloudflareBindings, servicesOf } from "@expressots/micro/cloudflare";

const Settings = cloudflareBindings<Env>().kv("SETTINGS");

app.get("/theme", async (request, ctx) => ({
    theme: await servicesOf(ctx.env).get(Settings).get("theme"),
}));
\`\`\`

## Test

\`\`\`bash
${testCommand}
\`\`\`

Tests run **inside workerd**, not Node, using
[\`@cloudflare/vitest-pool-workers\`](https://developers.cloudflare.com/workers/testing/vitest-integration/).
\`SELF.fetch()\` dispatches through the real Worker, so the suite exercises the
runtime this project deploys to.

\`${coverageCommand}\` also reports the coverage of \`src/\`, and writes it to
\`coverage/\`, which Git ignores. It uses Istanbul, because V8 coverage does not
work inside workerd.

## Generate binding types

\`\`\`bash
${typesCommand}
\`\`\`

Wrangler writes \`worker-configuration.d.ts\`, which is included by
\`tsconfig.json\` and ignored by Git.

## Dry-run build

\`\`\`bash
${buildCommand}
\`\`\`

The build script runs \`wrangler deploy --dry-run\` to validate the Worker
bundle without deploying it.

## Login and deploy

\`\`\`bash
${loginCommand}
${deployCommand}
\`\`\`
`;
}

/**
 * Read a file the micro template is expected to ship, converting the raw
 * ENOENT into a message that names the missing file and the target that
 * wanted it. Template drift should read as a template problem, not as a
 * stack trace from the middle of a scaffold.
 */
function readTemplateFile(targetDir: string, relativePath: string): string {
	try {
		return fs.readFileSync(path.join(targetDir, relativePath), "utf8");
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(
			`Cloudflare target: cannot read "${relativePath}" from the micro template (${reason}).`,
		);
	}
}

function configureWorkerGitignore(targetDir: string): void {
	const gitignorePath = path.join(targetDir, ".gitignore");
	const gitignore = readTemplateFile(targetDir, ".gitignore");

	// The template keeps `.env.example` out of the ignore rules with a
	// negation. This target deletes that file, so the negation would dangle.
	// Match on the rule itself rather than on the comment above it: comment
	// wording is prose and drifts, the rule is the contract.
	const lines = gitignore.split(/\r?\n/);
	const cleanedLines = lines
		.filter((line) => line.trim() !== "!.env.example")
		.map((line) =>
			/^#.*environment files/i.test(line) ? "# Environment files" : line,
		);

	const entries = ["/.wrangler/", "/worker-configuration.d.ts", "/.dev.vars"];
	const existing = new Set(cleanedLines.map((line) => line.trim()));
	const additions = entries.filter((entry) => !existing.has(entry));

	let cleanedGitignore = cleanedLines.join("\n");
	if (additions.length > 0) {
		const separator = cleanedGitignore.endsWith("\n") ? "" : "\n";
		cleanedGitignore += `${separator}\n# Cloudflare Workers\n${additions.join("\n")}\n`;
	}

	if (cleanedGitignore === gitignore) {
		return;
	}

	fs.writeFileSync(gitignorePath, cleanedGitignore, "utf8");
}

function configureWorkerTypes(targetDir: string): void {
	const tsconfigPath = path.join(targetDir, "tsconfig.json");
	const tsconfig = readTemplateFile(targetDir, "tsconfig.json");

	// The template tsconfig carries `//` comments, so it is JSONC and cannot
	// go through JSON.parse. Capture just the `include` array and rewrite it
	// in place: everything else in the file — comments included — is
	// preserved byte-for-byte.
	const includePattern = /("include"\s*:\s*)(\[[\s\S]*?\])/;
	const match = tsconfig.match(includePattern);

	if (!match) {
		throw new Error(
			"Cloudflare target: tsconfig.json has no include array to configure.",
		);
	}

	let currentInclude: Array<string>;
	try {
		currentInclude = JSON.parse(match[2]) as Array<string>;
	} catch {
		throw new Error(
			`Cloudflare target: could not parse the tsconfig.json include array (${match[2]}).`,
		);
	}

	// Preserve whatever else the template includes rather than overwriting
	// with a fixed list — a future template entry should survive this target.
	// Only drop entries whose files this target removes.
	const removedFromScaffold = new Set<string>(NODE_ONLY_SCAFFOLD_PATHS);
	const nextInclude = currentInclude.filter(
		(entry) => !removedFromScaffold.has(entry),
	);

	if (!nextInclude.includes(WORKER_TYPES_FILE)) {
		nextInclude.push(WORKER_TYPES_FILE);
	}

	// Replace via a function so `$`-sequences in a path can never be read as
	// replacement patterns.
	const serializedInclude = `[${nextInclude
		.map((entry) => JSON.stringify(entry))
		.join(", ")}]`;

	let next = tsconfig.replace(includePattern, (_full, prefix: string) => {
		return `${prefix}${serializedInclude}`;
	});

	// The template targets CommonJS on Node. A Worker is an ES module bundled
	// by Wrangler, and `moduleResolution: "node"` (Node10) cannot read the
	// `exports` maps that `@cloudflare/vitest-pool-workers` and other modern
	// packages publish — which makes `cloudflare:test` unresolvable and the
	// generated spec fail to typecheck.
	next = next
		.replace(/("module"\s*:\s*)"commonjs"/i, '$1"esnext"')
		.replace(/("moduleResolution"\s*:\s*)"node"/i, '$1"bundler"');

	// Jest's types go with Jest. The Vitest pool ships the `cloudflare:test`
	// module declarations, so without this the generated spec does not
	// typecheck.
	const typesPattern = /("types"\s*:\s*)(\[[\s\S]*?\])/;
	const typesMatch = next.match(typesPattern);
	if (typesMatch) {
		let currentTypes: Array<string> = [];
		try {
			currentTypes = JSON.parse(typesMatch[2]) as Array<string>;
		} catch {
			currentTypes = [];
		}

		// Node's types would type-check APIs a Worker without nodejs_compat
		// does not have; the Worker's own come from the types script.
		const nextTypes = currentTypes.filter(
			(entry) => entry !== "jest" && entry !== "node",
		);
		if (!nextTypes.includes(WORKER_TEST_TYPES)) {
			nextTypes.push(WORKER_TEST_TYPES);
		}

		const serializedTypes = `[${nextTypes
			.map((entry) => JSON.stringify(entry))
			.join(", ")}]`;
		next = next.replace(typesPattern, (_full, prefix: string) => {
			return `${prefix}${serializedTypes}`;
		});
	}

	fs.writeFileSync(tsconfigPath, next, "utf8");
}

function removeNodeScaffoldArtifacts(targetDir: string): void {
	for (const relativePath of NODE_ONLY_SCAFFOLD_PATHS) {
		fs.rmSync(path.join(targetDir, relativePath), {
			recursive: true,
			force: true,
		});
	}
}

export function normalizeWorkerName(projectName: string): string {
	const nameSegments = projectName.split(/[\\/]/).filter(Boolean);
	const leafName = nameSegments[nameSegments.length - 1] ?? projectName;
	const normalized = leafName
		.toLowerCase()
		.replace(/[^a-z0-9-]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 63)
		.replace(/-+$/g, "");

	return normalized || "expressots-worker";
}

export function applyCloudflareTarget({
	targetDir,
	projectName,
	packageManager = "npm",
}: CloudflareTargetOptions): void {
	const packagePath = path.join(targetDir, "package.json");
	const readmePath = path.join(targetDir, "README.md");
	const apiPath = path.join(targetDir, "src", "api.ts");
	const testPath = path.join(targetDir, "test", "api.spec.ts");
	const wranglerPath = path.join(targetDir, "wrangler.toml");

	const packageSource = readTemplateFile(targetDir, "package.json");
	let pkg: {
		main?: string;
		description?: string;
		engines?: Record<string, string>;
		scripts?: Record<string, string>;
		dependencies?: Record<string, string>;
		devDependencies?: Record<string, string>;
	};

	try {
		pkg = JSON.parse(packageSource);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(
			`Cloudflare target: package.json in the micro template is not valid JSON (${reason}).`,
		);
	}

	// The template description advertises the Node-only example apps this
	// target removes.
	pkg.description =
		"ExpressoTS micro API running on Cloudflare Workers via Wrangler";

	pkg.engines = {
		...pkg.engines,
		node: ">=22.0.0",
	};

	pkg.scripts = {
		...pkg.scripts,
		build: "wrangler deploy --dry-run",
		dev: "wrangler dev",
		deploy: "wrangler deploy",
		types: "wrangler types",
		test: "vitest run",
		"test:watch": "vitest",
		"test:coverage": "vitest run --coverage",
	};
	delete pkg.scripts.prod;
	delete pkg.scripts.studio;
	delete pkg.scripts["example:circuit-breaker"];
	delete pkg.scripts["example:service-discovery"];
	delete pkg.scripts["example:service-client"];
	delete pkg.scripts["example:full-di-api"];
	delete pkg.main;

	// The Worker is built on @expressots/micro, which needs neither Express nor
	// the rest of the framework. The template is fetched at the tag of this
	// CLI's release, and the packages of one release share a version, so
	// @expressots/micro takes the adapter's. Applied a second time, it keeps
	// the one it set.
	const frameworkVersion =
		pkg.dependencies?.["@expressots/adapter-express"] ??
		pkg.dependencies?.["@expressots/micro"];
	if (!frameworkVersion) {
		throw new Error(
			"Cloudflare target: the micro template does not depend on @expressots/adapter-express, so the version of @expressots/micro is unknown.",
		);
	}
	const dependencies = { ...pkg.dependencies };
	for (const replaced of [
		"@expressots/adapter-express",
		"@expressots/core",
		"@expressots/shared",
		"express",
		"zod",
	]) {
		delete dependencies[replaced];
	}
	pkg.dependencies = {
		"@expressots/micro": frameworkVersion,
		...dependencies,
	};

	pkg.devDependencies = {
		...pkg.devDependencies,
		"@cloudflare/vitest-pool-workers": VITEST_POOL_WORKERS_VERSION,
		"@vitest/coverage-istanbul": VITEST_VERSION,
		vitest: VITEST_VERSION,
		wrangler: WRANGLER_VERSION,
	};
	delete pkg.devDependencies["@expressots/cli"];
	delete pkg.devDependencies["@expressots/studio"];
	delete pkg.devDependencies["@expressots/studio-agent"];
	delete pkg.devDependencies.tsx;
	// No Express, and no Node.js APIs on a Worker without nodejs_compat.
	delete pkg.devDependencies["@types/express"];
	delete pkg.devDependencies["@types/node"];

	// Jest runs under Node, which is not the runtime this project deploys to.
	// The Worker suite runs inside workerd instead, so Jest and its transform
	// would be dead weight that also invites tests written against the wrong
	// runtime.
	delete pkg.devDependencies.jest;
	delete pkg.devDependencies["jest-util"];
	delete pkg.devDependencies["ts-jest"];
	delete pkg.devDependencies["@types/jest"];

	fs.writeFileSync(packagePath, `${JSON.stringify(pkg, null, 4)}\n`, "utf8");
	fs.writeFileSync(apiPath, CLOUDFLARE_API_SOURCE, "utf8");
	fs.writeFileSync(testPath, CLOUDFLARE_TEST_SOURCE, "utf8");
	fs.writeFileSync(
		path.join(targetDir, "vitest.config.mts"),
		CLOUDFLARE_VITEST_CONFIG,
		"utf8",
	);
	fs.writeFileSync(
		wranglerPath,
		[
			`name = "${normalizeWorkerName(projectName)}"`,
			'main = "src/api.ts"',
			`compatibility_date = "${CLOUDFLARE_COMPATIBILITY_DATE}"`,
			"# No compatibility_flags: @expressots/micro uses only the Web APIs",
			"# workerd provides, so the Worker needs no nodejs_compat.",
			"",
		].join("\n"),
		"utf8",
	);

	fs.writeFileSync(
		path.join(targetDir, ".dev.vars"),
		CLOUDFLARE_DEV_VARS,
		"utf8",
	);

	fs.writeFileSync(
		readmePath,
		createCloudflareReadme(packageManager),
		"utf8",
	);
	fs.writeFileSync(
		path.join(targetDir, "AGENTS.md"),
		createCloudflareAgentsDoc(packageManager),
		"utf8",
	);
	configureWorkerGitignore(targetDir);
	configureWorkerTypes(targetDir);
	removeNodeScaffoldArtifacts(targetDir);
}
