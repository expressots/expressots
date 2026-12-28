import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as path from "node:path";

const CLI = path.resolve(__dirname, "../../bin/cli.js");

/** The environment without its PATH, which Windows may spell otherwise. */
const environment = Object.fromEntries(
	Object.entries(process.env).filter(([key]) => !/^path$/i.test(key)),
);

interface Outcome {
	status: number | null;
	output: string;
}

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
		const code = `#!${process.execPath}
const args = process.argv.slice(2);
const line = args.join(" ");
const { PORT, DEBUG_PORT } = process.env;
require("fs").appendFileSync(${JSON.stringify(this.log)}, JSON.stringify({
	program: ${JSON.stringify(program)}, args, cwd: process.cwd(), PORT, DEBUG_PORT,
}) + "\\n");
${body}
`;
		fs.writeFileSync(file, code, { mode: 0o755 });
		// What Windows runs, as npm installs a program there.
		fs.writeFileSync(`${file}.js`, code);
		fs.writeFileSync(
			`${file}.cmd`,
			`@"${process.execPath}" "%~dp0\\${program}.js" %*\r\n`,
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
	cli(cwd: string, ...args: string[]): Outcome {
		return this.run(cwd, process.execPath, [CLI, ...args]);
	}

	/** Run any program, with only these on PATH unless `env` says otherwise. */
	run(
		cwd: string,
		command: string,
		args: string[],
		env: NodeJS.ProcessEnv = {},
	): Outcome {
		const { status, stdout, stderr } = spawnSync(command, args, {
			cwd,
			encoding: "utf8",
			env: { ...environment, PATH: this.bin, NO_COLOR: "1", ...env },
		});
		return { status, output: stdout + stderr };
	}
}
