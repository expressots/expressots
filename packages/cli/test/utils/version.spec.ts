import { readFileSync } from "node:fs";
import path from "node:path";
import { BUNDLE_VERSION, RANGE_5, range5For } from "../../src/utils/version";

it("is the version of this package", () => {
	const { version } = JSON.parse(
		readFileSync(path.resolve(__dirname, "../../package.json"), "utf8"),
	) as { version: string };
	expect(BUNDLE_VERSION).toBe(version);
	expect(RANGE_5).toBe(range5For(version));
});

it.each([
	["4.6.4", "^5.0.0"],
	["4.7.0-beta.1", "^5.0.0"],
	["5.0.0-rc.1", "^5.0.0-rc.1"],
	["5.0.0", "^5.0.0"],
	["5.1.0-rc.0", "^5.1.0-rc.0"],
	["5.1.0", "^5.0.0"],
	["0.0.0", "^5.0.0"],
])("a CLI at %s gives %s", (version, range) => {
	expect(range5For(version)).toBe(range);
});
