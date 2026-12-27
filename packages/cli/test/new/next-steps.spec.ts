import { stripVTControlCharacters } from "node:util";
import { printNextSteps } from "../../src/new/next-steps";

function lines(packageManager: string, template: string): string[] {
	const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
	try {
		printNextSteps({ name: "shop", packageManager, template });
		return log.mock.calls.map(([text]) =>
			stripVTControlCharacters(String(text)).trim(),
		);
	} finally {
		log.mockRestore();
	}
}

describe("the last lines of `expressots new`", () => {
	it.each([
		["npm", "npm run"],
		["yarn", "yarn"],
		["pnpm", "pnpm run"],
		["bun", "bun run"],
	])("name the commands of %s", (packageManager, run) => {
		const out = lines(packageManager, "v5");
		expect(out).toContain("$ cd shop");
		expect(out).toContain(`$ ${run} dev`);
		expect(out.some((line) => line.startsWith(`${run} studio `))).toBe(
			true,
		);
		expect(out.some((line) => line.startsWith(".env "))).toBe(true);
		expect(out.some((line) => line.startsWith("README.md "))).toBe(true);
	});

	it("name nothing that a v4 template does not have", () => {
		const out = lines("npm", "application").join("\n");
		expect(out).toContain("$ npm run dev");
		expect(out).not.toMatch(/studio|\.env|README/);
	});
});
