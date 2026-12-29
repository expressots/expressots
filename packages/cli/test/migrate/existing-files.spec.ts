/**
 * `expressots migrate` and the files that are in its folder already: without
 * `--force` each stays byte for byte as it is.
 */

import * as fs from "node:fs";
import https from "node:https";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("inquirer", () => ({ prompt: jest.fn() }));

import inquirer from "inquirer";
import {
	generateMigration,
	initMigration,
	type MigrationOptions,
} from "../../src/migrate/form";
import { StandIns } from "../support/stand-ins";

jest.setTimeout(60_000);

type Path = [MigrationOptions["from"], MigrationOptions["to"], Array<string>];

const PATHS: Array<Path> = [
	[
		"heroku",
		"railway",
		["railway.json", "env-mapping.md", "migrate.js", "migrate.sh"],
	],
	["heroku", "render", ["render.yaml", "env-mapping.md"]],
	["heroku", "fly", ["fly.toml", "migrate.js", "migrate.sh"]],
	[
		"docker-compose",
		"kubernetes",
		[
			"k8s/deployment.yaml",
			"k8s/service.yaml",
			"k8s/configmap.yaml",
			"k8s/secrets.yaml",
			"k8s/ingress.yaml",
			"k8s/kustomization.yaml",
			"kompose-reference.md",
		],
	],
	["docker-compose", "railway", ["railway.json", "service-mapping.md"]],
	["docker-compose", "render", ["render.yaml"]],
	["vercel", "render", ["env-mapping.md", "MIGRATION_NOTES.md"]],
];

let project: string;
let previous: string;
let output: string;

const file = (name: string) => path.join(project, "migration", name);
const read = (name: string) => fs.readFileSync(file(name), "utf8");
const put = (name: string, content: string) => {
	fs.mkdirSync(path.dirname(file(name)), { recursive: true });
	fs.writeFileSync(file(name), content);
};
const all = () =>
	(
		fs.readdirSync(path.join(project, "migration"), {
			recursive: true,
		}) as Array<string>
	)
		.filter((name) => fs.statSync(file(name)).isFile())
		.map((name) => name.split(path.sep).join("/"))
		.sort();

const migrate = (options: Partial<MigrationOptions>) => {
	output = "";
	return generateMigration({
		includeData: false,
		includeSecrets: true,
		dryRun: false,
		outputDir: "./migration",
		...options,
	});
};

beforeEach(() => {
	previous = process.cwd();
	project = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-migration-")),
	);
	process.chdir(project);
	jest.spyOn(https, "get").mockImplementation(() => {
		throw new Error("offline");
	});
	const write = (text: unknown) => {
		output += String(text);
		return true;
	};
	jest.spyOn(process.stdout, "write").mockImplementation(write);
	jest.spyOn(console, "log").mockImplementation((text = "") => {
		write(`${text}\n`);
	});
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(project, { recursive: true, force: true });
	process.exitCode = 0;
});

describe.each(PATHS)("migrate generate --from %s --to %s", (from, to, names) => {
	const files = [...names, "MIGRATION_CHECKLIST.md"].sort();

	it("creates its files, keeps them, and replaces them with --force", async () => {
		await migrate({ from, to });
		expect(all()).toEqual(files);
		const generated = files.map(read);
		for (const name of files)
			expect(output).toContain(`Created migration/${name}`);
		expect(output).toContain("Next Steps");

		for (const name of files) put(name, `my ${name}\r\n`);
		await migrate({ from, to });
		for (const name of files) {
			expect(read(name)).toBe(`my ${name}\r\n`);
			expect(output).toContain(`Kept migration/${name}, which exists`);
		}
		expect(output).toContain("Nothing to write: every file exists");
		expect(output).toContain("add --force");
		expect(output).not.toMatch(/Created|Replaced|Next Steps|may not fit/);

		await migrate({ from, to, force: true });
		expect(files.map(read)).toEqual(generated);
		for (const name of files)
			expect(output).toContain(`Replaced migration/${name}`);

		expect(https.get).not.toHaveBeenCalled();
	});
});

it("init keeps them too", async () => {
	(inquirer.prompt as unknown as jest.Mock).mockResolvedValue({
		from: "docker-compose",
		to: "render",
		includeSecrets: true,
		includeData: false,
		outputDir: "./migration",
	});
	put("render.yaml", "# mine");

	await initMigration({
		includeData: false,
		includeSecrets: true,
		dryRun: false,
		outputDir: "./migration",
	});

	expect(read("render.yaml")).toBe("# mine");
	expect(output).toContain("Created migration/MIGRATION_CHECKLIST.md");
});

it("says that what an earlier migration left may not fit the new one", async () => {
	await migrate({ from: "heroku", to: "railway" });
	await migrate({ from: "heroku", to: "fly" });

	const lines = output.match(/^.*may not fit.*$/gm)!;
	expect(lines).toHaveLength(2);
	for (const kept of ["MIGRATION_CHECKLIST.md", "migrate.js"])
		expect(
			lines.some((line) =>
				line.includes(
					`migration/${kept} was kept and may not fit the new migration/fly.toml`,
				),
			),
		).toBe(true);
});

it("fails when it cannot write", async () => {
	fs.writeFileSync(path.join(project, "migration"), "a file");

	await migrate({ from: "docker-compose", to: "render" });

	expect(process.exitCode).toBe(1);
	expect(output).toContain("Error generating migration");
});

it("the command takes --force", () => {
	const programs = new StandIns(path.join(project, "bin"));
	const cli = (...args: string[]) =>
		programs.cli(
			project,
			...["migrate", "generate", "--from", "heroku", "--to", "fly"],
			...args,
		);
	put("fly.toml", "# mine");

	expect(cli().status).toBe(0);
	expect(read("fly.toml")).toBe("# mine");

	expect(cli("--force").status).toBe(0);
	expect(read("fly.toml")).toContain("Generated by");
}, 250_000);
