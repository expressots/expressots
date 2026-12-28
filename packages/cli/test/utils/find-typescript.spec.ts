import {
	findTypeScript,
	noUsableTypeScript,
	type AnyTypeScript,
} from "../../src/utils/find-typescript";

describe("findTypeScript", () => {
	it("falls back to the CLI's own, and says which one it refused last", () => {
		const own = require.resolve("typescript");
		// This folder has the CLI's own: refused once, it is asked for again.
		let asked = 0;
		expect(findTypeScript(__dirname, () => ++asked === 2)).toMatchObject({
			found: { file: own, isProjects: false },
		});
		expect(findTypeScript(__dirname, () => false)).toMatchObject({
			unusable: { file: own, isProjects: false },
		});
	});
});

describe("noUsableTypeScript", () => {
	const refusal = (version: string) =>
		noUsableTypeScript(
			{
				ts: { version } as AnyTypeScript,
				file: "/app/node_modules/typescript/index.js",
				isProjects: false,
			},
			process.cwd(),
		);

	it("names the override, which is what replaced the CLI's own", () => {
		expect(refusal("7.1.2").summary).toBe(
			"TypeScript 7.1.2 has no compiler API for tools.",
		);
		expect(refusal("4.7.4").summary).toBe(
			"TypeScript 4.7.4 is too old for the CLI.",
		);
		const { why, fix } = refusal("7.1.2");
		expect(why).toContain("/app/node_modules/typescript/index.js");
		expect(fix).toMatch(/^take typescript out of "overrides".* install$/);
	});

	it("says where none is installed", () => {
		expect(noUsableTypeScript(undefined, process.cwd()).summary).toBe(
			"No TypeScript is installed.",
		);
	});
});
