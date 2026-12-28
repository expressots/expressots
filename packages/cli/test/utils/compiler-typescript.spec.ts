import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compilerFor } from "../../src/utils/compiler";

let root: string;
const install = (code: string): string => {
	const folder = path.join(root, "node_modules/typescript");
	fs.mkdirSync(folder, { recursive: true });
	fs.writeFileSync(
		path.join(folder, "package.json"),
		JSON.stringify({ name: "typescript", main: "index.js" }),
	);
	fs.writeFileSync(path.join(folder, "index.js"), code);
	return fs.realpathSync(path.join(folder, "index.js"));
};

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-ts-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("compilerFor", () => {
	it("takes the project's TypeScript, with its tsconfig.json", () => {
		const file = install(
			`module.exports = { version: "5.9.3", sys: { fileExists() {} } };`,
		);
		const options = compilerFor(root);
		expect(options.compiler).toBe(file);
		expect(options.skipProject).toBeUndefined();
	});

	it("takes the CLI's own where the project has TypeScript 7", () => {
		install(`module.exports = { version: "7.1.2" };`);
		expect(compilerFor(root)).toMatchObject({
			compiler: require.resolve("typescript"),
			skipProject: true,
			transpileOnly: true,
		});
	});

	it("takes the CLI's own where the project has none", () => {
		expect(compilerFor(root).compiler).toBe(require.resolve("typescript"));
	});

	it("brings a TypeScript that ts-node can use", () => {
		const { dependencies } = JSON.parse(
			fs.readFileSync(path.join(__dirname, "../../package.json"), "utf8"),
		);
		expect(dependencies.typescript).toMatch(/^\^5\./);
	});
});
