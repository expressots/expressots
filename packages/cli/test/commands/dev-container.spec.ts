/**
 * `expressots dev -c`: which Docker Compose command runs, and how the CLI
 * ends when it fails. `docker` and `docker-compose` are stand-ins on PATH.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StandIns } from "../support/stand-ins";

jest.setTimeout(60_000);

let root: string;
let project: string;
let composeFile: string;
let programs: StandIns;

const dev = (...args: string[]) => programs.cli(project, "dev", ...args);

/** The Compose commands, without the question whether it is there. */
const commands = () =>
	programs
		.calls()
		.filter(({ args }) => args.includes("up"))
		.map(({ program, args }) => [program, ...args]);

beforeEach(() => {
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-dev-container-")),
	);
	project = path.join(root, "my app; $(touch injected) & co");
	fs.mkdirSync(project);
	composeFile = path.join(project, "docker-compose.development.yml");
	fs.writeFileSync(composeFile, "services: {}\n");
	fs.writeFileSync(path.join(project, "Dockerfile.development"), "");
	programs = new StandIns(path.join(root, "bin"));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

describe("dev --container", () => {
	it.each([
		["-c", []],
		["-cb", ["--build"]],
		["-cd", ["-d"]],
		["-cbd", ["--build", "-d"]],
	])("%s gives `up` its flags after it", (flags, rest) => {
		programs.add("docker");

		expect(dev(flags).status).toBe(0);

		expect(commands()).toEqual([
			["docker", "compose", "-f", composeFile, "up", ...rest],
		]);
	});

	it("fails and starts nothing when Docker is not running", () => {
		programs.add("docker", `if (line === "info") process.exit(1);`);

		const { status, output } = dev("-c");

		expect(status).toBe(1);
		expect(output).toContain("Docker is not running");
		expect(commands()).toEqual([]);
	});

	it("fails when the compose file is missing and cannot be generated", () => {
		fs.rmSync(composeFile);
		// A folder has its name, so the file cannot be written.
		fs.mkdirSync(path.join(project, "docker-compose.development.yml"));
		fs.rmSync(path.join(project, "Dockerfile.development"));
		programs.add("docker");

		const { status, output } = dev("-cd");

		expect(status).toBe(1);
		expect(output).toContain("Failed to generate Docker files");
		expect(commands()).toEqual([]);
	});

	it("fails and starts nothing when docker-setup.js fails", () => {
		fs.writeFileSync(path.join(project, "package.docker.json"), "{}");
		fs.writeFileSync(
			path.join(project, "docker-setup.js"),
			"process.exit(7);",
		);
		programs.add("docker");

		const { status, output } = dev("-c");

		expect(status).toBe(1);
		expect(output).toContain("npm run docker:setup");
		expect(commands()).toEqual([]);
	});

	it("names the commands of this CLI to see the logs and to stop", () => {
		programs.add("docker");

		const { output } = dev("-cd");

		expect(output).toContain("expressots container-dev stop");
		expect(output).toContain("expressots container-dev logs");
		expect(output).not.toContain("docker-compose -f");
	});

	it("fails once when docker compose fails in the background", () => {
		programs.add("docker", `if (args.includes("up")) process.exit(1);`);
		programs.add("docker-compose");

		const { status, output } = dev("-cd");

		expect(status).toBe(1);
		expect(output).toContain("Error running docker compose");
		expect(output).not.toContain("Containers started");
		expect(commands()).toHaveLength(1);
	});

	it("exits with the code of Compose in the foreground", () => {
		programs.add("docker", `if (args.includes("up")) process.exit(14);`);

		expect(dev("-c").status).toBe(14);
	});

	it("runs docker-compose where docker has no compose", () => {
		programs.add("docker", `if (args[0] === "compose") process.exit(1);`);
		programs.add("docker-compose");

		expect(dev("-cb").status).toBe(0);

		expect(commands()).toEqual([
			["docker-compose", "-f", composeFile, "up", "--build"],
		]);
	});
});
