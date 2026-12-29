import { spawnSync } from "../../../../scripts/test-support/child-process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validateNewFlags } from "../../src/new/flags";
import { V5_STARTER } from "../../src/new/v5-starter";

const CLI = path.resolve(__dirname, "../../bin/cli.js");

describe("validateNewFlags", () => {
	it.each([
		{},
		{ preview: true },
		{ packageManager: "npm" },
		{ compat: true },
		{ compat: true, packageManager: "npm" },
		{ compat: true, packageManager: "npm", preset: "web", events: true },
		{
			compat: true,
			packageManager: "npm",
			template: "micro",
			target: "cloudflare",
		},
	])("accepts %o", (flags) => {
		expect(validateNewFlags(flags)).toBe(true);
	});

	it.each([
		[{ template: "micro" }, "add --compat for v4"],
		[{ target: "cloudflare" }, "use --compat -t micro"],
		[{ preset: "api" }, "createApp(..., { middleware })"],
		[{ events: true }, "already has events"],
		[{ preview: true, compat: true }, "Leave one of them out"],
		[{ compat: true, template: "micro" }, "Add -p"],
		[
			{ compat: true, packageManager: "npm", target: "cloudflare" },
			"Add -t micro",
		],
		[
			{
				compat: true,
				packageManager: "npm",
				template: "micro",
				preset: "api",
			},
			"is for the application template",
		],
	])("refuses %o, and names the way out", (flags, fix) => {
		expect(() => validateNewFlags(flags)).toThrow(fix);
	});
});

describe("expressots new", () => {
	const dirs: Array<string> = [];
	const tempDir = (): string => {
		const dir = fs.mkdtempSync(
			path.join(os.tmpdir(), "expressots-preview-"),
		);
		dirs.push(dir);
		return dir;
	};
	const run = (
		cwd: string,
		args: Array<string>,
		env: Record<string, string> = {},
	) =>
		spawnSync(process.execPath, [CLI, "new", ...args], {
			cwd,
			encoding: "utf8",
			env: { ...process.env, ...env },
		});

	afterEach(() => {
		for (const dir of dirs)
			fs.rmSync(dir, { recursive: true, force: true });
		dirs.length = 0;
	});

	const scaffold = (cwd: string, ...flags: Array<string>) => {
		const { status, stdout, stderr } = run(
			cwd,
			["app", "-p", "npm", ...flags],
			{
				EXPRESSOTS_DEV: "1",
				EXPRESSOTS_USE_LOCAL_TEMPLATES: "1",
				EXPRESSOTS_SKIP_INSTALL: "1",
			},
		);
		expect(status).toBe(0);
		return `${stdout}${stderr}`;
	};
	const manifest = (cwd: string) =>
		JSON.parse(fs.readFileSync(path.join(cwd, "app/package.json"), "utf8"));

	it.each(["api", "web", "graphql"])(
		"--compat with the preset %s chooses which websites may call, so no start warns",
		(preset) => {
			const cwd = tempDir();
			scaffold(cwd, "--compat", "--preset", preset);
			const app = fs.readFileSync(
				path.join(cwd, "app/src/app.ts"),
				"utf8",
			);
			expect(app).toContain(`applyPreset("${preset}", {`);
			expect(app).toContain("security: { cors: { origin: [] } },");
			expect(app).toContain('origin: ["https://app.example.com"]');
		},
	);

	it("refuses a v4 flag before writing anything", () => {
		const cwd = tempDir();
		const result = run(cwd, ["app", "-p", "npm", "-t", "micro"]);
		expect(result.status).not.toBe(0);
		expect(`${result.stdout}${result.stderr}`).toContain(
			"-t micro is a v4 template",
		);
		expect(fs.existsSync(path.join(cwd, "app"))).toBe(false);
	}, 130_000);

	it("--preview writes the same, and says that it is not needed", () => {
		const [plain, preview] = [tempDir(), tempDir()];
		expect(scaffold(plain)).not.toContain("--preview");
		expect(scaffold(preview, "--preview")).toContain(
			"--preview is no longer needed",
		);
		expect(manifest(preview)).toEqual(manifest(plain));
		// AGENTS.md names the second, so it has to arrive too.
		for (const name of ["AGENTS.md", "docs/agents.md"])
			for (const cwd of [plain, preview])
				expect(
					fs.readFileSync(path.join(cwd, "app", name), "utf8"),
				).toBe(
					fs.readFileSync(
						path.resolve(
							__dirname,
							"../../../../templates",
							V5_STARTER,
							name,
						),
						"utf8",
					),
				);
	}, 250_000);

	it.each([
		["the application", []],
		["the application with events", ["-e"]],
		["micro", ["-t", "micro"]],
	])(
		"--compat writes %s with v5's three packages",
		(_what, flags) => {
			const cwd = tempDir();
			scaffold(cwd, "--compat", ...flags);
			const { dependencies } = manifest(cwd);
			expect(dependencies["@expressots/core"]).toMatch(
				/^npm:@expressots\/compat@/,
			);
			expect(dependencies["@expressots/adapter-express"]).toBeDefined();
			expect(dependencies["@expressots/shared"]).toBeDefined();
		},
		130_000,
	);

	it("writes the v5 starter", () => {
		const cwd = tempDir();
		scaffold(cwd);
		const starter = path.resolve(
			__dirname,
			"../../../../templates",
			V5_STARTER,
		);
		expect(fs.existsSync(starter)).toBe(true);

		const app = path.join(cwd, "app");
		const config = fs.readFileSync(
			path.join(app, "expressots.config.ts"),
			"utf8",
		);
		// The packages say that it is v5.
		expect(config).not.toContain("preview");
		expect(fs.readFileSync(path.join(app, "src/app.ts"), "utf8")).toContain(
			`from "@expressots/core"`,
		);
		expect(manifest(cwd).name).toBe("app");

		// Its own random tokens, so `dev` starts and no token is public.
		const env = fs.readFileSync(path.join(app, ".env"), "utf8");
		const tokens = [...env.matchAll(/^(?:ADMIN|MEMBER)_TOKEN=(.*)$/gm)].map(
			(match) => match[1],
		);
		expect(tokens).toHaveLength(2);
		for (const token of tokens) expect(token).toMatch(/^[0-9a-f]{64}$/);
		expect(tokens[0]).not.toBe(tokens[1]);
		expect(env).not.toContain("replace-me");
		expect(fs.readFileSync(path.join(app, ".gitignore"), "utf8")).toMatch(
			/^\.env$/m,
		);
	}, 130_000);
});
