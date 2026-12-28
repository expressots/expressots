/**
 * `expressots profile image`: the image name reaches docker and trivy as one
 * argument, whatever is in it. Both programs are stand-ins on PATH.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StandIns } from "../support/stand-ins";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(250_000);

const IMAGE = "my app; $(touch injected) & co";
let root: string;
let programs: StandIns;

const profile = (...options: string[]) =>
	programs.cli(root, "profile", "image", IMAGE, ...options).output;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "ex-cli-image-"));
	programs = new StandIns(path.join(root, "bin"));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

it("reads the image from docker and its weaknesses from trivy", () => {
	programs.add(
		"docker",
		`console.log(args[0] === "inspect" ? "1048576 2026-01-02 linux arm64" : "a\\nb\\nc");`,
	);
	programs.add(
		"trivy",
		`if (args[0] === "image") console.log(JSON.stringify({ Results: [{ Vulnerabilities: [
	{ VulnerabilityID: "CVE-1", Severity: "HIGH", Title: "a title" },
] }] }));`,
	);

	const output = profile();

	for (const line of [
		"Size: 1 MB",
		"Layers: 3",
		"Created: 2026-01-02",
		"OS/Arch: linux/arm64",
		"[HIGH] CVE-1: a title",
	])
		expect(output).toContain(line);
	expect(
		programs.calls().map(({ program, args }) => [program, ...args]),
	).toEqual([
		[
			"docker",
			"inspect",
			IMAGE,
			"--format",
			"{{.Size}} {{.Created}} {{.Os}} {{.Architecture}}",
		],
		["docker", "history", IMAGE, "--format", "{{.ID}}"],
		["trivy", "--version"],
		[
			"trivy",
			"image",
			"--format",
			"json",
			"--severity",
			"HIGH,CRITICAL",
			IMAGE,
		],
	]);
});

describe("without a scan", () => {
	beforeEach(() =>
		programs.add("docker", `console.log("1024 2026-01-02 linux amd64");`),
	);
	const FAILS = `if (args[0] === "image") process.exit(1);`;

	it.each([
		["trivy is not installed", undefined, "trivy.dev"],
		["trivy fails", FAILS, "trivy failed: trivy exited with code 1"],
	])("says so when %s", (_, trivy, reason) => {
		if (trivy) programs.add("trivy", trivy);

		const output = profile();

		expect(output).toContain("was not scanned for vulnerabilities");
		expect(output).toContain(reason);
		expect(output).not.toMatch(/✓|No .*vulnerabilities found/);
	});

	it("has no list of vulnerabilities in JSON, which stands alone", () => {
		const report = JSON.parse(profile("--format", "json"));

		expect(report).toMatchObject({
			size: "1 KB",
			os: "linux",
			scan: {
				scanned: false,
				reason: expect.stringContaining("not installed"),
				fix: expect.stringContaining("Install trivy"),
			},
		});
		expect(JSON.stringify(report)).not.toContain("vulnerabilities\":");
	});
});

it("says that a scan found nothing, and what it looked for", () => {
	programs.add("docker", `console.log("1024 2026-01-02 linux amd64");`);
	programs.add("trivy", `if (args[0] === "image") console.log("{}");`);

	expect(profile()).toContain("No high or critical vulnerabilities found");
	expect(JSON.parse(profile("--format", "json")).scan).toEqual({
		scanned: true,
		severities: ["high", "critical"],
		vulnerabilities: [],
	});
});

it("runs no trivy with --include-security=false, and has no size with --include-size=false", () => {
	programs.add("docker", `console.log("1024 2026-01-02 linux amd64");`);
	programs.add("trivy", `console.log("{}");`);

	const output = profile("--include-security=false", "--include-size=false");

	expect(output).toContain("OS/Arch: linux/amd64");
	expect(output).not.toMatch(/vulnerabilit|Size:/i);
	expect(programs.calls().map(({ program }) => program)).not.toContain(
		"trivy",
	);
});

it("names the image when docker does not know it", () => {
	programs.add("docker", "process.exit(1);");

	expect(profile()).toContain(`Failed to inspect image: ${IMAGE}`);
});
