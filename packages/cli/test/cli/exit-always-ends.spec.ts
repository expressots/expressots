import { spawnSync } from "../../../../scripts/test-support/child-process";
import path from "node:path";
import { exitCanHang } from "../../src/utils/exit-always-ends";

// A process gets 120 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(130_000);

const BIN = path.resolve(__dirname, "../../bin");
const CLI = path.join(BIN, "cli.js");

describe("exitCanHang", () => {
	it.each([
		["22.24.0", false],
		["24.0.0", true],
		["24.24.0", true],
		["25.9.0", true],
		["26.13.0", true],
		["26.15.0", true],
		["26.15.1", false],
		["26.16.0", false],
		["27.0.0", false],
	])("is right about Node %s", (node, expected) => {
		expect(exitCanHang({ ...process.versions, node })).toBe(expected);
	});

	it("is false on Bun, which names a version of Node too", () => {
		const versions = { ...process.versions, node: "24.3.0" };
		expect(exitCanHang({ ...versions, bun: "1.5.0" })).toBe(false);
	});
});

/** What a program does for its exit on this version of Node, in order. */
function doneAtExit(program: string, node: string): string[] {
	const script = `
		Object.defineProperty(process.versions, "node", { value: "${node}" });
		const did = (what) => require("node:fs").writeSync(2, "\\ndid=" + what + "\\n");
		require("node:v8").setFlagsFromString = did;
		// Node itself calls this too, to resolve a path on Windows.
		const vm = require("node:vm");
		const { runInNewContext } = vm;
		vm.runInNewContext = (code, ...rest) =>
			code === "gc" ? () => did(code) : runInNewContext(code, ...rest);
		const loaded = () => Object.keys(require.cache).some((file) => file.endsWith("exit-always-ends.js"));
		process.on("exit", () => did(loaded() ? "exit" : "exit, with nothing loaded"));
		process.argv = [process.execPath, ${JSON.stringify(program)}, "--help"];
		require(${JSON.stringify(program)});`;
	const { stderr } = spawnSync(process.execPath, ["-e", script], {
		encoding: "utf8",
	});
	return [...stderr.matchAll(/^did=(.*)$/gm)].map((match) => match[1]);
}

// The hang needs luck, so this proves what prevents it: of 100 runs that exit
// during such compiles, 7 to 35 hang on Node 24.24 and 26.13 without it.
describe.each([
	["the CLI", "cli.js"],
	["the program that loads a v5 application", "check/v5-loader.js"],
])("%s", (_, name) => {
	const program = path.join(BIN, name);

	it("stops the compiles and collects as it exits, on a Node that can hang", () => {
		expect(doneAtExit(program, "24.24.0")).toEqual([
			"exit",
			"--no-concurrent-sparkplug",
			"--no-maglev",
			"--expose-gc",
			"gc",
		]);
	});

	it.each(["22.24.0", "26.15.1"])("only exits on Node %s", (node) => {
		expect(doneAtExit(program, node)).toEqual(["exit"]);
	});
});

it("prints nothing about it, and keeps the exit code", () => {
	const { stderr, status } = spawnSync(process.execPath, [CLI, "--help"], {
		encoding: "utf8",
	});
	expect(stderr).toBe("");
	expect(status).toBe(0);
});
