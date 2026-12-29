/**
 * `expressots container-dev`: which Docker Compose command runs, and with
 * what.
 *
 * No Docker is needed: `docker` and `docker-compose` are stand-ins on PATH.
 * The project folder has a space and shell characters in its name, which
 * must reach them as they are.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StandIns } from "../support/stand-ins";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(370_000);

const DEV_FILE = "docker-compose.development.yml";

let root: string;
let project: string;
let composeFile: string;
let programs: StandIns;

const run = (...args: string[]) =>
	programs.cli(project, "container-dev", ...args);

/** The calls, without the questions whether Docker and Compose are there. */
const commands = () =>
	programs
		.calls()
		.filter(({ args }) => !["info", "version"].includes(args.at(-1)!));

beforeEach(() => {
	// The real path: a program sees that one as its working directory.
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-dev-form-")),
	);
	project = path.join(root, "my app; $(touch injected) & co");
	fs.mkdirSync(project);
	composeFile = path.join(project, DEV_FILE);
	fs.writeFileSync(composeFile, "services: {}\n");
	programs = new StandIns(path.join(root, "bin"));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

describe("container-dev", () => {
	it.each([
		["start", "-c"],
		["attach"],
		["shell"],
		["logs"],
		["status"],
		["stop"],
	])(
		"%s fails and names the fix when the compose file is missing",
		(...action) => {
			fs.rmSync(composeFile);
			programs.add("docker");

			const { status, output } = run(...action);

			expect(status).toBe(1);
			expect(output).toContain(`${DEV_FILE} not found`);
			expect(output).toContain(
				"expressots containerize compose development\n",
			);
			expect(programs.calls()).toEqual([]);
		},
	);

	it("the command it names creates what is missing, and nothing else", () => {
		fs.rmSync(composeFile);
		const mine = ["Dockerfile.development", ".dockerignore"];
		for (const name of ["package.json", ...mine])
			fs.writeFileSync(path.join(project, name), "{}");
		const config = "expressots.config.ts";
		fs.writeFileSync(path.join(project, config), "export default {};\n");
		programs.add("docker");
		const [, command] =
			/^ {2}expressots (.+)$/m.exec(run("start", "-c").output) ?? [];

		expect(programs.cli(project, ...command.split(" ")).status).toBe(0);

		expect(fs.readdirSync(project).sort()).toEqual(
			["package.json", config, ...mine, DEV_FILE].sort(),
		);
		for (const name of mine)
			expect(fs.readFileSync(path.join(project, name), "utf8")).toBe(
				"{}",
			);
		expect(run("start", "-cd").status).toBe(0);
	});

	it.each([
		["docker-compose.yml", "expressots containerize compose production\n"],
		["mine.yml", "See if --compose-file names the right file"],
	])("the fix for a missing --compose-file %s", (name, fix) => {
		const { status, output } = run("logs", "--compose-file", name);

		expect(status).toBe(1);
		expect(output).toContain(fix);
	});

	it("fails and starts nothing when Docker is not running", () => {
		programs.add("docker", `if (line === "info") process.exit(1);`);

		const { status, output } = run("start", "-c");

		expect(status).toBe(1);
		expect(output).toContain("Docker is not running");
		expect(commands()).toEqual([]);
	});

	it("builds and starts in the background, in the folder and with the ports", () => {
		programs.add("docker", `console.log("ran " + args.at(-1));`);

		const { status, output } = run("start", "-cbd", "--port", "4000");

		expect(status).toBe(0);
		expect(output).toMatch(/ran build[^]*ran -d[^]*started in background/);
		const [build, up] = commands();
		expect(build.args).toEqual(["compose", "-f", composeFile, "build"]);
		expect(up).toEqual({
			program: "docker",
			args: ["compose", "-f", composeFile, "up", "-d"],
			cwd: project,
			PORT: "4000",
			DEBUG_PORT: "9229",
		});
	});

	it("starts in the foreground with the ports", () => {
		programs.add(
			"docker",
			`if (args.at(-1) === "up") console.log("ran up");`,
		);

		expect(run("start", "-c", "--port", "4000").output).toContain("ran up");

		expect(commands()).toEqual([
			{
				program: "docker",
				args: ["compose", "-f", composeFile, "up"],
				cwd: project,
				PORT: "4000",
				DEBUG_PORT: "9229",
			},
		]);
	});

	it("stops the default compose file when the development one is missing", () => {
		const file = path.join(project, "docker-compose.yml");
		fs.renameSync(composeFile, file);
		programs.add("docker");

		expect(run("stop").status).toBe(0);

		expect(commands().map(({ args }) => args)).toEqual([
			["compose", "-f", file, "down"],
		]);
	});

	it.each([
		["attach", ["attach", "app & co"]],
		["shell", ["exec", "app & co", "sh"]],
		["logs", ["logs", "-f", "--tail", "100", "app & co"]],
	])("%s passes the folder and the service as they are", (action, rest) => {
		programs.add("docker");

		expect(run(action, "--service", "app & co").status).toBe(0);

		expect(commands()).toEqual([
			expect.objectContaining({
				args: ["compose", "-f", composeFile, ...rest],
				cwd: project,
			}),
		]);
	});

	it("status shows the containers and what they use", () => {
		programs.add(
			"docker",
			`if (args[0] === "stats") console.log("stats table");`,
		);

		expect(run("status").output).toContain("stats table");

		expect(commands()[0].args).toEqual([
			"compose",
			"-f",
			composeFile,
			"ps",
		]);
	});
});

describe("which Compose runs", () => {
	it.each([
		["there is no docker", false],
		["docker has no compose", true],
	])("docker-compose when %s", (_, docker) => {
		if (docker)
			programs.add(
				"docker",
				`if (args[0] === "compose") process.exit(1);`,
			);
		programs.add("docker-compose");

		expect(run("stop").status).toBe(0);
		expect(run("shell").status).toBe(0);

		expect(
			commands().map(({ program, args }) => [program, ...args]),
		).toEqual([
			["docker-compose", "-f", composeFile, "down"],
			["docker-compose", "-f", composeFile, "exec", "app", "sh"],
		]);
	});

	it("only docker compose when its command fails, and says so", () => {
		programs.add("docker", `if (args.at(-1) === "down") process.exit(3);`);
		programs.add("docker-compose");

		const { status, output } = run("stop");

		expect(status).toBe(1);
		expect(output).toContain("Error running docker compose");
		expect(commands().map(({ program }) => program)).toEqual(["docker"]);
	});

	it("an error when docker-compose fails as the fallback", () => {
		programs.add(
			"docker-compose",
			`if (args.at(-1) === "down") process.exit(3);`,
		);

		const { status, output } = run("stop");

		expect(status).toBe(1);
		expect(output).toContain("Error running docker-compose");
	});

	it.each(["stop", "logs"])(
		"an error with the fix when there is neither: %s",
		(action) => {
			const { status, output } = run(action);

			expect(status).toBe(1);
			expect(output).toContain("Install Docker Compose");
		},
	);
});

describe("how a command in the foreground ends", () => {
	it.each([["attach"], ["shell"], ["logs"], ["start", "-c"]])(
		"%s exits with the code of Compose",
		(...action) => {
			programs.add(
				"docker",
				`if (args[1] === "-f") {
	console.error("no such service");
	process.exit(14);
}`,
			);

			const { status, output } = run(...action);

			expect(status).toBe(14);
			expect(output).toContain("no such service");
			expect(commands()).toHaveLength(1);
		},
	);

	it("a signal that ends Compose is a failure, as in a shell", () => {
		programs.add(
			"docker",
			`if (args[1] === "-f") process.kill(process.pid, "SIGKILL");`,
		);

		// Windows has no signals: there the program ends with 1.
		expect(run("logs").status).toBe(
			process.platform === "win32" ? 1 : 128 + 9,
		);
	});

	it("130, a shell that was left after Ctrl+C, is no failure", () => {
		programs.add("docker", `if (args[1] === "-f") process.exit(130);`);

		expect(run("shell").status).toBe(0);
	});

	// `process.kill()` on Windows ends the program and sends no signal.
	(process.platform === "win32" ? it.skip : it).each([0, 1, 130])(
		"Ctrl+C waits for Compose and exits with 0, whatever Compose exits with: %i",
		(code) => {
			programs.add(
				"docker",
				`if (args[1] === "-f") {
	process.kill(process.ppid, "SIGINT");
	setTimeout(() => {
		console.log("containers stopped");
		process.exit(${code});
	}, 300);
}`,
			);

			const { status, output } = run("logs");

			expect(status).toBe(0);
			expect(output).toContain("containers stopped");
		},
	);
});
