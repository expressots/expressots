import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validatePreviewFlags } from "../../src/new/target-prompt";

const CLI = path.resolve(__dirname, "../../bin/cli.js");

describe("validatePreviewFlags", () => {
	it("accepts --preview alone, and anything without it", () => {
		expect(validatePreviewFlags(true, {})).toBe(true);
		expect(
			validatePreviewFlags(undefined, {
				template: "micro",
				preset: "api",
			}),
		).toBe(true);
	});

	it.each([
		[{ template: "application" }, "leave out -t"],
		[
			{ target: "cloudflare" },
			"cloudflare target is for the micro template",
		],
		[{ preset: "api" }, "takes no middleware preset"],
		[{ events: true }, "already includes events"],
	])("refuses %o with --preview", (flags, reason) => {
		expect(() => validatePreviewFlags(true, flags)).toThrow(reason);
	});
});

describe("expressots new --preview", () => {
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

	it("lists --preview in the help", () => {
		const result = spawnSync(process.execPath, [CLI, "new", "--help"], {
			encoding: "utf8",
		});
		expect(`${result.stdout}${result.stderr}`).toContain("--preview");
	});

	it.each([
		[["--preview"], "package-manager"],
		[["--preview", "-p", "npm", "-t", "micro"], "leave out -t"],
		[
			["--preview", "-p", "npm", "--preset", "api"],
			"takes no middleware preset",
		],
		[["-p", "npm"], "package-manager -> template"],
	])("refuses %j before writing anything", (flags, reason) => {
		const cwd = tempDir();
		const result = run(cwd, ["app", ...flags]);
		expect(result.status).not.toBe(0);
		expect(`${result.stdout}${result.stderr}`).toContain(reason);
		expect(fs.existsSync(path.join(cwd, "app"))).toBe(false);
	});

	it("scaffolds the v5 preview template", () => {
		const cwd = tempDir();
		const result = run(cwd, ["app", "--preview", "-p", "npm"], {
			EXPRESSOTS_DEV: "1",
			EXPRESSOTS_USE_LOCAL_TEMPLATES: "1",
			EXPRESSOTS_SKIP_INSTALL: "1",
		});
		expect(result.status).toBe(0);

		const app = path.join(cwd, "app");
		const config = fs.readFileSync(
			path.join(app, "expressots.config.ts"),
			"utf8",
		);
		expect(config).toContain(`preview: "v5"`);
		expect(fs.readFileSync(path.join(app, "src/app.ts"), "utf8")).toContain(
			`from "@expressots/core/next"`,
		);
		// AGENTS.md names the second: it has to arrive too.
		for (const name of ["AGENTS.md", "docs/agents.md"])
			expect(fs.existsSync(path.join(app, name))).toBe(true);
		const pkg = JSON.parse(
			fs.readFileSync(path.join(app, "package.json"), "utf8"),
		);
		expect(pkg.name).toBe("app");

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
	}, 60_000);
});
