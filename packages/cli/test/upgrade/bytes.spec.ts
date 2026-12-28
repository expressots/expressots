/** A route that returns a Buffer: what v4 and v5 send, and what the finding says of it. */

import * as fs from "node:fs";
import * as path from "node:path";
import { appWith, removeProjects } from "./project";
import { answers, build, cli, committed } from "./running";

// More than the limits of the processes that a test starts, one after the other.
jest.setTimeout(760_000);
afterAll(removeProjects);

const REQUESTS = [{ path: "/api/raw" }, { path: "/api/raw", method: "POST" }];

it("names the length v5 leaves out, and a fix that sends it", async () => {
	const root = committed({
		"src/raw.ts": `import { controller, Get, Post } from "@expressots/adapter-express";
const data = Buffer.from("made");
@controller("/raw")
export class Raw {
    @Get("/") read() { return data; }
    @Post("/") make() { return data; }
}
`,
		"src/app.ts": appWith("[CreateModule([Raw])]", {
			before: 'import { Raw } from "./raw";',
		}),
	});
	const sent = async () => {
		expect(build(root)).toEqual([]);
		return (await answers(root, REQUESTS)).map(
			({ status, type, body, headers }) => [
				status,
				type,
				body,
				headers["content-length"],
			],
		);
	};
	const type = "application/octet-stream";
	const v4 = [
		[200, type, "made", "4"],
		[201, type, "made", "4"],
	];
	expect(await sent()).toEqual(v4);

	const { json } = cli(root, "--write");
	const said = json.findings.filter(({ rule }) => rule === "string-html");
	expect(said).toHaveLength(2);
	expect(said[0].message).toContain(
		"GET /api/raw returns bytes. v4 sends them with a Content-Length, v5 in chunks without one.",
	);
	expect(await sent()).toEqual([
		[200, type, "made", undefined],
		[201, type, "made", undefined],
	]);

	// The fix, as it is written.
	const file = path.join(root, "src/raw.ts");
	const [read, make] = said.map(
		({ fix }) => /return (new Response\(.*\)) from Raw\./.exec(fix)![1],
	);
	const text = fs.readFileSync(file, "utf8");
	fs.writeFileSync(
		file,
		text
			.replace("read() { return data", `read() { return ${read}`)
			.replace("make() { return data", `make() { return ${make}`),
	);
	expect(await sent()).toEqual(v4);
});
