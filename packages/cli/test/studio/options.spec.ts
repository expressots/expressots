import { spawnSync } from "../../../../scripts/test-support/child-process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import yargs from "yargs";
import { studioCommand } from "../../src/studio/cli";

const spawned = jest.fn();
jest.mock("../../src/utils/safe-spawn", () => ({
	safeSpawn: (...args: unknown[]) => {
		spawned(...args);
		return { on: jest.fn() };
	},
	safeSpawnSync: jest.fn(),
}));

/** The arguments that `expressots studio <args>` starts Studio with. */
async function studioArgs(...args: string[]): Promise<string[]> {
	await yargs(["studio", ...args])
		.command(studioCommand())
		.strict()
		.exitProcess(false)
		.fail((message, error) => {
			throw error ?? new Error(message);
		})
		.parseAsync();
	return spawned.mock.calls.pop()[1];
}

describe("the options of `expressots studio`", () => {
	const before = process.cwd();
	let project: string;

	beforeAll(() => {
		project = fs.mkdtempSync(path.join(os.tmpdir(), "studio-options-"));
		fs.mkdirSync(path.join(project, "node_modules/@expressots/studio"), {
			recursive: true,
		});
		process.chdir(project);
	});
	afterAll(() => {
		process.chdir(before);
		fs.rmSync(project, { recursive: true });
	});

	it.each([
		[[], false],
		[["--no-browser"], true],
		[["--no-browser=true"], true],
		[["--no-browser=false"], false],
	])("%j opens no browser: %s", async (args, expected) => {
		expect((await studioArgs(...args)).includes("--no-browser")).toBe(
			expected,
		);
	});

	it("passes the agent port on, also one that Studio will refuse", async () => {
		const port = async (value: string): Promise<string> => {
			const args = await studioArgs("--agent-port", value);
			return args[args.indexOf("--agent-port") + 1];
		};
		expect(await port("4455")).toBe("4455");
		expect(await port("0")).toBe("0");
		expect(await port("text")).toBe("NaN");
	});

	it("takes --src, says that it has no effect, and does not pass it on", async () => {
		const said = jest.spyOn(console, "error").mockImplementation();
		expect(await studioArgs("--src", "./app")).not.toContain("--src");
		expect(said.mock.calls.flat().join("\n")).toMatch(
			/--src has no effect[^]*\n {2}Fix: remove it/,
		);
		said.mockClear();
		expect(await studioArgs()).not.toContain("--src");
		expect(said).not.toHaveBeenCalled();
		said.mockRestore();
	});

	it("refuses an unknown option", async () => {
		await expect(studioArgs("--no-window")).rejects.toThrow("window");
	});

	it("shows --no-browser in the help, and not how it is read", () => {
		const { stdout } = spawnSync(
			process.execPath,
			[path.resolve(__dirname, "../../bin/cli.js"), "studio", "--help"],
			{ encoding: "utf8" },
		);
		expect(stdout).toContain("--no-browser");
		expect(stdout).not.toMatch(/^\s+--browser/m);
		expect(stdout).toMatch(/--src\s+No effect/);
	}, 130_000);
});
