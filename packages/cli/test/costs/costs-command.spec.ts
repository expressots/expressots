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

/** What the CLI wrote into the settings before 5.0.1. */
const OLD_DEFAULTS = {
	sources: ["api", "remote", "local"],
	cacheTTL: 21600,
	customFile: null,
};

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

const ownFile = (): string => path.join(home, ".expressots", "pricing.json");
const cacheFile = (): string =>
	path.join(home, ".expressots", "cache", "pricing.json");

/** The cache as the CLI writes it, with a list of this source. */
function cached(source: string, cpuPerHour: number): void {
	fs.mkdirSync(path.dirname(cacheFile()), { recursive: true });
	fs.writeFileSync(
		cacheFile(),
		JSON.stringify({
			data: { version: "1", providers: { aws: { ...AWS, cpuPerHour } } },
			timestamp: Date.now(),
			source,
		}),
	);
}

/** The monthly cost of AWS, and the source of its price. */
function aws(preload?: string): [number, string] {
	const { stdout } = costs(
		["estimate", "-p", "aws", "--format", "json"],
		preload,
	);
	const { monthlyCost, priceSource } = JSON.parse(stdout);
	return [monthlyCost, priceSource];
}

function costs(args: string[], preload?: string) {
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		[...(preload ? ["--require", preload] : []), CLI, "costs", ...args],
		{
			cwd,
			encoding: "utf8",
			env: {
				...process.env,
				HOME: home,
				USERPROFILE: home,
				NO_COLOR: "1",
			},
		},
	);
	return { status, stdout, stderr };
}

const written = (): string => fs.readFileSync(path.join(cwd, "report"), "utf8");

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
		expect(stderr).toContain(
			path.join(home, ".expressots", "pricing.json"),
		);
	});
});

describe("the sources", () => {
	/** A network that has a list, and keeps a note of being asked. */
	const asked = (): string => path.join(root, "asked");
	const withList = (): string =>
		network(
			`require("node:fs").writeFileSync(${JSON.stringify(asked())}, "");` +
				answers(
					200,
					JSON.stringify({ version: "1", providers: { aws: AWS } }),
				),
		);

	it.each([
		["without settings", undefined],
		["with the defaults that an older CLI wrote", OLD_DEFAULTS],
	])("%s, no command asks the network", (_, settings) => {
		const file = path.join(home, ".expressots", "config.json");
		if (settings) configure(settings);
		else fs.rmSync(file);
		for (const action of [
			"estimate",
			"compare",
			"pricing",
			"info",
			"update",
		]) {
			costs([action], withList());
		}
		expect(fs.existsSync(asked())).toBe(false);
	});

	it.each([
		["the sources alone", { sources: OLD_DEFAULTS.sources }],
		["a file of their own", { ...OLD_DEFAULTS, customFile: "/no/file" }],
		["another order", { ...OLD_DEFAULTS, sources: ["remote", "api"] }],
	])("a person's own settings with %s stay as they are", (_, settings) => {
		configure(settings);
		expect(aws(withList())).toEqual([720, "remote"]);
	});

	it("a list from the network is kept, and an own one before it is read", () => {
		configure({ sources: ["local", "remote"] });
		expect(aws(withList())).toEqual([720, "remote"]);
		fs.rmSync(asked());
		expect(aws(withList())).toEqual([720, "remote"]);
		expect(fs.existsSync(asked())).toBe(false);

		ownPrices({ ...AWS, cpuPerHour: 2 });
		expect(aws(withList())).toEqual([1440, "local"]);
	});

	it("a kept list of a source that is not in the settings is not used", () => {
		cached("remote", 5);
		expect(aws()[1]).toBe("built-in");
	});
});

describe("the person's own file", () => {
	it("is read on every run, and never kept", () => {
		ownPrices();
		expect(aws()).toEqual([720, "local"]);
		ownPrices({ ...AWS, cpuPerHour: 2 });
		expect(aws()).toEqual([1440, "local"]);
		expect(costs(["info"]).stdout).not.toContain("Cache Age");
		expect(fs.existsSync(cacheFile())).toBe(false);
		fs.rmSync(ownFile());
		expect(aws()[1]).toBe("built-in");
	});

	it("comes before the copy that an older CLI kept", () => {
		cached("local", 5);
		expect(aws()[1]).toBe("built-in");
		ownPrices();
		expect(aws()).toEqual([720, "local"]);
	});
});

