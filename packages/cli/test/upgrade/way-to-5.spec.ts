/** What a project meets on the way to 5.0 that no rule for its code covers. */

import * as fs from "node:fs";
import * as path from "node:path";
import { upgrade } from "../../src/upgrade/upgrade";
import { appWith, project, removeProjects } from "./project";

afterAll(removeProjects);

const app = (configure: string): string =>
	project({
		"src/app.ts": appWith("[CreateModule([UserController])]", {
			before: `import { CreateModule } from "@expressots/core";
import { controller, Get } from "@expressots/adapter-express";

@controller("/users")
export class UserController {
	@Get("/")
	all() {
		return [];
	}
}`,
			configure,
		}),
	});

/** What the report says of the answers of every route. */
const shape = (configure: string): string =>
	upgrade({
		cwd: app(configure),
		modules: [],
		without: [],
	}).json.findings.find(({ rule }) => rule === "error-shape")!.message;

describe("what v5 does not have yet", () => {
	it("is named where it concerns the application", () => {
		const said = shape(
			"this.Middleware.parse(); this.Middleware.security({ headers: false, rateLimit: false });",
		);
		expect(said).toContain(
			"Not in v5 yet: ETag, and request bodies sent with Content-Encoding (400).",
		);
		expect(said).toContain("OPTIONS answers 200 with Allow, not 204.");
	});

	it("says nothing of OPTIONS where v4 has no CORS", () => {
		expect(shape("")).not.toContain("OPTIONS");
		expect(
			shape(
				"this.Middleware.security({ cors: false, rateLimit: false });",
			),
		).not.toContain("OPTIONS");
	});

	it("says that a preflight is as before where cors() is written", () => {
		expect(
			shape(
				'this.Middleware.security({ cors: { origin: ["https://app.example.com"] }, rateLimit: false });',
			),
		).toContain("OPTIONS that is no preflight answers 200 with Allow");
	});
});

it("says what is wrong where @expressots/micro is compat's package", () => {
	const root = app("");
	const micro = path.join(root, "node_modules/@expressots/micro");
	fs.rmSync(micro, { recursive: true, force: true });
	fs.mkdirSync(micro, { recursive: true });
	fs.writeFileSync(
		path.join(micro, "package.json"),
		'{ "name": "@expressots/compat", "version": "5.0.0" }',
	);
	expect(() => upgrade({ cwd: root, modules: [], without: [] })).toThrow(
		expect.objectContaining({
			message: expect.stringContaining(
				"@expressots/compat 5.0.0 is installed under the name of @expressots/micro.",
			),
			fix: 'Run npm install "@expressots/micro@^5.0.0". Then run upgrade again.',
		}),
	);
});
