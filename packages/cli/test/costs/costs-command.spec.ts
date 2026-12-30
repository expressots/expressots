/**
 * `expressots costs` as a person calls it: the prices it uses, where it says
 * they come from, what it writes, and how it ends.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "../../../../scripts/test-support/child-process";

// A process gets 120 s, and some tests start several; one that hangs shows its output.
jest.setTimeout(250_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");
const REMOTE =
	"https://raw.githubusercontent.com/expressots/pricing/main/pricing.json";

const AWS = {
	serviceName: "My Fargate",
	model: "per-hour",
	basePrice: 0,
	cpuPerHour: 1,
	memoryPerGbHour: 0,
	storagePerGb: 0,
	bandwidthPerGb: 0,
	freeBandwidth: 0,
};

let root: string;
let cwd: string;
let home: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "ex-costs-"));
	cwd = path.join(root, "empty");
	home = path.join(root, "home");
	fs.mkdirSync(cwd);
	fs.mkdirSync(path.join(home, ".expressots"), { recursive: true });
	configure({ sources: ["local"] });
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

function configure(pricing: object | string): void {
	fs.writeFileSync(
		path.join(home, ".expressots", "config.json"),
		typeof pricing === "string" ? pricing : JSON.stringify({ pricing }),
	);
}

function ownPrices(aws: object = AWS): void {
	fs.writeFileSync(
		path.join(home, ".expressots", "pricing.json"),
		JSON.stringify({
			version: "9.9.9",
			updated: "2026-12-30T00:00:00Z",
			providers: { aws },
		}),
	);
}

/** Have the CLI's `https.get` do this instead of asking the network. */
function network(body: string): string {
	const file = path.join(root, "network.cjs");
	fs.writeFileSync(
		file,
		`const { EventEmitter } = require("node:events");
require("node:https").get = (url, options, answer) => {
	const request = new EventEmitter();
	request.destroy = () => {};
	process.nextTick(() => { ${body} });
	return request;
};`,
	);
	return file;
}

const answers = (status: number, text = ""): string =>
	`const response = new EventEmitter();
	response.statusCode = ${status};
	answer(response);
	response.emit("data", ${JSON.stringify(text)});
	response.emit("end");`;

function costs(args: string[], preload?: string) {
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		[...(preload ? ["--require", preload] : []), CLI, "costs", ...args],
		{
			cwd,
			encoding: "utf8",
			env: { ...process.env, HOME: home, USERPROFILE: home, NO_COLOR: "1" },
		},
	);
	return { status, stdout, stderr };
}

const written = (): string =>
	fs.readFileSync(path.join(cwd, "report"), "utf8");

describe("the prices of estimate and compare", () => {
	it("are the person's own, for the providers these have", () => {
		ownPrices();
		const one = costs(["estimate", "-p", "aws", "--format", "json"]);
		expect(JSON.parse(one.stdout)).toMatchObject({
			provider: "Aws",
			service: "My Fargate",
			monthlyCost: 720,
			priceSource: "local",
		});

		// The second call reads the cache, and names the same source.
		const all = JSON.parse(costs(["compare", "--format", "json"]).stdout);
		expect(all).toHaveLength(8);
		const sources = Object.fromEntries(
			all.map((e: { provider: string; priceSource: string }) => [
				e.provider,
				e.priceSource,
			]),
		);
		expect(sources).toMatchObject({ Aws: "local", Gcp: "built-in" });
	});

	it.each([
		["estimate", "text"],
		["estimate", "markdown"],
		["compare", "text"],
		["compare", "markdown"],
	])("%s says in %s where they come from", (action, format) => {
		const args = [action, "-p", "aws", "--format", format];
		expect(costs(args).stdout).toContain("Prices: built-in");
		ownPrices();
		expect(costs(args).stdout).toContain(
			action === "estimate"
				? "Prices: local (v9.9.9)\n"
				: "Prices: local (v9.9.9), built-in for gcp, azure, railway",
		);
	});

	it("costs pricing names the same source", () => {
		ownPrices();
		expect(costs(["pricing", "-p", "aws"]).stdout).toContain(
			"Prices: local (v9.9.9)\n",
		);
		expect(costs(["pricing", "-p", "gcp"]).stdout).toContain(
			"Prices: built-in\n",
		);
	});

	it("are the built-in ones, with a warning, when the own list is broken", () => {
		ownPrices({ ...AWS, storagePerGb: undefined });
		const { status, stdout, stderr } = costs([
			"estimate",
			"-p",
			"aws",
			"--format",
			"json",
		]);
		expect(status).toBe(0);
		expect(JSON.parse(stdout).priceSource).toBe("built-in");
		expect(stderr).toContain("aws.storagePerGb");
		expect(stderr).toContain(path.join(home, ".expressots", "pricing.json"));
	});
});