describe("costs update", () => {
	it("says how to make an own list when there is none, and ends with 1", () => {
		const { status, stderr } = costs(["update"]);
		expect(status).toBe(1);
		expect(stderr).toContain("There is nothing to update");
		expect(stderr).toContain(`Why: There is no file ${ownFile()}`);
		expect(stderr).toContain(`Fix: Put your own prices in ${ownFile()}`);
	});

	it("says what is wrong with the own list, and ends with 1", () => {
		ownPrices({ ...AWS, storagePerGb: undefined });
		const { status, stderr } = costs(["update"]);
		expect(status).toBe(1);
		expect(stderr).toContain("Your own prices cannot be used");
		expect(stderr).toContain("aws.storagePerGb is not a number");
		expect(stderr).toContain(`Fix: Correct ${ownFile()}`);
	});

	it("says that there is nothing to do for a valid one, and ends with 0", () => {
		ownPrices();
		const { status, stdout } = costs(["update"]);
		expect(status).toBe(0);
		expect(stdout).toContain(
			`Nothing to update: ${ownFile()} (v9.9.9) is valid, and is read on every run.`,
		);
		expect(stdout).not.toContain("updated");
	});

	it("names the address and its status, what works instead, and ends with 1", () => {
		configure({ sources: ["remote", "local"] });
		const { status, stderr } = costs(["update"], network(answers(404)));
		expect(status).toBe(1);
		expect(stderr).toContain(`${REMOTE} answered 404`);
		expect(stderr).not.toContain("network connection");
		expect(stderr).toContain(`Fix: Put your own prices in ${ownFile()}`);

		// The person's own list is in use, but the address still has none.
		ownPrices();
		const own = costs(["update"], network(answers(404)));
		expect(own.status).toBe(0);
		expect(own.stdout).toContain(`${REMOTE} answered 404`);
		expect(own.stdout).toContain(`${ownFile()} (v9.9.9) is valid`);
	});

	it("names the network error", () => {
		configure({ sources: ["remote"] });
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

	it("ends with 0 when an address has prices", () => {
		configure({ sources: ["remote", "local"] });
		const list = JSON.stringify({ version: "1", providers: { aws: AWS } });
		const remote = costs(["update"], network(answers(200, list)));
		expect(remote.status).toBe(0);
		expect(remote.stdout).toContain("Source: remote");
	});
});

describe("the built-in prices are per hour", () => {
	const estimate = (...args: string[]) =>
		JSON.parse(costs(["estimate", "--format", "json", ...args]).stdout);

	// One vCPU and 1 GB for 720 hours, as the providers' pages have it:
	// https://docs.fly.io/about/pricing (shared-cpu-1x with 1 GB),
	// https://docs.railway.com/reference/pricing/plans ($20 + $10),
	// https://cloud.google.com/run/pricing (request-based, active time) and
	// https://azure.microsoft.com/en-us/pricing/details/container-apps/
	// (active usage), these two by the second and before the free amounts.
	const SECONDS = 720 * 3600;
	it.each([
		["fly", 6.7],
		["railway", 30],
		["gcp", (0.000024 + 0.0000025) * SECONDS],
		["azure", (0.000024 + 0.000003) * SECONDS],
	])("%s costs about $%d a month", (provider, page) => {
		const { breakdown, monthlyCost } = estimate("-p", provider);
		const running = breakdown.compute + breakdown.memory;
		expect(Math.abs(running - page)).toBeLessThan(0.05);
		expect(monthlyCost).toBeCloseTo(running + breakdown.storage, 1);
	});

	it("counts the CPU and every instance of Railway", () => {
		const one = estimate("-p", "railway").breakdown;
		const two = estimate("-p", "railway", "-i", "2", "-c", "2").breakdown;
		expect(two.compute).toBeCloseTo(4 * one.compute, 1);
		expect(two.memory).toBeCloseTo(2 * one.memory, 1);
	});

	it("takes Railway's subscription for the first $5 of usage", () => {
		const idle = ["-p", "railway", "--hours", "24", "--storage", "0"];
		expect(estimate(...idle).monthlyCost).toBe(5);
		const { stdout } = costs(["estimate", ...idle]);
		expect(stdout).toContain("Base fee:  $4.00");
		expect(stdout).toContain("$5.00/month");
		expect(costs(["estimate", "-p", "railway"]).stdout).not.toContain(
			"Base fee",
		);
	});
});

describe("the advice of compare", () => {
	/** The amounts of the table, and the lines of the advice below it. */
	function advice(...args: string[]) {
		const { stdout } = costs(["compare", ...args]);
		const [table, text] = stdout.split("Recommendations:");
		const price = (name: string): number =>
			Number(
				new RegExp(`^${name} .*?\\$([\\d.]+)`, "m").exec(table)?.[1],
			);
		return { price, text };
	}

	it("says what the cheapest saves against Heroku", () => {
		const { price, text } = advice("-m", "0.25");
		const saved = (price("Heroku") - price("Fly")).toFixed(2);
		expect(saved).toBe("1.31");
		expect(text).toContain("Cheapest: Fly at $3.69/month");
		expect(text).toContain(
			`Save $${saved}/month vs Heroku by switching to Fly`,
		);
	});

	it("says nothing of Heroku when that is the cheapest", () => {
		const { text } = advice();
		expect(text).toContain("Cheapest: Heroku at $5.00/month");
		expect(text).not.toContain("vs Heroku");
	});

	it("names the cheapest platform for simplicity", () => {
		expect(advice("-m", "0.25").text).toContain(
			"For simplicity: Use Fly (PaaS)",
		);
		// DigitalOcean's App Platform is one, too.
		ownPrices();
		const file = JSON.parse(fs.readFileSync(ownFile(), "utf8"));
		file.providers = { digitalocean: { ...AWS, cpuPerHour: 0 } };
		fs.writeFileSync(ownFile(), JSON.stringify(file));
		expect(advice().text).toContain(
			"For simplicity: Use Digitalocean (PaaS)",
		);
	});

	it("names the cheapest cloud for control, when no platform is cheaper", () => {
		ownPrices({ ...AWS, cpuPerHour: 0 });
		const { text } = advice();
		expect(text).toContain("For control: Use Aws (IaaS)");
		expect(text).not.toContain("For simplicity");
	});

	it("leaves the JSON as it was", () => {
		const [first] = JSON.parse(
			costs(["compare", "--format", "json"]).stdout,
		);
		expect(Object.keys(first)).toEqual([
			"provider",
			"service",
			"monthlyCost",
			"breakdown",
			"currency",
			"priceSource",
		]);
	});
});

describe("the advice of optimize", () => {
	const advice = (...args: string[]): string =>
		costs(["optimize", ...args]).stdout;

	it("names no other provider when Heroku is the cheapest", () => {
		const text = advice("-p", "heroku");
		expect(text).toContain("Quick Wins");
		expect(text).not.toMatch(/Migrate from Heroku|Railway|Render|Fly/);
	});

	it("names the cheapest one, with what the prices in use say it saves", () => {
		const args = ["-m", "0.25"];
		const text = advice("-p", "heroku", ...args);
		expect(text).toContain("Migrate from Heroku");
		expect(text).toContain("Potential Savings: $1.31/month");
		expect(text).toContain("Fly costs $3.69/month");
		expect(text).toContain("Prices: built-in");
		expect(text).not.toMatch(/Railway|Render|40-60%/);

		ownPrices({ ...AWS, cpuPerHour: 0 });
		const own = advice("-p", "heroku", ...args);
		expect(own).toContain("Potential Savings: $5.00/month");
		expect(own).toContain("Aws costs $0.00/month");
		expect(own).toContain("v9.9.9");
	});

	it("says nothing of Heroku to the others", () => {
		expect(advice("-p", "render")).not.toContain("Heroku");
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
