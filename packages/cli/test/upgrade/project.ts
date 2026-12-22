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
const CORE = path.join(PACKAGES, "core");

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
			types: [],
		},
		include: ["src/**/*.ts", "test/**/*.ts"],
	}),
	"src/main.ts": `import { bootstrap, loadEnvSync } from "@expressots/core";
import { App } from "./app";

loadEnvSync();

void bootstrap(App);
`,
};

const source = (file: string): Array<string> => [
	path.join(PACKAGES, file).split(path.sep).join("/"),
];
const SOURCES = {
	"@expressots/micro/node": source("micro/src/node/index.ts"),
	"@expressots/micro/middleware": source("micro/src/middleware/index.ts"),
	"@expressots/core": source("core/src/index.ts"),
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
        ${hooks.configure ?? ""}
    }
}
`;
}

/** Write a project. `from` is copied first, then the files are written over it. */
export function project(
	files: Record<string, string>,
	from?: string,
	common: Record<string, string> = COMMON,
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
		...SOURCES,
	};
	fs.writeFileSync(tsconfig, JSON.stringify(config));
	const link = (name: string, target: string): void => {
		const at = path.join(root, "node_modules", name);
		fs.mkdirSync(path.dirname(at), { recursive: true });
		// "junction" makes a directory link on Windows without admin rights.
		fs.symlinkSync(fs.realpathSync(target), at, "junction");
	};
	link("@expressots/core", CORE);
	for (const name of ["adapter-express", "micro", "shared"])
		link(`@expressots/${name}`, path.join(PACKAGES, name));
	for (const name of ["zod", "typescript", "class-validator"])
		link(name, path.join(CORE, "node_modules", name));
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
	return upgrade({
		cwd,
		modules: options.modules ?? [],
		without: options.without ?? [],
	}).json;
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