describe("costs update", () => {
	it("names the address and its status, what works instead, and ends with 1", () => {
		configure({});
		const { status, stderr } = costs(["update"], network(answers(404)));
		expect(status).toBe(1);
		expect(stderr).toContain(`${REMOTE} answered 404`);
		expect(stderr).not.toContain("network connection");
		expect(stderr).toContain(
			`Fix: Put your own prices in ${path.join(home, ".expressots", "pricing.json")}`,
		);
	});

	it("names the network error", () => {
		configure({});
		const { status, stderr } = costs(
			["update"],
			network(
				`request.emit("error", new Error("getaddrinfo ENOTFOUND host"))`,
			),
		);
		expect(status).toBe(1);
		expect(stderr).toContain(
			`${REMOTE} could not be reached: getaddrinfo ENOTFOUND host`,
		);
	});

	it("names the setting when the person's own file is not among the sources", () => {
		configure({ sources: ["api"] });
		const { status, stderr } = costs(["update"]);
		expect(status).toBe(1);
		expect(stderr).toContain(`Add "local" to "sources" in`);
	});

	it("ends with 0 when a source has prices", () => {
		configure({});
		ownPrices();
		const own = costs(["update"], network(answers(404)));
		expect(own.status).toBe(0);
		expect(own.stdout).toContain("Source: local");

		const list = JSON.stringify({ version: "1", providers: { aws: AWS } });
		const remote = costs(["update"], network(answers(200, list)));
		expect(remote.status).toBe(0);
		expect(remote.stdout).toContain("Source: remote");
	});
});

describe("--format and --output", () => {
	const actions = [["estimate", "-p", "aws"], ["estimate"], ["compare"]];

	it.each(actions)("%s %s %s writes JSON, and nothing else", (...args) => {
		const call = args.filter(Boolean);
		const { stdout } = costs([...call, "--format", "json"]);
		expect(() => JSON.parse(stdout)).not.toThrow();
		const saved = costs([...call, "--format", "json", "-o", "report"]);
		expect(saved.stdout).toBe("✓ Saved to report\n");
		expect(written()).toBe(stdout);
	});

	it.each(actions)("%s %s %s writes text and markdown", (...args) => {
		const call = args.filter(Boolean);
		for (const format of [[], ["--format", "markdown"]]) {
			const { stdout } = costs([...call, ...format]);
			const saved = costs([...call, ...format, "-o", "report"]);
			expect(saved.stdout).toBe("✓ Saved to report\n");
			expect(written()).toBe(stdout);
			expect(stdout.startsWith("# ")).toBe(format.length > 0);
		}
	});

	it("says what to do when the file cannot be written", () => {
		const { status, stderr } = costs(["compare", "-o", "no/such/folder"]);
		expect(status).toBe(1);
		expect(stderr).toContain("Fix: ");
		expect(stderr).not.toContain("    at ");
	});

	it("keeps JSON alone on stdout when the settings are broken", () => {
		configure("{");
		const { stdout, stderr } = costs(
			["compare", "--format", "json"],
			network(answers(404)),
		);
		expect(() => JSON.parse(stdout)).not.toThrow();
		expect(stderr).toContain("is not valid JSON");
	});
});

describe("options without an effect", () => {
	it.each(["estimate", "compare", "optimize", "pricing", "info"])(
		"%s accepts --region and --service, and warns on stderr",
		(action) => {
			const plain = costs([action]);
			expect(plain.stderr).toBe("");
			const given = costs([action, "-r", "eu-west-1", "-s", "ecs"]);
			expect(given.status).toBe(0);
			expect(given.stdout).toBe(plain.stdout);
			expect(given.stderr).toContain("--region has no effect");
			expect(given.stderr).toContain("--service has no effect");
		},
	);

	it("pricing says so of --format and --output", () => {
		const { stderr } = costs(["pricing", "--format", "json", "-o", "x"]);
		expect(stderr).toContain("--format has no effect");
		expect(stderr).toContain("--output has no effect");
	});

	it("the help says so", () => {
		const { stdout } = costs(["--help"]);
		expect(stdout).toMatch(/--region .*no effect/);
		expect(stdout).toMatch(/--service .*no effect/);
		expect(stdout).toMatch(/--output .*estimate and compare/);
	});
});
