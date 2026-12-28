/**
 * A project with local packages in Docker: `dev -c` and `container-dev start
 * -c` run its docker-setup.js before each build, and not before others.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StandIns } from "../support/stand-ins";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(130_000);

let root: string;
let project: string;
let programs: StandIns;

const put = (name: string, content: string) =>
	fs.writeFileSync(path.join(project, name), content);
/** A Docker that has the images of the list. */
const docker = (images: string[], config = `console.log("my-app-app\\nredis:7");`) =>
	programs.add(
		"docker",
		`if (args.includes("--images")) { ${config} }
if (args[0] === "image" && !args.slice(2).every((one) => ${JSON.stringify(images)}.includes(one))) process.exit(1);
if (/ (up|build)( |$)/.test(line)) console.log("COMPOSE " + args.slice(3).join(" "));`,
	);

beforeEach(() => {
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-local-")),
	);
	project = path.join(root, "my app");
	fs.mkdirSync(path.join(project, ".docker-deps"), { recursive: true });
	put("docker-compose.development.yml", "services: {}\n");
	put("Dockerfile.development", "");
	put("package.json", '{ "dependencies": { "lib": "file:../lib" } }');
	put("package.docker.json", "{}");
	put(".docker-deps/lib.tgz", "");
	put("docker-setup.js", `console.log("PACKED");`);
	programs = new StandIns(path.join(root, "bin"));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

describe.each([[["dev"]], [["container-dev", "start"]]])("%j", (command) => {
	const start = (flags: string) => programs.cli(project, ...command, flags);

	it("runs it before a build that was asked for", () => {
		docker(["my-app-app", "redis:7"]);

		const { status, output } = start("-cdb");

		expect(status).toBe(0);
		expect(output).toMatch(/PACKED[^]*COMPOSE/);
	});

	it("does not run it when the images are there", () => {
		docker(["my-app-app", "redis:7"]);

		const { status, output } = start("-cd");

		expect(status).toBe(0);
		expect(output).not.toContain("PACKED");
		expect(output).toContain("COMPOSE");
	});

	it.each([
		["the image was removed", ["redis:7"], undefined],
		["Compose cannot name its images", ["my-app-app", "redis:7"], "process.exit(1);"],
	])("runs it when %s", (_, images, config) => {
		docker(images, config);

		expect(start("-cd").output).toMatch(/PACKED[^]*COMPOSE/);
	});

	it("starts nothing when it fails", () => {
		docker([]);
		put("docker-setup.js", "process.exit(7);");

		const { status, output } = start("-cdb");

		expect(status).toBe(1);
		expect(output).toContain("Failed to setup local dependencies");
		expect(output).not.toContain("COMPOSE");
	});

	it("asks nothing about images without local packages", () => {
		docker([]);
		put("package.json", '{ "dependencies": { "lib": "1.0.0" } }');

		expect(start("-cdb").output).not.toContain("PACKED");

		expect(programs.calls().flatMap(({ args }) => args)).not.toContain(
			"--images",
		);
	});
});
