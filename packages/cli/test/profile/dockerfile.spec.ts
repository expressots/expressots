/**
 * `expressots profile report` and `optimize`: what
 * --include-security and --include-size leave out.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
	optimizeContainer,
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
	await showProfileReport(options({ format: "json", ...some }));
	const { score, issues, recommendations } = JSON.parse(
		output.slice(output.indexOf("{")),
	);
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

it("report says that its score is of no scanned image, in JSON that stands alone", async () => {
	output = "";
	await showProfileReport(options({ format: "json" }));
	expect(JSON.parse(output).scan).toEqual({
		scanned: false,
		reason: expect.stringContaining("was not scanned"),
		fix: expect.stringContaining("expressots profile image"),
	});

	output = "";
	await showProfileReport(options());
	expect(output).toContain("was not scanned for vulnerabilities");

	output = "";
	await showProfileReport(options({ format: "json", includeSecurity: false }));
	expect(JSON.parse(output)).not.toHaveProperty("scan");
});
