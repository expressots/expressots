/**
 * v4 projects for the `upgrade` tests, in a temporary folder, with the
 * workspace's own packages installed as links. Their types are read from their
 * sources, so the tests pass whether or not those packages are built.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as ts from "typescript";
import type { Finding, UpgradeReport } from "../../src/upgrade/findings";
import { upgrade } from "../../src/upgrade/upgrade";

const PACKAGES = path.resolve(__dirname, "../../..");
/** v4's core, which a v4 project has under core's name. */
const COMPAT = path.join(PACKAGES, "compat");

const OWN_MODULES = path.resolve(__dirname, "../../node_modules");

export const CLI = path.resolve(__dirname, "../../bin/cli.js");
export const FIXTURES = path.join(__dirname, "fixtures");
export const TEMPLATES = path.resolve(PACKAGES, "../templates");

const made: Array<string> = [];

/** What every v4 project has, unless a test says otherwise. */
const COMMON: Record<string, string> = {
	"package.json": `{ "name": "v4-project", "private": true }\n`,
	"expressots.config.ts": `import { ExpressoConfig, Pattern } from "@expressots/shared";
const config: ExpressoConfig = { entryPoint: "main", sourceRoot: "src", scaffoldPattern: Pattern.KEBAB_CASE, opinionated: true };
export default config;
`,
	"tsconfig.json": JSON.stringify({
		compilerOptions: {
			target: "ES2021",
			module: "commonjs",
			moduleResolution: "node",
			esModuleInterop: true,
			experimentalDecorators: true,
			emitDecoratorMetadata: true,
			strict: true,
			noImplicitAny: false,
			strictPropertyInitialization: false,
			skipLibCheck: true,
			types: ["node"],
		},
		include: ["src/**/*.ts", "test/**/*.ts"],
	}),
	"src/main.ts": `import { bootstrap, loadEnvSync } from "@expressots/core";
import { App } from "./app";

loadEnvSync();

void bootstrap(App);
`,
};

const PASSES = "module.exports = () => (req, res, next) => next();\n";
const MIDDLEWARE: Record<string, string> = {
	cors: `module.exports = ({ origin }) => (req, res, next) => {
	res.setHeader("access-control-allow-origin", origin === true ? req.headers.origin ?? "*" : origin);
	next();
};
`,
	helmet: `module.exports = () => (req, res, next) => {
	res.setHeader("x-content-type-options", "nosniff");
	res.setHeader("strict-transport-security", "max-age=31536000; includeSubDomains");
	next();
};
`,
	"express-rate-limit": PASSES,
	"express-session": PASSES,
	"cookie-session": PASSES,
};

const source = (file: string): Array<string> => [
	path.join(PACKAGES, file).split(path.sep).join("/"),
];
const SOURCES = {
	"@expressots/micro/node": source("micro/src/node/index.ts"),
	"@expressots/micro/middleware": source("micro/src/middleware/index.ts"),
	// As a v4 project has it: compat under core's name.
	"@expressots/core": source("compat/src/index.ts"),
	"@expressots/core-v5": source("core/src/index.ts"),
	"@expressots/core-v5/diagnostics": source("core/src/diagnostics/index.ts"),
	"@expressots/core/next": source("core/src/next/index.ts"),
	"@expressots/adapter-express": source("adapter-express/src/index.ts"),
	"@expressots/shared": source("shared/src/index.ts"),
};

/** An `app.ts` with these modules and hook bodies. */
export function appWith(
	modules: string,
	hooks: { configure?: string; before?: string; members?: string } = {},
): string {
	return `import { AppExpress, setupAuthorizationForExpress, setupEventSystemForExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
${hooks.before ?? ""}
export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer(${modules});
    ${hooks.members ?? ""}
    globalConfiguration(): void {
        this.setGlobalRoutePrefix("/api");
    }
    async configureServices(): Promise<void> {
        this.Middleware.setErrorHandler({ problemJson: true });
        this.Middleware.parse();
        ${hooks.configure ?? ""}
    }
}
`;
}

/**
 * The workspace's packages installed as the 5.0 they will be published as,
 * which they say themselves only once it is released. `core` is what the
 * project has under core's name.
 */
