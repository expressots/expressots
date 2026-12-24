import { isIgnored } from "../../src/cicd/lockfile";

it.each([
	["package-lock.json", true],
	["*.json", true],
	["*.json\n!package-lock.json", false],
	["foo[", false],
	["foo[\npackage-lock.json", true],
	["[z-a]", false],
	["[Pp]ackage-lock.json", true],
	["[Bb]in", false],
	["[!a]ackage-lock.json", true],
	["[!p]ackage-lock.json", false],
])("%j hides package-lock.json: %s", (gitignore, expected) => {
	expect(isIgnored(gitignore, "package-lock.json")).toBe(expected);
});

it("[Bb]in stands for both names", () => {
	expect(isIgnored("[Bb]in", "bin")).toBe(true);
	expect(isIgnored("[Bb]in", "Bin")).toBe(true);
	expect(isIgnored("[Bb]in", "bun")).toBe(false);
});
