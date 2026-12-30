import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { infoForm } from "../../src/info/form";

/** What `expressots info` prints for a package.json. */
async function info(manifest: object): Promise<string> {
	const before = process.cwd();
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-info-"));
	fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest));
	let printed = "";
	const write = jest
		.spyOn(process.stdout, "write")
		.mockImplementation((text) => {
			printed += text;
			return true;
		});
	const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
	process.chdir(dir);
	try {
		await infoForm();
	} finally {
		process.chdir(before);
		write.mockRestore();
		log.mockRestore();
		fs.rmSync(dir, { recursive: true });
	}
	return printed;
}

describe("expressots info", () => {
	it("leaves out a line that has no value", async () => {
		const printed = await info({ name: "shop", description: "" });
		expect(printed).toContain("shop");
		expect(printed).not.toMatch(/undefined|Description|Version|Author/);
		expect(printed).toContain("Node.js");
	});

	it("prints what package.json has", async () => {
		const printed = await info({
			name: "shop",
			description: "Sells",
			version: "1.2.3",
			author: "Ada",
		});
		expect(printed).toMatch(
			/Name.*shop[^]*Description.*Sells[^]*Version.*1\.2\.3[^]*Author.*Ada/,
		);
	});

	it("prints the name of an author that is an object", async () => {
		const author = { name: "Ada", email: "ada@example.com" };
		expect(await info({ name: "shop", author })).toMatch(/Author.*Ada\n/);
	});
});
