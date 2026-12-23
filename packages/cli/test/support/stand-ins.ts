import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const CLI = path.resolve(__dirname, "../../bin/cli.js");

/** The environment without its PATH, which Windows may spell otherwise. */
const environment = Object.fromEntries(
	Object.entries(process.env).filter(([key]) => !/^path$/i.test(key)),
);

/** Programs that stand in for others on PATH and write down their calls. */
export class StandIns {
	private readonly log: string;

	/** @param bin - Folder of the programs, and the only one on PATH. */
	constructor(private readonly bin: string) {
		fs.mkdirSync(bin);
		this.log = path.join(bin, "calls");
		fs.writeFileSync(this.log, "");
	}

	/**
	 * Add a program.
	 * @param body - JavaScript it runs; `args` and `line` (`args` joined by
	 *   spaces) are what it was called with.
	 */
	add(program: string, body = ""): void {
		const file = path.join(this.bin, program);
		fs.writeFileSync(
			file,
			`#!${process.execPath}
const args = process.argv.slice(2);
const line = args.join(" ");
const { PORT, DEBUG_PORT } = process.env;
require("fs").appendFileSync(${JSON.stringify(this.log)}, JSON.stringify({
	program: ${JSON.stringify(program)}, args, cwd: process.cwd(), PORT, DEBUG_PORT,
}) + "\\n");
${body}
`,
			{ mode: 0o755 },
		);
		// What Windows runs.
		fs.writeFileSync(
			`${file}.cmd`,
			`@"${process.execPath}" "%~dp0${program}" %*\r\n`,
		);
	}

	/** Every call so far, oldest first. */
	calls(): Array<{
		program: string;
		args: string[];
		cwd: string;
		PORT?: string;
		DEBUG_PORT?: string;
	}> {
		return fs
			.readFileSync(this.log, "utf8")
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line));
	}

	/** Run the built CLI in a folder, with only these programs on PATH. */
	cli(
		cwd: string,
		...args: string[]
	): { status: number | null; output: string } {
		const { status, stdout, stderr } = spawnSync(
			process.execPath,
			[CLI, ...args],
			{
				cwd,
				encoding: "utf8",
				env: { ...environment, PATH: this.bin, NO_COLOR: "1" },
			},
		);
		return { status, output: stdout + stderr };
	}
}