export function installAt5(root: string, core: "core" | "compat"): void {
	for (const name of ["core", "micro", "adapter-express", "shared"]) {
		const at = path.join(root, "node_modules/@expressots", name);
		const target = path.join(PACKAGES, name === "core" ? core : name);
		fs.rmSync(at, { recursive: true, force: true });
		fs.mkdirSync(at, { recursive: true });
		for (const entry of fs.readdirSync(target))
			if (entry !== "package.json" && entry !== "node_modules")
				fs.symlinkSync(path.join(target, entry), path.join(at, entry));
		const manifest = JSON.parse(
			fs.readFileSync(path.join(target, "package.json"), "utf8"),
		);
		fs.writeFileSync(
			path.join(at, "package.json"),
			JSON.stringify({ ...manifest, version: "5.0.0" }),
		);
	}
}

/** Write a project. `from` is copied first, then the files are written over it. */
export function project(
	files: Record<string, string>,
	from?: string,
	common: Record<string, string> = COMMON,
	/** Read the packages as built, as an installed project does, to run it. */
	isBuilt = false,
): string {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "expressots-upgrade-")),
	);
	made.push(root);
	if (from)
		fs.cpSync(from, root, {
			recursive: true,
			filter: (source) => path.basename(source) !== "node_modules",
		});
	for (const [name, text] of Object.entries({ ...common, ...files })) {
		const file = path.join(root, name);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
	}
	const tsconfig = path.join(root, "tsconfig.json");
	const { config } = ts.readConfigFile(tsconfig, ts.sys.readFile);
	config.compilerOptions.paths = {
		...config.compilerOptions.paths,
		...(!isBuilt && SOURCES),
	};
	fs.writeFileSync(tsconfig, JSON.stringify(config));
	const link = (name: string, target: string): void => {
		const at = path.join(root, "node_modules", name);
		fs.mkdirSync(path.dirname(at), { recursive: true });
		// "junction" makes a directory link on Windows without admin rights.
		fs.symlinkSync(fs.realpathSync(target), at, "junction");
	};
	link("@expressots/core", COMPAT);
	for (const name of ["adapter-express", "micro", "shared"])
		link(`@expressots/${name}`, path.join(PACKAGES, name));
	const manifest = path.join(root, "package.json");
	if (
		fs.existsSync(manifest) &&
		fs.readFileSync(manifest, "utf8").includes("npm:@expressots/compat@^5")
	)
		installAt5(root, "compat");
	for (const name of ["zod", "typescript", "class-validator", "@types/node"])
		link(name, path.join(COMPAT, "node_modules", name));
	link("tsx", path.join(OWN_MODULES, "tsx"));
	// The CLI starts the project's own tsx, as a package manager installs it.
	// Copies, because Windows links no file without admin rights; what they
	// start is beside them, `../tsx`.
	const bin = path.join(root, "node_modules/.bin");
	fs.mkdirSync(bin, { recursive: true });
	for (const name of ["tsx", "tsx.cmd"])
		if (fs.existsSync(path.join(OWN_MODULES, ".bin", name)))
			fs.copyFileSync(
				path.join(OWN_MODULES, ".bin", name),
				path.join(bin, name),
			);
	// v4 applies these only where they are installed. What stands for them
	// here says on each answer that it ran.
	for (const [name, text] of Object.entries(MIDDLEWARE)) {
		const at = path.join(root, "node_modules", name);
		fs.mkdirSync(at, { recursive: true });
		fs.writeFileSync(path.join(at, "index.js"), text);
	}
	return root;
}

export function fixture(name: string, files: Record<string, string> = {}) {
	return project(files, path.join(FIXTURES, name));
}

export function removeProjects(): void {
	for (const root of made.splice(0))
		fs.rmSync(root, { recursive: true, force: true });
}

export function run(
	cwd: string,
	options: { modules?: Array<string>; without?: Array<string> } = {},
): UpgradeReport["json"] {
	const { json } = upgrade({
		cwd,
		modules: options.modules ?? [],
		without: options.without ?? [],
	});
	return { ...json, findings: json.findings.filter(isOwn) };
}

/** Whether a finding is not the one every v4 application gets, whose documents also change. */
function isOwn({ message }: Finding): boolean {
	return !message.startsWith("Error documents lose");
}

/** `blocked empty-get`, in the report's order. */
export function rules(findings: ReadonlyArray<Finding>): Array<string> {
	return findings.map(({ level, rule }) => `${level} ${rule}`);
}

/** Every file of a project and what is in it, to show that nothing changed. */
export function contents(root: string): Record<string, string> {
	const found: Record<string, string> = {};
	const visit = (dir: string): void => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const file = path.join(dir, entry.name);
			if (entry.name === "node_modules") continue;
			if (entry.isDirectory()) visit(file);
			else
				found[path.relative(root, file)] =
					`${fs.statSync(file).mtimeMs} ${fs.readFileSync(file, "utf8")}`;
		}
	};
	visit(root);
	return found;
}
