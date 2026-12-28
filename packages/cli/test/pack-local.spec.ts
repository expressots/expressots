import { spawnSync } from "../../../scripts/test-support/child-process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// A process gets 120 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(130_000);

const SCRIPT = "scripts/pack-local.mjs";
const FILES = [SCRIPT, "scripts/release/exec.mjs", "scripts/release/steps.mjs"];

// The script names every package it would pack that is not built, and stops
// before it packs or installs anything. That says which ones it chose.
describe("pack:local --link", () => {
	let root: string;

	const write = (file: string, content: string): void => {
		const at = path.join(root, file);
		fs.mkdirSync(path.dirname(at), { recursive: true });
		fs.writeFileSync(at, content);
	};

	const link = (manifest: object): string => {
		write("app/package.json", JSON.stringify(manifest));
		const { status, stderr } = spawnSync(
			process.execPath,
			[path.join(root, SCRIPT), "--link", path.join(root, "app")],
			{ encoding: "utf8" },
		);
		expect(status).toBe(1);
		return stderr;
	};

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-link-"));
		for (const file of FILES) {
			write(
				file,
				fs.readFileSync(
					path.resolve(__dirname, "../../..", file),
					"utf8",
				),
			);
		}
		for (const [name, isPrivate] of [
			["public", false],
			["held", true],
			["internal", true],
		] as const) {
			write(
				`packages/${name}/package.json`,
				JSON.stringify({
					name: `@x/${name}`,
					version: "1.0.0",
					main: "./lib/index.js",
					private: isPrivate,
				}),
			);
		}
	});

	afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

	it.each(["dependencies", "devDependencies"])(
		"packs a private package the application lists in %s, and no other",
		(section) => {
			const chosen = link({ [section]: { "@x/held": "*" } });
			expect(chosen).toContain("@x/public");
			expect(chosen).toContain("@x/held");
			expect(chosen).not.toContain("@x/internal");
		},
	);

	it("packs no private package for an application that lists none", () => {
		const chosen = link({ dependencies: { "@x/public": "*" } });
		expect(chosen).toContain("@x/public");
		expect(chosen).not.toContain("@x/held");
		expect(chosen).not.toContain("@x/internal");
	});
});
