/** `expressots new` without this version's templates tag: it fails, and says so. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const cloneTemplate = jest.fn();
jest.mock("../../src/utils/version", () => ({ BUNDLE_VERSION: "5.0.0-rc.0" }));
jest.mock("../../src/utils/clone-template", () => ({
	cloneTemplate: (...args: Array<string>) => cloneTemplate(...args),
}));

import { projectForm } from "../../src/new/form";

let cwd: string;
let output = "";
const before = process.cwd();
beforeEach(() => {
	output = "";
	delete process.env.EXPRESSOTS_TEMPLATE_REF;
	cwd = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-tag-"));
	process.chdir(cwd);
	const keep = (text: unknown): boolean => {
		output += `${text}\n`;
		return true;
	};
	jest.spyOn(console, "log").mockImplementation(keep);
	jest.spyOn(console, "error").mockImplementation(keep);
	jest.spyOn(process.stdout, "write").mockImplementation(keep);
	jest.spyOn(process.stderr, "write").mockImplementation(keep);
	jest.spyOn(process, "exit").mockImplementation((code) => {
		throw new Error(`exit ${code}`);
	});
});
afterEach(() => {
	jest.restoreAllMocks();
	process.chdir(before);
	fs.rmSync(cwd, { recursive: true, force: true });
});

it("a candidate asks for its own tag only", async () => {
	cloneTemplate.mockRejectedValue(
		Object.assign(new Error("could not find commit hash"), {
			code: "MISSING_REF",
		}),
	);

	await expect(
		projectForm("my-app", { packageManager: "npm" } as never),
	).rejects.toThrow("exit 1");

	expect(cloneTemplate.mock.calls).toEqual([
		["expressots/templates/starter#v5.0.0-rc.0", "my-app"],
	]);
	expect(output).toContain(
		'expressots/templates has no tag "v5.0.0-rc.0", which CLI 5.0.0-rc.0 needs',
	);
	expect(output).toContain("npx @expressots/cli@latest");
	expect(fs.readdirSync(cwd)).toEqual([]);
});
