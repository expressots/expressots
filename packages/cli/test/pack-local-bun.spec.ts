import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// A process gets 30 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(40_000);

const ROOT = path.resolve(__dirname, "../../..");
const FILES = [
	"scripts/pack-local.mjs",
	"scripts/release/exec.mjs",
	"scripts/release/steps.mjs",
];

// Stand-ins on PATH: `pnpm pack --pack-destination <folder>` makes a file for
// the package it is started in, and `bun install` does nothing. Windows starts
// neither of them this way.
const PNPM = `#!/usr/bin/env node
const fs = require("node:fs");
const { name, version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const file = name.slice(1).replace("/", "-") + "-" + version + ".tgz";
fs.writeFileSync(process.argv[4] + "/" + file, name);
`;
const BUN = "#!/usr/bin/env node\n";

(process.platform === "win32" ? describe.skip : describe)(
	"pack:local --link --pm bun",
	() => {
		let root: string;

		const write = (file: string, content: string, mode?: number): void => {
			const at = path.join(root, file);
			fs.mkdirSync(path.dirname(at), { recursive: true });
			fs.writeFileSync(at, content, { mode });
		};

		const run = (manifest: object) => {
			write("app/package.json", JSON.stringify(manifest));
			const app = path.join(root, "app");
			return spawnSync(
				process.execPath,
				[
					path.join(root, "scripts/pack-local.mjs"),
					...["--link", app, "--pm", "bun"],
				],
				{
					encoding: "utf8",
					timeout: 30_000,
					env: {
						...process.env,
						PATH: `${path.join(root, "bin")}${path.delimiter}${process.env.PATH}`,
					},
				},
			);
		};

		const linked = () =>
			JSON.parse(
				fs.readFileSync(path.join(root, "app/package.json"), "utf8"),
			);

		/** The application's package.json after it was linked. */
		const link = (manifest: object): any => {
			const { status, stderr } = run(manifest);
			expect(stderr).toBe("");
			expect(status).toBe(0);
			return linked();
		};

		beforeEach(() => {
			root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-bun-"));
			for (const file of FILES)
				write(file, fs.readFileSync(path.join(ROOT, file), "utf8"));
			write("bin/pnpm", PNPM, 0o755);
			write("bin/bun", BUN, 0o755);
			for (const name of ["core", "micro"])
				write(
					`packages/${name}/package.json`,
					JSON.stringify({
						name: `@expressots/${name}`,
						version: "5.0.0",
					}),
				);
		});

		afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

		const dependencies = { "@expressots/core": "5.0.0" };
		const micro = expect.stringMatching(/^file:.*expressots-micro-5\.0\.0/);

		// Bun reads `resolutions` only when there are no `overrides`.
		it("overrides micro in a project that has overrides", () => {
			const { overrides, resolutions } = link({
				dependencies,
				overrides: { glob: "^14.0.7" },
				resolutions: { qs: "6.0.0" },
			});
			expect(overrides).toMatchObject({
				glob: "^14.0.7",
				"@expressots/micro": micro,
			});
			// Bun did not read it before, and does not now.
			expect(overrides).not.toHaveProperty("qs");
			expect(resolutions).toEqual({ qs: "6.0.0" });
		});

		it("keeps the resolutions of a project that has no overrides", () => {
			const { overrides, resolutions } = link({
				dependencies,
				resolutions: { qs: "6.0.0" },
			});
			expect(overrides).toMatchObject({
				qs: "6.0.0",
				"@expressots/micro": micro,
			});
			expect(resolutions).toEqual({ qs: "6.0.0" });
		});

		// Bun overrides no aliased dependency: compat would get npm's core.
		it.each(["4.6.5", "npm:@expressots/compat@5.0.0"])(
			"refuses a v4 project (%s), leaves it as it is and names the way",
			(core) => {
				const manifest = { dependencies: { "@expressots/core": core } };
				const { status, stdout, stderr } = run(manifest);
				expect(status).toBe(1);
				expect(stdout + stderr).toContain("--pm npm");
				expect(linked()).toEqual(manifest);
			},
		);
	},
);
