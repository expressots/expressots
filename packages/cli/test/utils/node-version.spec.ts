import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { nodeTooOld } from "../../src/utils/node-version";

const REPO = path.resolve(__dirname, "../../../..");
let root: string;
const project = (json: object): void =>
	fs.writeFileSync(path.join(root, "package.json"), JSON.stringify(json));

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-node-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("nodeTooOld", () => {
	it.each([
		[">=22.9.0", "22.0.0", "22.9.0"],
		[">=22.9", "22.8.9", "22.9.0"],
		[">= 22.9.0 < 25", "20.20.0", "22.9.0"],
		["^20.19.0 || >=22.9.0", "20.18.3", "20.19.0"],
		["^20.19.0 || >=22.9.0", "21.7.3", "22.9.0"],
		["22.x", "20.20.0", "22.0.0"],
		["~22.9.0", "22.8.0", "22.9.0"],
		["24", "22.9.0", "24.0.0"],
	])("%s refuses %s and names %s", (node, running, lowest) => {
		project({ engines: { node } });
		const refusal = nodeTooOld(root, running);
		expect(refusal?.summary).toBe(
			`Node.js ${running} is too old for this project, which needs ${lowest} or later.`,
		);
		expect(refusal?.why).toContain(node);
		expect(refusal?.fix).toContain(`nvm install ${lowest.split(".")[0]}`);
	});

	it.each([
		[">=22.9.0", "22.9.0"],
		["^20.19.0 || >=22.9.0", "20.19.0"],
		// Too new is another matter, and engines often lag behind.
		[">=18 <22", "24.0.0"],
		["22.x", "24.1.0"],
		["*", "18.0.0"],
		["", "18.0.0"],
		// Not read, so nothing is said.
		["18.0.0 - 20.0.0", "16.0.0"],
		["lts/*", "16.0.0"],
		[">22.9.0", "20.0.0"],
	])("%s says nothing about %s", (node, running) => {
		project({ engines: { node } });
		expect(nodeTooOld(root, running)).toBeUndefined();
	});

	it("knows which versions have the flag of the starter's scripts", () => {
		project({
			scripts: { dev: "tsx watch --env-file-if-exists=.env src/main.ts" },
		});
		expect(nodeTooOld(root, "22.0.0")?.summary).toContain("needs 22.9.0");
		expect(nodeTooOld(root, "22.0.0")?.why).toContain(
			`"dev" in package.json uses --env-file-if-exists`,
		);
		expect(nodeTooOld(root, "20.19.0")).toBeUndefined();
	});

	it("says nothing where the project asks for nothing", () => {
		project({ name: "app" });
		expect(nodeTooOld(root, "18.0.0")).toBeUndefined();
	});

	const packages = ["templates", "examples"].flatMap((group) =>
		fs
			.readdirSync(path.join(REPO, group))
			.map((name) => `${group}/${name}`)
			.filter((folder) =>
				fs.existsSync(path.join(REPO, folder, "package.json")),
			),
	);
	it.each(packages)("%s runs on its lowest Node and on 24", (folder) => {
		expect(packages.length).toBeGreaterThan(16);
		const root = path.join(REPO, folder);
		const { devDependencies = {} } = JSON.parse(
			fs.readFileSync(path.join(root, "package.json"), "utf8"),
		) as { devDependencies?: Record<string, string> };
		// What the OpenTelemetry packages of Studio's agent ask for.
		const hasStudio = "@expressots/studio-agent" in devDependencies;
		const lowest = hasStudio ? "22.15.0" : "22.9.0";
		for (const running of [lowest, "24.0.0", process.versions.node])
			expect(nodeTooOld(root, running)).toBeUndefined();
		if (hasStudio) expect(nodeTooOld(root, "22.14.0")).toBeDefined();
	});
});
