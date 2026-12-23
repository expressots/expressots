/**
 * `expressots profile container`, `report` and `optimize`: each option of
 * their help does what it says.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	optimizeContainer,
	profileContainer,
	showProfileReport,
	type ProfileOptions,
} from "../../src/profile/form";

let root: string;
let previous: string;
let output: string;

const options = (some: Partial<ProfileOptions> = {}): ProfileOptions => ({
	dockerfile: "Dockerfile",
	format: "text",
	severity: "low",
	autoFix: false,
	includeSecurity: true,
	includeSize: true,
	...some,
});
const json = async (some: Partial<ProfileOptions> = {}) => {
	output = "";
	await profileContainer(options({ format: "json", ...some }));
	const { score, issues, recommendations } = JSON.parse(output);
	return {
		score,
		issues: issues.map(({ category }: { category: string }) => category),
		recommendations: recommendations.map(
			({ category }: { category: string }) => category,
		),
	};
};

beforeEach(() => {
	previous = process.cwd();
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-profile-")),
	);
	process.chdir(root);
	fs.writeFileSync("Dockerfile", "FROM node:22-alpine\nRUN npm install\n");
	fs.mkdirSync("deploy");
	fs.writeFileSync("deploy/Other", "FROM node:22-alpine\nUSER node\n");
	output = "";
	const write = (text: unknown) => {
		output += String(text);
		return true;
	};
	jest.spyOn(process.stdout, "write").mockImplementation(write);
	jest.spyOn(console, "log").mockImplementation((text = "") => {
		write(`${text}\n`);
	});
});

afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(previous);
	fs.rmSync(root, { recursive: true, force: true });
});

it("--include-security and --include-size leave their issues out, also of the score", async () => {
	expect(await json()).toEqual({
		score: 55,
		issues: ["security", "performance", "size", "best-practice", "size"],
		recommendations: ["Security", "Performance", "Size"],
	});
	expect(await json({ includeSecurity: false })).toEqual({
		score: 70,
		issues: ["performance", "size", "best-practice", "size"],
		recommendations: ["Performance", "Size"],
	});
	expect(await json({ includeSize: false })).toEqual({
		score: 70,
		issues: ["security", "performance", "best-practice"],
		recommendations: ["Security", "Performance"],
	});
});

it("optimize leaves them out too", async () => {
	await optimizeContainer(
		options({ includeSecurity: false, includeSize: false }),
	);

	expect(output).toContain("Add HEALTHCHECK");
	expect(output).not.toMatch(/non-root|multi-stage|\.dockerignore/);
});

it.each([
	["container", profileContainer],
	["report", showProfileReport],
])("%s has --format and --output", async (_, action) => {
	await action(options({ format: "json" }));
	expect(JSON.parse(output).score).toBe(55);

	await action(options({ format: "json", output: "report.json" }));
	expect(
		JSON.parse(fs.readFileSync("report.json", "utf8")).metrics.baseImage,
	).toBe("node:22-alpine");

	await action(options({ format: "html" }));
	expect(fs.readFileSync("container-report.html", "utf8")).toContain(
		"55/100",
	);

	output = "";
	await action(options({ output: "report.txt" }));
	expect(fs.existsSync("report.txt")).toBe(false);
	expect(output).toContain("--output needs --format json or html");
});

it("reads the Dockerfile that the target names", async () => {
	expect((await json({ target: "deploy/Other" })).issues).not.toContain(
		"security",
	);
	expect(
		(await json({ dockerfile: path.join(root, "deploy", "Other") })).issues,
	).not.toContain("security");
});
