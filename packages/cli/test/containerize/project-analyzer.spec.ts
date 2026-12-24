/**
 * `resolveNodeMajor` turns an arbitrary `engines.node` value into a
 * Docker-tag-safe major version. Getting this wrong produces invalid
 * image tags like `node:>=20-alpine`, so each shape is covered here.
 */

import { resolveNodeMajor } from "../../src/containerize/analyzers/node-version";

describe("resolveNodeMajor", () => {
	test.each([
		// The project allows 24, or says nothing.
		[undefined, "24"],
		["", "24"],
		["*", "24"],
		["lts/*", "24"],
		[24, "24"],
		[">=20", "24"],
		[">=20.19.0", "24"],
		[">= 20.19.0", "24"],
		["^20.19.0 || >=22.9.0", "24"],
		["20 || 22 || 24", "24"],
		["18 - 24", "24"],
		[">20 <=24", "24"],
		["24.3.0", "24"],
		["v24", "24"],
		// It rules 24 out: its own major.
		["20.x", "20"],
		["20", "20"],
		["^20.0.0", "20"],
		["~18.17.0", "18"],
		["20.19.0", "20"],
		[">=20 <23", "20"],
		[">=18 <23", "18"],
		["20 || 22", "20"],
		["<23", "22"],
		["^20.19.0 || ^22.12.0", "20"],
		[">=25", "25"],
		["^26.1.0", "26"],
	])("%s takes %s", (input, expected) => {
		expect(resolveNodeMajor(input)).toBe(expected);
	});
});
